-- Historical migration retained by version. It previously hard-coded a
-- credential and one project URL, so it must never provision a scheduled job
-- on a new database. Existing projects keep their migration history.
-- Provision or replace the job with supabase/ops/configure_reminders_cron.sql
-- after securely rotating the historical credential.
select 1;
