create table public.service_sessions (
  id uuid primary key default gen_random_uuid(),
  ticket_id uuid not null unique references public.queue_tickets(id) on delete cascade,
  business_id uuid not null references public.businesses(id) on delete cascade,
  duration_seconds integer not null check (duration_seconds > 0),
  completed_at timestamptz not null default now()
);
create index service_sessions_business_time_idx on public.service_sessions(business_id, completed_at desc);
alter table public.service_sessions enable row level security;

create or replace function public.update_ticket(p_ticket_id uuid,p_status text,p_visitor_id text default null)
returns public.queue_tickets language plpgsql security definer set search_path=public as $$
declare result public.queue_tickets;
begin
  if p_status not in('reserved','serving','done') then raise exception 'Estado no permitido'; end if;
  if p_status='reserved' then
    update public.queue_tickets set status='reserved',reserved_until=now()+interval '5 minutes'
      where id=p_ticket_id and visitor_id=p_visitor_id and status='called' returning * into result;
  elsif p_status='serving' then
    update public.queue_tickets set status='serving',service_started_at=now()
      where id=p_ticket_id and status in('called','reserved') returning * into result;
  else
    update public.queue_tickets set status='done',service_finished_at=now()
      where id=p_ticket_id and status='serving' returning * into result;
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
  update public.businesses b set people_waiting=q.n,wait_minutes=q.n*b.service_minutes
    from(select count(*)::integer n from public.queue_tickets where business_id=result.business_id and status='waiting') q
    where b.id=result.business_id;
  return result;
end $$;
