alter table public.businesses
  add column if not exists demo_people_waiting integer not null default 0 check (demo_people_waiting >= 0),
  add column if not exists is_demo boolean not null default false;

-- Seed visible sample occupancy without creating fake queue_tickets or overwriting live totals.
update public.businesses set is_demo=true, demo_people_waiting=4 where id='65fde9e5-3dd1-4f1d-9650-cad567d52b33';
update public.businesses set is_demo=true, demo_people_waiting=3 where id='f3c5b4f1-2aee-40f6-bf35-9f5aebce9db9';
update public.businesses set is_demo=true, demo_people_waiting=2 where id='49bb45c9-54b4-4619-af24-c1f4444d3e2a';
update public.businesses set is_demo=true, demo_people_waiting=2 where id='d7d14a7f-6f5d-405b-abfe-362c7a72da82';

insert into public.businesses (id,name,category,location,service_minutes,is_open,accent,is_demo,demo_people_waiting) values
 ('a1000000-0000-4000-8000-000000000001','Super Selectos','Supermercado','Metrocentro San Salvador · 8.ª etapa',5,true,'sage',true,3),
 ('a1000000-0000-4000-8000-000000000002','Pollo Campestre','Restaurante','Metrocentro San Salvador · 10.ª etapa',9,true,'terracotta',true,6),
 ('a1000000-0000-4000-8000-000000000003','Panadería La Tecleña','Panadería','Metrocentro San Salvador · 11.ª etapa',5,true,'terracotta',true,2),
 ('a1000000-0000-4000-8000-000000000004','Panadería San Martín','Panadería','Metrocentro San Salvador · 6.ª etapa',5,true,'blue',true,3),
 ('a1000000-0000-4000-8000-000000000005','Panadería El Rosario','Panadería','Metrocentro San Salvador · 5.ª etapa',5,true,'lilac',true,3),
 ('a1000000-0000-4000-8000-000000000006','Cafetería Maquilishuat','Cafetería','Metrocentro San Salvador · 7.ª etapa',7,true,'sage',true,2),
 ('a1000000-0000-4000-8000-000000000007','Farmacias Económicas','Farmacia','Metrocentro San Salvador · 4.ª etapa',8,true,'blue',true,2),
 ('a1000000-0000-4000-8000-000000000008','Tigo','Telefonía','Metrocentro San Salvador · 9.ª etapa',15,true,'lilac',true,3)
on conflict (id) do update set
  name=excluded.name,
  category=excluded.category,
  location=excluded.location,
  service_minutes=excluded.service_minutes,
  is_open=excluded.is_open,
  accent=excluded.accent,
  is_demo=true,
  demo_people_waiting=excluded.demo_people_waiting;
