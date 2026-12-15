-- Comprobante de transferencia de la cita.
-- El cliente que reservó pagando por transferencia sube su comprobante en la
-- pantalla de confirmación (o desde el enlace del correo); el dueño lo revisa
-- en el panel y acepta (confirma la cita) o lo rechaza (la cita sigue
-- pendiente y el cliente puede subir otro).
--
-- Privacidad: el archivo vive en un bucket PRIVADO sin políticas de storage.
-- Solo el servidor (service role) lo escribe y lo lee: el cliente sube con el
-- token secreto de su cita y el dueño lo ve con un enlace firmado de pocos
-- minutos que el servidor genera tras comprobar que la cita es de su negocio.

alter table public.appointments
  add column if not exists transfer_receipt_path text,
  add column if not exists transfer_receipt_status text,
  add column if not exists transfer_receipt_uploaded_at timestamptz,
  add column if not exists transfer_receipt_note text;

alter table public.appointments
  drop constraint if exists appointments_transfer_receipt_status_check;
alter table public.appointments
  add constraint appointments_transfer_receipt_status_check
  check (
    transfer_receipt_status is null
    or (
      transfer_receipt_status in ('submitted', 'accepted', 'rejected')
      and transfer_receipt_path is not null
    )
  );

alter table public.appointments
  drop constraint if exists appointments_transfer_receipt_note_length;
alter table public.appointments
  add constraint appointments_transfer_receipt_note_length
  check (transfer_receipt_note is null or char_length(transfer_receipt_note) <= 500);

-- Para el filtro «comprobantes por revisar» del panel.
create index if not exists appointments_transfer_receipt_submitted_idx
  on public.appointments (business_id)
  where transfer_receipt_status = 'submitted';

-- Bucket privado: imágenes (PNG, JPG, WebP) o PDF de hasta 5 MB.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'transfer-receipts',
  'transfer-receipts',
  false,
  5242880,
  array['image/png', 'image/jpeg', 'image/webp', 'application/pdf']
)
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;
