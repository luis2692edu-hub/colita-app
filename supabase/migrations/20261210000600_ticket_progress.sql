alter table public.queue_tickets
  add column if not exists people_ahead_at_join integer not null default 0 check (people_ahead_at_join >= 0),
  add column if not exists estimated_wait_at_join integer not null default 0 check (estimated_wait_at_join >= 0);

with snapshot as (
  select t.id,
    count(earlier.id)::integer + case when b.is_demo then b.demo_people_waiting else 0 end as ahead,
    b.service_minutes
  from public.queue_tickets t
  join public.businesses b on b.id=t.business_id
  left join public.queue_tickets earlier on earlier.business_id=t.business_id
    and earlier.status in ('waiting','called','reserved','serving')
    and (earlier.joined_at<t.joined_at or (earlier.joined_at=t.joined_at and earlier.ticket_number<t.ticket_number))
  where t.status in ('waiting','called','reserved','serving')
  group by t.id,b.is_demo,b.demo_people_waiting,b.service_minutes
)
update public.queue_tickets t
set people_ahead_at_join=snapshot.ahead,
    estimated_wait_at_join=greatest(1,snapshot.ahead*snapshot.service_minutes)
from snapshot where t.id=snapshot.id;

create or replace function public.join_queue(p_business_id uuid, p_customer_name text, p_source text, p_visitor_id text)
returns public.queue_tickets
language plpgsql
security definer
set search_path = public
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
    where business_id=p_business_id and status in ('waiting','called','reserved','serving');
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
set search_path = public
as $$
declare
  current_business_id uuid;
  created_ticket public.queue_tickets;
  v_service_minutes integer;
  v_demo_waiting integer;
  v_people_ahead integer;
begin
  if cardinality(p_business_ids) is null or cardinality(p_business_ids) < 1 or cardinality(p_business_ids) > 5 then
    raise exception 'Selecciona de 1 a 5 comercios';
  end if;
  if p_customer_name is null or trim(p_customer_name) = '' or p_visitor_id is null or trim(p_visitor_id) = '' then
    raise exception 'Completa tu nombre para tomar turno';
  end if;
  if p_source is null or p_source not in ('remote','onsite') then raise exception 'Origen de turno no válido'; end if;
  if exists (select 1 from unnest(p_business_ids) as ids(id) group by id having count(*) > 1) then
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
      where business_id=current_business_id and status in ('waiting','called','reserved','serving');
    v_people_ahead:=v_people_ahead+v_demo_waiting;
    insert into public.queue_tickets (business_id,customer_name,source,visitor_id,people_ahead_at_join,estimated_wait_at_join)
      values (current_business_id,left(trim(p_customer_name),48),p_source,p_visitor_id,v_people_ahead,greatest(1,v_people_ahead*v_service_minutes))
      returning * into created_ticket;
    return next created_ticket;
    update public.businesses b set people_waiting=q.n,wait_minutes=q.n*b.service_minutes
      from (select count(*)::integer n from public.queue_tickets where queue_tickets.business_id=current_business_id and status='waiting') q
      where b.id=current_business_id;
  end loop;
  return;
end;
$$;

revoke all on function public.join_queue(uuid,text,text,text) from public, anon, authenticated;
grant execute on function public.join_queue(uuid,text,text,text) to service_role;
revoke all on function public.join_multiple_queues(uuid[],text,text,text) from public, anon, authenticated;
grant execute on function public.join_multiple_queues(uuid[],text,text,text) to service_role;
