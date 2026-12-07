-- Allow the 'office' role in memberships.role and users.role.
--
-- git never defined how these columns are constrained (memberships.role is
-- plain text in 20260812090000; the users table is not in migrations at all),
-- but production rejects 'office'. Depending on what production has, the
-- column is an enum type or has a CHECK constraint (or both over time).
-- This handles both, idempotently, and is a no-op when 'office' is already
-- allowed. It never touches rows.
--
-- Allowed set afterwards: owner, office, engineer, viewer.
-- Pre-flight (see review/fix-p1-security.md): make sure no row holds another value,
-- or re-adding a CHECK will fail and roll this migration back.

DO $$
DECLARE
  spec record;
  v_typ record;
  c record;
  v_attnum smallint;
BEGIN
  FOR spec IN SELECT * FROM (VALUES ('memberships', 'role'), ('users', 'role')) AS t(tbl, col) LOOP
    IF to_regclass('public.' || spec.tbl) IS NULL THEN
      CONTINUE;
    END IF;

    -- 1. Enum-typed column: add the value.
    SELECT t.oid, t.typname, t.typtype, n.nspname
      INTO v_typ
    FROM pg_attribute a
    JOIN pg_type t ON t.oid = a.atttypid
    JOIN pg_namespace n ON n.oid = t.typnamespace
    WHERE a.attrelid = ('public.' || spec.tbl)::regclass
      AND a.attname = spec.col
      AND NOT a.attisdropped;

    IF v_typ.typtype = 'e' THEN
      IF NOT EXISTS (
        SELECT 1 FROM pg_enum e WHERE e.enumtypid = v_typ.oid AND e.enumlabel = 'office'
      ) THEN
        EXECUTE format('ALTER TYPE %I.%I ADD VALUE IF NOT EXISTS %L', v_typ.nspname, v_typ.typname, 'office');
      END IF;
    ELSIF v_typ.typtype = 'd' THEN
      RAISE NOTICE '%.% uses domain %.%: review its CHECK constraint by hand', spec.tbl, spec.col, v_typ.nspname, v_typ.typname;
    END IF;

    -- 2. CHECK constraints that only constrain the role column and omit 'office':
    --    replace each (same name) with the four-role list.
    SELECT a.attnum INTO v_attnum
    FROM pg_attribute a
    WHERE a.attrelid = ('public.' || spec.tbl)::regclass AND a.attname = spec.col;

    FOR c IN
      SELECT con.conname, pg_get_constraintdef(con.oid) AS def
      FROM pg_constraint con
      WHERE con.conrelid = ('public.' || spec.tbl)::regclass
        AND con.contype = 'c'
        AND con.conkey = ARRAY[v_attnum]
        AND pg_get_constraintdef(con.oid) NOT LIKE '%office%'
    LOOP
      EXECUTE format('ALTER TABLE public.%I DROP CONSTRAINT %I', spec.tbl, c.conname);
      EXECUTE format(
        'ALTER TABLE public.%I ADD CONSTRAINT %I CHECK (%I::text IN (%L, %L, %L, %L))',
        spec.tbl, c.conname, spec.col, 'owner', 'office', 'engineer', 'viewer'
      );
      RAISE NOTICE 'replaced check constraint % on %.% (was: %)', c.conname, spec.tbl, spec.col, c.def;
    END LOOP;
  END LOOP;
END
$$;
