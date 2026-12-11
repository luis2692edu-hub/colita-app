create extension if not exists pgcrypto;

create table public.businesses (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  category text not null,
  location text not null,
  wait_minutes integer not null default 0 check (wait_minutes >= 0),
  service_minutes integer not null default 12 check (service_minutes > 0),
  people_waiting integer not null default 0 check (people_waiting >= 0),
  is_open boolean not null default true,
  accent text not null default 'sage',
  created_at timestamptz not null default now()
);

create table public.queue_tickets (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  customer_name text not null,
  visitor_id text not null,
  source text not null default 'remote' check (source in ('remote','onsite')),
  status text not null default 'waiting' check (status in ('waiting','called','reserved','serving','done','left')),
  ticket_number bigint generated always as identity,
  joined_at timestamptz not null default now(),
  called_at timestamptz,
  reserved_until timestamptz,
  service_started_at timestamptz,
  service_finished_at timestamptz
);

create index queue_tickets_active_idx on public.queue_tickets (business_id, status, joined_at);
create index queue_tickets_customer_idx on public.queue_tickets (lower(customer_name), joined_at desc);

alter table public.businesses enable row level security;
alter table public.queue_tickets enable row level security;

create or replace function public.join_queue(p_business_id uuid, p_customer_name text, p_source text, p_visitor_id text)
returns public.queue_tickets language plpgsql security definer set search_path = public as $$
declare result public.queue_tickets;
begin
  if not exists (select 1 from public.businesses where id = p_business_id and is_open) then
    raise exception 'Este comercio no está disponible';
  end if;
  insert into public.queue_tickets(business_id, customer_name, source, visitor_id)
    values (p_business_id, left(trim(p_customer_name), 48), p_source, p_visitor_id) returning * into result;
  update public.businesses b set people_waiting = q.n, wait_minutes = q.n * b.service_minutes
    from (select count(*)::integer n from public.queue_tickets where business_id = p_business_id and status = 'waiting') q
    where b.id = p_business_id;
  return result;
end $$;

create or replace function public.call_next(p_business_id uuid)
returns public.queue_tickets language plpgsql security definer set search_path = public as $$
declare result public.queue_tickets;
begin
  update public.queue_tickets set status = 'left' where business_id = p_business_id and status in ('called','reserved') and reserved_until < now();
  select * into result from public.queue_tickets where business_id = p_business_id and status = 'waiting'
    order by joined_at for update skip locked limit 1;
  if result.id is null then return null; end if;
  update public.queue_tickets set status = 'called', called_at = now(), reserved_until = now() + interval '2 minutes'
    where id = result.id returning * into result;
  update public.businesses b set people_waiting = q.n, wait_minutes = q.n * b.service_minutes
    from (select count(*)::integer n from public.queue_tickets where business_id = p_business_id and status = 'waiting') q
    where b.id = p_business_id;
  return result;
end $$;

create or replace function public.update_ticket(p_ticket_id uuid, p_status text, p_visitor_id text default null)
returns public.queue_tickets language plpgsql security definer set search_path = public as $$
declare result public.queue_tickets;
begin
  if p_status not in ('reserved','serving','done') then raise exception 'Estado no permitido'; end if;
  if p_status = 'reserved' then
    update public.queue_tickets set status='reserved', reserved_until=now()+interval '5 minutes'
      where id=p_ticket_id and visitor_id=p_visitor_id and status='called' returning * into result;
  elsif p_status = 'serving' then
    update public.queue_tickets set status='serving', service_started_at=now()
      where id=p_ticket_id and status in ('called','reserved') returning * into result;
  else
    update public.queue_tickets set status='done', service_finished_at=now()
      where id=p_ticket_id and status='serving' returning * into result;
  end if;
  if result.id is null then raise exception 'El turno cambió o ya no está disponible'; end if;
  update public.businesses b set people_waiting=q.n,wait_minutes=q.n*b.service_minutes
    from(select count(*)::integer n from public.queue_tickets where business_id=result.business_id and status='waiting') q
    where b.id=result.business_id;
  return result;
end $$;

revoke all on function public.join_queue(uuid,text,text,text) from public, anon, authenticated;
revoke all on function public.call_next(uuid) from public, anon, authenticated;
revoke all on function public.update_ticket(uuid,text,text) from public, anon, authenticated;
grant execute on function public.join_queue(uuid,text,text,text) to service_role;
grant execute on function public.call_next(uuid) to service_role;
grant execute on function public.update_ticket(uuid,text,text) to service_role;

insert into public.businesses (name, category, location, wait_minutes, service_minutes, people_waiting, accent) values
 ('Café Magnolia', 'Restaurante', 'Plaza La Estación · Nivel 1', 14, 18, 3, 'terracotta'),
 ('Banco Uno', 'Banco', 'Plaza La Estación · Nivel 2', 28, 12, 7, 'blue'),
 ('Studio Menta', 'Salón de belleza', 'Plaza La Estación · Nivel 1', 9, 35, 2, 'sage'),
 ('Clínica Sonrisa', 'Dentista', 'Plaza La Estación · Nivel 3', 42, 30, 5, 'lilac');

do $$ begin
  alter publication supabase_realtime add table public.queue_tickets;
exception when duplicate_object then null;
end $$;

do $$ begin
  alter publication supabase_realtime add table public.businesses;
exception when duplicate_object then null;
end $$;
