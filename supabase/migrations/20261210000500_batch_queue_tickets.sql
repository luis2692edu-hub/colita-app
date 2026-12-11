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
    insert into public.queue_tickets (business_id,customer_name,source,visitor_id)
    values (current_business_id,left(trim(p_customer_name),48),p_source,p_visitor_id)
    returning * into created_ticket;
    return next created_ticket;
    update public.businesses b set people_waiting=q.n,wait_minutes=q.n*b.service_minutes
      from (select count(*)::integer n from public.queue_tickets where queue_tickets.business_id=current_business_id and status='waiting') q
      where b.id=current_business_id;
  end loop;
  return;
end;
$$;

revoke all on function public.join_multiple_queues(uuid[],text,text,text) from public, anon, authenticated;
grant execute on function public.join_multiple_queues(uuid[],text,text,text) to service_role;
