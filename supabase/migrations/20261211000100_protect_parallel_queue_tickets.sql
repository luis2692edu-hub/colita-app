alter table public.queue_tickets
  add column if not exists paused_at timestamptz,
  add column if not exists paused_seconds integer not null default 0 check (paused_seconds >= 0);

alter table public.queue_tickets drop constraint if exists queue_tickets_status_check;
alter table public.queue_tickets add constraint queue_tickets_status_check
  check (status in ('waiting','called','reserved','serving','paused','done','left'));

create or replace function public.call_next(p_business_id uuid)
returns public.queue_tickets
language plpgsql
security definer
set search_path = public
as $$
declare
  result public.queue_tickets;
begin
  update public.queue_tickets
    set status='left', reserved_until=null
    where business_id=p_business_id
      and status in ('called','reserved')
      and reserved_until < now();

  select * into result
    from public.queue_tickets
    where business_id=p_business_id and status='waiting'
    order by joined_at
    for update skip locked
    limit 1;
  if result.id is null then return null; end if;

  update public.queue_tickets
    set status='called', called_at=now(), reserved_until=now()+interval '2 minutes'
    where id=result.id
    returning * into result;

  update public.businesses b set
    people_waiting=q.n,
    wait_minutes=q.n*b.service_minutes
    from (select count(*)::integer n from public.queue_tickets where business_id=p_business_id and status='waiting') q
    where b.id=p_business_id;
  return result;
end;
$$;

create or replace function public.join_queue(p_business_id uuid,p_customer_name text,p_source text,p_visitor_id text)
returns public.queue_tickets
language plpgsql
security definer
set search_path=public
as $$
declare
  result public.queue_tickets;
  v_service_minutes integer;
  v_demo_waiting integer;
  v_people_ahead integer;
begin
  select service_minutes,case when is_demo then demo_people_waiting else 0 end
    into v_service_minutes,v_demo_waiting
    from public.businesses where id=p_business_id and is_open for update;
  if not found then raise exception 'Este comercio no está disponible'; end if;
  if trim(coalesce(p_customer_name,''))='' or trim(coalesce(p_visitor_id,''))='' then raise exception 'Completa tu nombre para tomar turno'; end if;
  if p_source is null or p_source not in ('remote','onsite') then raise exception 'Origen de turno no válido'; end if;

  select count(*)::integer into v_people_ahead from public.queue_tickets
    where business_id=p_business_id and status in ('waiting','called','reserved','serving','paused');
  v_people_ahead:=v_people_ahead+v_demo_waiting;
  insert into public.queue_tickets (business_id,customer_name,source,visitor_id,people_ahead_at_join,estimated_wait_at_join)
    values (p_business_id,left(trim(p_customer_name),48),p_source,p_visitor_id,v_people_ahead,greatest(1,v_people_ahead*v_service_minutes))
    returning * into result;
  update public.businesses b set people_waiting=q.n,wait_minutes=q.n*b.service_minutes
    from (select count(*)::integer n from public.queue_tickets where business_id=p_business_id and status='waiting') q
    where b.id=p_business_id;
  return result;
end;
$$;

create or replace function public.join_multiple_queues(
  p_business_ids uuid[],
  p_customer_name text,
  p_source text,
  p_visitor_id text
)
returns setof public.queue_tickets
language plpgsql
security definer
set search_path=public
as $$
declare
  current_business_id uuid;
  created_ticket public.queue_tickets;
  v_service_minutes integer;
  v_demo_waiting integer;
  v_people_ahead integer;
begin
  if cardinality(p_business_ids) is null or cardinality(p_business_ids)<1 or cardinality(p_business_ids)>5 then
    raise exception 'Selecciona de 1 a 5 comercios';
  end if;
  if p_customer_name is null or trim(p_customer_name)='' or p_visitor_id is null or trim(p_visitor_id)='' then
    raise exception 'Completa tu nombre para tomar turno';
  end if;
  if p_source is null or p_source not in ('remote','onsite') then raise exception 'Origen de turno no válido'; end if;
  if exists (select 1 from unnest(p_business_ids) as ids(id) group by id having count(*)>1) then
    raise exception 'No repitas comercios en la selección';
  end if;
  if exists (
    select 1 from unnest(p_business_ids) as ids(id)
    left join public.businesses b on b.id=ids.id
    where b.id is null or not b.is_open
  ) then raise exception 'Uno de los comercios ya no está disponible'; end if;

  foreach current_business_id in array p_business_ids loop
    select service_minutes,case when is_demo then demo_people_waiting else 0 end
      into v_service_minutes,v_demo_waiting
      from public.businesses where id=current_business_id and is_open for update;
    if not found then raise exception 'Uno de los comercios ya no está disponible'; end if;
    select count(*)::integer into v_people_ahead from public.queue_tickets
      where business_id=current_business_id and status in ('waiting','called','reserved','serving','paused');
    v_people_ahead:=v_people_ahead+v_demo_waiting;
    insert into public.queue_tickets (business_id,customer_name,source,visitor_id,people_ahead_at_join,estimated_wait_at_join)
      values (current_business_id,left(trim(p_customer_name),48),p_source,p_visitor_id,v_people_ahead,greatest(1,v_people_ahead*v_service_minutes))
      returning * into created_ticket;
    return next created_ticket;
    update public.businesses b set people_waiting=q.n,wait_minutes=q.n*b.service_minutes
      from (select count(*)::integer n from public.queue_tickets where business_id=current_business_id and status='waiting') q
      where b.id=current_business_id;
  end loop;
  return;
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
          and status in ('waiting','called','reserved');
      update public.businesses b set
        people_waiting=(select count(*)::integer from public.queue_tickets t where t.business_id=b.id and t.status='waiting'),
        wait_minutes=(select count(*)::integer from public.queue_tickets t where t.business_id=b.id and t.status='waiting')*b.service_minutes
        where b.id in (select distinct business_id from public.queue_tickets where visitor_id=result.visitor_id and business_id<>result.business_id and status='paused');
    end if;
  else
    update public.queue_tickets set status='done',service_finished_at=now()
      where id=p_ticket_id and status='serving'
      returning * into result;
    if result.id is not null and result.visitor_id is not null then
      update public.queue_tickets set
        status='waiting',
        reserved_until=null,
        paused_seconds=paused_seconds+greatest(0,floor(extract(epoch from (now()-paused_at))))::integer,
        paused_at=null
        where visitor_id=result.visitor_id and business_id<>result.business_id and status='paused';
      update public.businesses b set
        people_waiting=(select count(*)::integer from public.queue_tickets t where t.business_id=b.id and t.status='waiting'),
        wait_minutes=(select count(*)::integer from public.queue_tickets t where t.business_id=b.id and t.status='waiting')*b.service_minutes
        where b.id in (select distinct business_id from public.queue_tickets where visitor_id=result.visitor_id and business_id<>result.business_id and status='waiting');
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
