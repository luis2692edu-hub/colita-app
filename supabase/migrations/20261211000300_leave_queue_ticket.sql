create or replace function public.leave_queue(p_ticket_id uuid,p_visitor_id text)
returns public.queue_tickets
language plpgsql
security definer
set search_path=public
as $$
declare
  result public.queue_tickets;
begin
  if trim(coalesce(p_visitor_id,''))='' then raise exception 'No encontramos tu dispositivo'; end if;
  update public.queue_tickets
    set status='left',reserved_until=null,paused_at=null
    where id=p_ticket_id
      and visitor_id=p_visitor_id
      and status in ('waiting','called','reserved','paused')
    returning * into result;
  if result.id is null then raise exception 'Este turno ya no se puede cancelar'; end if;

  update public.businesses b set
    people_waiting=q.n,
    wait_minutes=q.n*b.service_minutes
    from (select count(*)::integer n from public.queue_tickets where business_id=result.business_id and status='waiting') q
    where b.id=result.business_id;
  return result;
end;
$$;

revoke all on function public.leave_queue(uuid,text) from public,anon,authenticated;
grant execute on function public.leave_queue(uuid,text) to service_role;
