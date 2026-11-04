-- Los paneles del dueño (Inicio, Calendario, Citas, Clientes) leen el nombre,
-- email y teléfono del cliente con un join a public.users, pero la única política
-- SELECT de users es "ver tu propio perfil", así que el join llega vacío y todo
-- aparece como «Cliente». Esto deja al dueño ver solo a los usuarios que tienen
-- al menos una cita en alguno de sus negocios.
create policy "Business owners can view their clients"
  on public.users for select to authenticated
  using (
    exists (
      select 1
      from public.appointments a
      join public.businesses b on b.id = a.business_id
      where a.client_id = users.id
        and b.owner_id = auth.uid()
    )
  );
