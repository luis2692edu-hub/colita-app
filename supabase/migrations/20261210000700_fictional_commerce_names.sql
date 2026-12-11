update public.businesses set name=case id
  when '65fde9e5-3dd1-4f1d-9650-cad567d52b33' then 'Restaurante El Patio Alegre'
  when 'f3c5b4f1-2aee-40f6-bf35-9f5aebce9db9' then 'Banco Buen Rumbo'
  when '49bb45c9-54b4-4619-af24-c1f4444d3e2a' then 'Farmacia Sol y Vida'
  when 'd7d14a7f-6f5d-405b-abfe-362c7a72da82' then 'Salón Brisa Bonita'
  when 'a1000000-0000-4000-8000-000000000001' then 'Supermercado La Canastita'
  when 'a1000000-0000-4000-8000-000000000002' then 'Restaurante El Comalito'
  when 'a1000000-0000-4000-8000-000000000003' then 'Panadería Miga de Sol'
  when 'a1000000-0000-4000-8000-000000000004' then 'Panadería El Trigalito'
  when 'a1000000-0000-4000-8000-000000000005' then 'Panadería Dulce Nube'
  when 'a1000000-0000-4000-8000-000000000006' then 'Café Níspero Feliz'
  when 'a1000000-0000-4000-8000-000000000007' then 'Farmacia Botica Lila'
  when 'a1000000-0000-4000-8000-000000000008' then 'Conecta Colibrí'
end
where id in (
  '65fde9e5-3dd1-4f1d-9650-cad567d52b33',
  'f3c5b4f1-2aee-40f6-bf35-9f5aebce9db9',
  '49bb45c9-54b4-4619-af24-c1f4444d3e2a',
  'd7d14a7f-6f5d-405b-abfe-362c7a72da82',
  'a1000000-0000-4000-8000-000000000001',
  'a1000000-0000-4000-8000-000000000002',
  'a1000000-0000-4000-8000-000000000003',
  'a1000000-0000-4000-8000-000000000004',
  'a1000000-0000-4000-8000-000000000005',
  'a1000000-0000-4000-8000-000000000006',
  'a1000000-0000-4000-8000-000000000007',
  'a1000000-0000-4000-8000-000000000008'
);
