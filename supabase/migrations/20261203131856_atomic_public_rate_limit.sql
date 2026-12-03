-- Serialize each public-route budget without granting access to client roles.
create index if not exists rate_limit_log_cleanup_idx on public.rate_limit_log (created_at);

create or replace function public.consume_rate_limit(
  p_route text, p_client_key text, p_limit int, p_window_seconds int
) returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_now timestamptz;
  v_count bigint;
begin
  if p_route is null or length(p_route) not between 1 and 80
     or p_client_key is null or length(p_client_key) not between 1 and 100
     or p_limit is null or p_limit not between 1 and 2000
     or p_window_seconds is null or p_window_seconds not between 1 and 3600 then
    return true;
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_route || ':' || p_client_key, 9821));
  v_now := pg_catalog.clock_timestamp();
  select count(*) into v_count from public.rate_limit_log
    where route = p_route and client_ip = p_client_key
      and created_at >= (v_now - pg_catalog.make_interval(secs => p_window_seconds));
  if v_count >= p_limit then
    return true;
  end if;
  insert into public.rate_limit_log (route, client_ip, created_at)
    values (p_route, p_client_key, v_now);
  return false;
end;
$$;

revoke all on function public.consume_rate_limit(text,text,int,int) from public, anon, authenticated;
grant execute on function public.consume_rate_limit(text,text,int,int) to service_role;
