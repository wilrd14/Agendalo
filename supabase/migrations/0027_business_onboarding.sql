-- Store the requested plan, not a paid entitlement.
ALTER TABLE public.businesses ADD COLUMN IF NOT EXISTS onboarding_plan text
  CHECK (onboarding_plan IN ('basic', 'pro'));

-- Store the setup atomically. This RPC is reachable only by the server route,
-- and also checks the auth user's verified email inside the same transaction.
CREATE OR REPLACE FUNCTION public.complete_business_onboarding(
  p_owner_id uuid, p_config jsonb
) RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  business_id uuid;
  employee_id uuid;
  owner_email text;
  selected_plan text := p_config->>'plan';
  config jsonb := p_config->'business';
  employee jsonb;
  item jsonb;
  transfer jsonb := p_config->'transfer';
  email_paypal text := nullif(p_config->>'paypalEmail','');
  employee_order int := 0;
BEGIN
  SELECT email INTO owner_email FROM auth.users
    WHERE id = p_owner_id AND email_confirmed_at IS NOT NULL;
  IF owner_email IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Verified email required';
  END IF;
  IF jsonb_typeof(p_config->'employees') IS DISTINCT FROM 'array'
    OR jsonb_typeof(p_config->'services') IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Invalid setup';
  END IF;
  IF jsonb_array_length(p_config->'services') NOT BETWEEN 1 AND 30 THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Invalid services';
  END IF;
  IF selected_plan IS NULL OR selected_plan NOT IN ('basic','pro')
    OR jsonb_array_length(p_config->'employees') NOT BETWEEN 1 AND
      (CASE WHEN selected_plan = 'pro' THEN 5 ELSE 1 END)
    OR (selected_plan <> 'pro' AND email_paypal IS NOT NULL) THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Invalid plan configuration';
  END IF;

  -- Retry-safe and safe against two simultaneous submissions by an owner.
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_owner_id::text,0));
  SELECT id INTO business_id FROM public.businesses WHERE owner_id = p_owner_id LIMIT 1;
  IF business_id IS NOT NULL THEN RETURN business_id; END IF;

  INSERT INTO public.businesses(owner_id,name,slug,description,phone,email,address,onboarding_plan)
    VALUES(p_owner_id,config->>'name',config->>'slug',nullif(config->>'description',''),
      config->>'phone',owner_email,nullif(config->>'address',''),selected_plan)
    RETURNING id INTO business_id;

  INSERT INTO public.availability(business_id,day_of_week,start_time,end_time)
    SELECT business_id,(entry->>'day')::int,(entry->>'start')::time,(entry->>'end')::time
    FROM jsonb_array_elements(p_config->'hours') AS entry;

  FOR employee IN SELECT value FROM jsonb_array_elements(p_config->'employees') LOOP
    -- The existing booking server publishes at most 1 employee before Pro
    -- activates, then 5. Preserve the entered order for that limit.
    INSERT INTO public.employees(business_id,name,specialty,created_at)
      VALUES(business_id,employee->>'name',nullif(employee->>'specialty',''),
        pg_catalog.transaction_timestamp() + employee_order * interval '1 microsecond')
      RETURNING id INTO employee_id;
    employee_order := employee_order + 1;

    IF selected_plan = 'pro' THEN
      INSERT INTO public.availability(business_id,employee_id,day_of_week,start_time,end_time)
        SELECT business_id,employee_id,(entry->>'day')::int,(entry->>'start')::time,(entry->>'end')::time
        FROM jsonb_array_elements(p_config->'hours') AS entry;
    END IF;
  END LOOP;

  FOR item IN SELECT value FROM jsonb_array_elements(p_config->'services') LOOP
    INSERT INTO public.services(business_id,name,duration_minutes,price)
      VALUES(business_id,item->>'name',(item->>'duration')::int,(item->>'price')::numeric);
  END LOOP;

  IF email_paypal IS NOT NULL THEN
    -- Saved preference only: the checkout UI and APIs require paid Pro.
    INSERT INTO public.business_payment_methods(business_id,type,is_enabled,paypal_email)
      VALUES(business_id,'paypal',true,email_paypal);
  END IF;

  IF jsonb_typeof(transfer) = 'object' THEN
    INSERT INTO public.business_payment_methods(business_id,type,is_enabled,bank_name,account_holder,account_number,transfer_notes)
      VALUES(business_id,'transfer',true,transfer->>'bankName',transfer->>'holder',
        transfer->>'number',nullif(transfer->>'notes',''));
  END IF;
  RETURN business_id;
END;
$$;

REVOKE ALL ON FUNCTION public.complete_business_onboarding(uuid, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.complete_business_onboarding(uuid, jsonb) TO service_role;

-- Supabase service role handles all checkout writes; don't allow owners to
-- modify the persisted order, payment status or charge details directly.
DROP POLICY IF EXISTS "Owners can update own payment sessions" ON public.payment_sessions;
