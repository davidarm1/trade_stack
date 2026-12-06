-- Atomic stock bookings. One function books a stock movement and changes the
-- affected quantity in a single transaction: lock the quantity row, check
-- there is enough, insert the ledger row, update the quantity.
--
-- SECURITY INVOKER (default) on purpose: every read/write runs under the
-- caller's RLS (stock_items / stock_movements / van_stock same-tenant
-- policies; movements also require membership_id = current_user_membership_id()).
-- Requires current_user_tenant_id() and current_user_membership_id()
-- (20261116090000_support_sessions.sql). Idempotent: safe to re-run.
--
-- p_scope:
--   'store'    store-room in/out: changes stock_items.current_qty
--   'van_load' store room -> van: decrements stock_items.current_qty (must
--              cover p_quantity) and increments van_stock (p_vehicle_id req.)
--   'van_use'  van -> job: decrements van_stock only (p_vehicle_id req.);
--              the store room is not touched

CREATE OR REPLACE FUNCTION public.book_stock_movement(
  p_tenant_id uuid,
  p_membership_id uuid,
  p_stock_item_id uuid,
  p_scope text,
  p_direction text,
  p_quantity numeric,
  p_job_id uuid DEFAULT NULL,
  p_vehicle_id uuid DEFAULT NULL,
  p_notes text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_store_qty numeric;
  v_van_id uuid;
  v_van_qty numeric;
  v_movement_id uuid;
  v_new_store_qty numeric;
  v_new_van_qty numeric;
BEGIN
  IF p_quantity IS NULL OR p_quantity <= 0 THEN
    RAISE EXCEPTION 'Quantity must be greater than zero.' USING ERRCODE = '22023';
  END IF;
  IF p_scope NOT IN ('store', 'van_load', 'van_use') THEN
    RAISE EXCEPTION 'Unknown stock booking scope: %', p_scope USING ERRCODE = '22023';
  END IF;
  IF p_direction NOT IN ('in', 'out') THEN
    RAISE EXCEPTION 'Direction must be in or out.' USING ERRCODE = '22023';
  END IF;
  IF p_scope IN ('van_load', 'van_use') AND p_direction <> 'out' THEN
    RAISE EXCEPTION 'Van bookings must be direction out.' USING ERRCODE = '22023';
  END IF;
  IF p_scope IN ('van_load', 'van_use') AND p_vehicle_id IS NULL THEN
    RAISE EXCEPTION 'A vehicle is required for van bookings.' USING ERRCODE = '22023';
  END IF;
  IF p_scope = 'van_use' AND p_job_id IS NULL THEN
    RAISE EXCEPTION 'A job is required to use van stock.' USING ERRCODE = '22023';
  END IF;

  -- Caller must book as themselves, in their own company.
  IF p_tenant_id IS DISTINCT FROM public.current_user_tenant_id() THEN
    RAISE EXCEPTION 'Not allowed to book stock for this company.' USING ERRCODE = '42501';
  END IF;
  IF p_membership_id IS DISTINCT FROM public.current_user_membership_id() THEN
    RAISE EXCEPTION 'Membership does not match the signed-in user.' USING ERRCODE = '42501';
  END IF;

  -- Lock the store-room row (also serialises van loads of the same item).
  SELECT current_qty INTO v_store_qty
    FROM public.stock_items
   WHERE id = p_stock_item_id AND tenant_id = p_tenant_id
   FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Stock item not found.' USING ERRCODE = 'P0002';
  END IF;

  IF p_vehicle_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.vehicles WHERE id = p_vehicle_id AND tenant_id = p_tenant_id
  ) THEN
    RAISE EXCEPTION 'Vehicle not found.' USING ERRCODE = 'P0002';
  END IF;

  IF p_job_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.jobs WHERE id = p_job_id AND tenant_id = p_tenant_id
  ) THEN
    RAISE EXCEPTION 'Job not found.' USING ERRCODE = 'P0002';
  END IF;

  IF p_scope = 'van_use' THEN
    SELECT id, quantity INTO v_van_id, v_van_qty
      FROM public.van_stock
     WHERE tenant_id = p_tenant_id
       AND vehicle_id = p_vehicle_id
       AND stock_item_id = p_stock_item_id
     FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'This item is not on the van.' USING ERRCODE = 'P0002';
    END IF;
    IF v_van_qty < p_quantity THEN
      RAISE EXCEPTION 'Insufficient stock on the van: % available, % requested.', v_van_qty, p_quantity
        USING ERRCODE = 'P0001';
    END IF;
    v_new_van_qty := v_van_qty - p_quantity;
    v_new_store_qty := v_store_qty;
  ELSE
    IF p_direction = 'out' AND v_store_qty < p_quantity THEN
      RAISE EXCEPTION 'Insufficient store-room stock: % available, % requested.', v_store_qty, p_quantity
        USING ERRCODE = 'P0001';
    END IF;
    v_new_store_qty := CASE WHEN p_direction = 'in'
                            THEN v_store_qty + p_quantity
                            ELSE v_store_qty - p_quantity END;
  END IF;

  INSERT INTO public.stock_movements (
    tenant_id, stock_item_id, direction, quantity,
    job_id, vehicle_id, membership_id, notes
  ) VALUES (
    p_tenant_id, p_stock_item_id, p_direction, p_quantity,
    p_job_id, p_vehicle_id, p_membership_id, p_notes
  )
  RETURNING id INTO v_movement_id;

  IF p_scope = 'van_use' THEN
    UPDATE public.van_stock
       SET quantity = v_new_van_qty, updated_at = now()
     WHERE id = v_van_id;
  ELSE
    UPDATE public.stock_items
       SET current_qty = v_new_store_qty, updated_at = now()
     WHERE id = p_stock_item_id AND tenant_id = p_tenant_id;

    IF p_scope = 'van_load' THEN
      INSERT INTO public.van_stock (tenant_id, vehicle_id, stock_item_id, quantity)
      VALUES (p_tenant_id, p_vehicle_id, p_stock_item_id, p_quantity)
      ON CONFLICT (vehicle_id, stock_item_id)
      DO UPDATE SET quantity = public.van_stock.quantity + EXCLUDED.quantity,
                    updated_at = now()
      RETURNING quantity INTO v_new_van_qty;
    END IF;
  END IF;

  RETURN jsonb_build_object(
    'movement_id', v_movement_id,
    'stock_item_qty', v_new_store_qty,
    'van_qty', v_new_van_qty
  );
END;
$$;

REVOKE ALL ON FUNCTION public.book_stock_movement(uuid, uuid, uuid, text, text, numeric, uuid, uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.book_stock_movement(uuid, uuid, uuid, text, text, numeric, uuid, uuid, text) TO authenticated;
