-- Operator-only. Pre-provision Vault secrets agendalo_reminders_url (full HTTPS
-- Edge endpoint) and agendalo_reminders_cron_secret (matches CRON_SECRET on Edge).
-- Never paste secrets into this file or version control.
begin;
create extension if not exists pg_cron;
create extension if not exists pg_net;

do $$
declare
  v_job bigint;
begin
  if (
    select count(*) from vault.decrypted_secrets
    where name = 'agendalo_reminders_url'
      and decrypted_secret ~ '^https://[^/?#]+/functions/v1/appointment-reminders$'
  ) <> 1 or (
    select count(*) from vault.decrypted_secrets
    where name = 'agendalo_reminders_cron_secret'
      and length(decrypted_secret) >= 32
  ) <> 1 then
    raise exception 'Configure one valid reminder endpoint and one rotated cron secret in Vault first';
  end if;

  for v_job in select jobid from cron.job where jobname in (
    'send-appointment-reminders-daily', 'agendalo-appointment-reminders', 'agendalo-rate-limit-retention'
  ) loop
    perform cron.unschedule(v_job);
  end loop;

  perform cron.schedule('agendalo-appointment-reminders','0 * * * *',$job$
    select net.http_post(
      url := (select decrypted_secret from vault.decrypted_secrets where name = 'agendalo_reminders_url'),
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'agendalo_reminders_cron_secret')
      ),
      body := '{}'::jsonb,
      timeout_milliseconds := 20000
    );
  $job$);

  perform cron.schedule('agendalo-rate-limit-retention','23 3 * * *',$job$
    delete from public.rate_limit_log where created_at < now() - interval '2 days';
  $job$);
end
$$;
commit;
