alter table public.queue_tickets add column if not exists service_point text;
alter table public.service_sessions add column if not exists service_point text;

create index if not exists queue_tickets_business_point_idx
  on public.queue_tickets (business_id, service_point)
  where status in ('called', 'serving') and service_point is not null;

create unique index if not exists queue_tickets_one_active_per_point_idx
  on public.queue_tickets (business_id, service_point)
  where status in ('called', 'serving') and service_point is not null;

create or replace function public.call_next_at_point(p_business_id uuid, p_service_point text)
returns public.queue_tickets
language plpgsql
security definer
set search_path = public
as $$
declare
  result public.queue_tickets;
  v_point text := left(trim(coalesce(p_service_point, '')), 40);
begin
  if v_point = '' then raise exception 'Selecciona una caja o puesto'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_business_id::text || ':' || v_point, 0));

  update public.queue_tickets
    set status = 'left', reserved_until = null, service_point = null
    where business_id = p_business_id
      and status in ('called', 'reserved')
      and reserved_until <= now()
      and (status = 'reserved' or service_point = v_point);

  if exists (
    select 1 from public.queue_tickets
    where business_id = p_business_id and service_point = v_point
      and status in ('called', 'serving')
  ) then
    raise exception 'Este puesto ya tiene un turno activo';
  end if;

  loop
    select * into result
      from public.queue_tickets
      where business_id = p_business_id and status = 'waiting'
      order by joined_at, ticket_number
      for update skip locked
      limit 1;
    if result.id is null then return null; end if;

    if result.visitor_id is not null and exists (
      select 1 from public.queue_tickets active
      where active.visitor_id = result.visitor_id
        and active.business_id <> p_business_id
        and active.status = 'serving'
    ) then
      update public.queue_tickets
        set status = 'paused', paused_at = now(), reserved_until = null
        where id = result.id
        returning * into result;
      continue;
    end if;

    update public.queue_tickets
      set status = 'called', called_at = now(), reserved_until = now() + interval '2 minutes', service_point = v_point
      where id = result.id
      returning * into result;
    exit;
  end loop;

  update public.businesses b set
    people_waiting = q.n,
    wait_minutes = q.n * b.service_minutes
    from (select count(*)::integer n from public.queue_tickets where business_id = p_business_id and status = 'waiting') q
    where b.id = p_business_id;
  return result;
end;
$$;

create or replace function public.merchant_update_ticket(p_ticket_id uuid, p_status text, p_service_point text)
returns public.queue_tickets
language plpgsql
security definer
set search_path = public
as $$
declare
  result public.queue_tickets;
  v_initial public.queue_tickets;
  v_point text := left(trim(coalesce(p_service_point, '')), 40);
begin
  if p_status not in ('serving', 'done') then raise exception 'Estado no permitido'; end if;
  if v_point = '' then raise exception 'Selecciona una caja o puesto'; end if;

  select * into v_initial from public.queue_tickets where id = p_ticket_id;
  if v_initial.id is null then raise exception 'No encontré ese turno'; end if;
  perform pg_advisory_xact_lock(hashtextextended(v_initial.business_id::text || ':' || v_point, 0));
  select * into result from public.queue_tickets where id = p_ticket_id for update;

  if p_status = 'serving' then
    if result.status not in ('called', 'reserved') then raise exception 'El turno ya no está disponible para iniciar'; end if;
    if result.service_point is not null and result.service_point <> v_point then
      raise exception 'Este turno está asignado a otro puesto';
    end if;
    if exists (
      select 1 from public.queue_tickets active
      where active.business_id = result.business_id and active.service_point = v_point
        and active.status in ('called', 'serving') and active.id <> result.id
    ) then raise exception 'Este puesto ya tiene un turno activo'; end if;

    update public.queue_tickets
      set status = 'serving', service_started_at = now(), service_point = v_point
      where id = result.id
      returning * into result;

    if result.visitor_id is not null then
      update public.queue_tickets
        set status = 'paused', paused_at = now(), reserved_until = null, service_point = null
        where visitor_id = result.visitor_id
          and business_id <> result.business_id
          and status in ('called', 'reserved');
    end if;
  else
    if result.status <> 'serving' or result.service_point is distinct from v_point then
      raise exception 'Esta operación no está activa en el puesto seleccionado';
    end if;
    update public.queue_tickets
      set status = 'done', service_finished_at = now(), service_point = null
      where id = result.id
      returning * into result;

    if result.visitor_id is not null then
      update public.queue_tickets set
        status = 'reserved',
        called_at = now(),
        reserved_until = now() + interval '15 minutes',
        paused_seconds = paused_seconds + greatest(0, floor(extract(epoch from (now() - paused_at))))::integer,
        paused_at = null,
        service_point = null
        where visitor_id = result.visitor_id and business_id <> result.business_id and status = 'paused';
    end if;

    if result.service_started_at is not null then
      insert into public.service_sessions(ticket_id, business_id, duration_seconds, service_point)
        values(result.id, result.business_id, greatest(1, extract(epoch from (result.service_finished_at - result.service_started_at))::integer), v_point)
        on conflict(ticket_id) do nothing;
      update public.businesses b set
        service_minutes = greatest(1, round((select avg(s.duration_seconds) / 60.0 from public.service_sessions s where s.business_id = result.business_id))::integer)
        where b.id = result.business_id;
    end if;
  end if;

  update public.businesses b set
    people_waiting = q.n,
    wait_minutes = q.n * b.service_minutes
    from (select count(*)::integer n from public.queue_tickets where business_id = result.business_id and status = 'waiting') q
    where b.id = result.business_id;
  return result;
end;
$$;

create or replace function public.reserve_queue_ticket(p_ticket_id uuid, p_visitor_id text)
returns public.queue_tickets
language plpgsql
security definer
set search_path = public
as $$
declare result public.queue_tickets;
begin
  update public.queue_tickets
    set status = 'reserved', reserved_until = now() + interval '5 minutes', service_point = null
    where id = p_ticket_id and visitor_id = p_visitor_id and status = 'called'
    returning * into result;
  if result.id is null then raise exception 'El turno cambió o ya no está disponible'; end if;
  return result;
end;
$$;

revoke all on function public.call_next_at_point(uuid, text) from public, anon, authenticated;
revoke all on function public.merchant_update_ticket(uuid, text, text) from public, anon, authenticated;
revoke all on function public.reserve_queue_ticket(uuid, text) from public, anon, authenticated;
grant execute on function public.call_next_at_point(uuid, text) to service_role;
grant execute on function public.merchant_update_ticket(uuid, text, text) to service_role;
grant execute on function public.reserve_queue_ticket(uuid, text) to service_role;
