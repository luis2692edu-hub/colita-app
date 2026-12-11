create or replace function public.call_next(p_business_id uuid)
returns public.queue_tickets
language plpgsql
security definer
set search_path=public
as $$
declare
  result public.queue_tickets;
begin
  update public.queue_tickets
    set status='left',reserved_until=null
    where business_id=p_business_id
      and status in ('called','reserved')
      and reserved_until<now();

  loop
    select * into result
      from public.queue_tickets
      where business_id=p_business_id and status='waiting'
      order by joined_at
      for update skip locked
      limit 1;
    if result.id is null then return null; end if;

    if result.visitor_id is not null and exists (
      select 1 from public.queue_tickets active
      where active.visitor_id=result.visitor_id
        and active.business_id<>p_business_id
        and active.status='serving'
    ) then
      update public.queue_tickets
        set status='paused',paused_at=now(),reserved_until=null
        where id=result.id
        returning * into result;
      continue;
    end if;

    update public.queue_tickets
      set status='called',called_at=now(),reserved_until=now()+interval '2 minutes'
      where id=result.id
      returning * into result;
    exit;
  end loop;

  update public.businesses b set
    people_waiting=q.n,
    wait_minutes=q.n*b.service_minutes
    from (select count(*)::integer n from public.queue_tickets where business_id=p_business_id and status='waiting') q
    where b.id=p_business_id;
  return result;
end;
$$;

create or replace function public.update_ticket(p_ticket_id uuid,p_status text,p_visitor_id text default null)
returns public.queue_tickets
language plpgsql
security definer
set search_path=public
as $$
declare
  result public.queue_tickets;
begin
  if p_status not in ('reserved','serving','done') then raise exception 'Estado no permitido'; end if;
  if p_status='reserved' then
    update public.queue_tickets set status='reserved',reserved_until=now()+interval '5 minutes'
      where id=p_ticket_id and visitor_id=p_visitor_id and status='called'
      returning * into result;
  elsif p_status='serving' then
    update public.queue_tickets set status='serving',service_started_at=now()
      where id=p_ticket_id and status in ('called','reserved')
      returning * into result;
    if result.id is not null and result.visitor_id is not null then
      update public.queue_tickets set status='paused',paused_at=now(),reserved_until=null
        where visitor_id=result.visitor_id
          and business_id<>result.business_id
          and status in ('called','reserved');
    end if;
  else
    update public.queue_tickets set status='done',service_finished_at=now()
      where id=p_ticket_id and status='serving'
      returning * into result;
    if result.id is not null and result.visitor_id is not null then
      update public.queue_tickets set
        status='reserved',
        called_at=now(),
        reserved_until=now()+interval '15 minutes',
        paused_seconds=paused_seconds+greatest(0,floor(extract(epoch from (now()-paused_at))))::integer,
        paused_at=null
        where visitor_id=result.visitor_id and business_id<>result.business_id and status='paused';
    end if;
  end if;
  if result.id is null then raise exception 'El turno cambió o ya no está disponible'; end if;

  if p_status='done' and result.service_started_at is not null then
    insert into public.service_sessions(ticket_id,business_id,duration_seconds)
      values(result.id,result.business_id,greatest(1,extract(epoch from (result.service_finished_at-result.service_started_at))::integer))
      on conflict(ticket_id) do nothing;
    update public.businesses b set
      service_minutes=greatest(1,round((select avg(s.duration_seconds)/60.0 from public.service_sessions s where s.business_id=result.business_id))::integer)
      where b.id=result.business_id;
  end if;

  update public.businesses b set
    people_waiting=q.n,
    wait_minutes=q.n*b.service_minutes
    from (select count(*)::integer n from public.queue_tickets where business_id=result.business_id and status='waiting') q
    where b.id=result.business_id;
  return result;
end;
$$;
