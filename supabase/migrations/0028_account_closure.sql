-- A server-only lease prevents subscription creation while account closure is
-- cancelling PayPal billing. It also serializes duplicate requests.
CREATE TABLE public.account_operation_leases (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  token uuid NOT NULL,
  expires_at timestamptz NOT NULL
);

ALTER TABLE public.account_operation_leases ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.account_operation_leases FROM anon, authenticated, PUBLIC;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.account_operation_leases TO service_role;

CREATE FUNCTION public.acquire_account_operation(p_user_id uuid, p_token uuid)
RETURNS boolean
LANGUAGE sql
SECURITY INVOKER
SET search_path = ''
AS $$
  WITH acquired AS (
    INSERT INTO public.account_operation_leases AS lease (user_id, token, expires_at)
    VALUES (p_user_id, p_token, now() + interval '10 minutes')
    ON CONFLICT (user_id) DO UPDATE
      SET token = excluded.token, expires_at = excluded.expires_at
      WHERE lease.expires_at <= now()
    RETURNING 1
  )
  SELECT EXISTS (SELECT 1 FROM acquired);
$$;

REVOKE EXECUTE ON FUNCTION public.acquire_account_operation(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.acquire_account_operation(uuid, uuid) TO service_role;
