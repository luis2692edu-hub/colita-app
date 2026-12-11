-- Preserve business IDs and current queue tickets while replacing demo names with real Metrocentro San Salvador listings.
update public.businesses set name='El Guapinol', category='Restaurante', location='Metrocentro San Salvador · 8.ª etapa' where name='Café Magnolia';
update public.businesses set name='Banco Agrícola', category='Banco', location='Metrocentro San Salvador · 8.ª etapa' where name='Banco Uno';
update public.businesses set name='Farmacia San Nicolás', category='Farmacia', location='Metrocentro San Salvador · 6.ª etapa' where name='Clínica Sonrisa';
update public.businesses set name='Amandas Salón', category='Salón de belleza', location='Metrocentro San Salvador · 7.ª etapa' where name='Studio Menta';
