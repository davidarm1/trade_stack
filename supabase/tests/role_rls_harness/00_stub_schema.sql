create role authenticated nologin; create role service_role nologin;
create schema auth;
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.sub', true),'')::uuid $$;
grant usage on schema auth, public to authenticated, service_role;
create table tenants(id uuid primary key, bank_name text, updated_at timestamptz);
-- production facts (confirmed 2026-12-07): users.role is enum user_role incl. office; memberships.role is plain text
create type user_role as enum ('owner','office','engineer','viewer');
create table users(id uuid primary key, tenant_id uuid, role user_role, account_type text default 'employee', name text);
create table memberships(id uuid primary key default gen_random_uuid(), user_id uuid, company_id uuid, role text, status text default 'active', expires_at timestamptz, created_at timestamptz default now(), updated_at timestamptz default now());
create table jobs(id uuid primary key default gen_random_uuid(), tenant_id uuid, title text, deleted_at timestamptz, assigned_engineer_id uuid, assigned_engineer_membership_id uuid, created_by_id uuid, created_by_membership_id uuid, approved_by_id uuid, approved_by_membership_id uuid, received_from_engineer_at timestamptz, signature_url text, signed_at timestamptz, jobsheet_url text, invoice_paid_at timestamptz, updated_at timestamptz);
create table job_completions(id uuid primary key default gen_random_uuid(), tenant_id uuid, job_id uuid, engineer_id uuid, engineer_membership_id uuid, work_carried_out text);
create table job_images(id uuid primary key default gen_random_uuid(), tenant_id uuid, job_id uuid, uploaded_by_id uuid, uploaded_by_membership_id uuid);
create table timesheets(id uuid primary key default gen_random_uuid(), tenant_id uuid, user_id uuid, membership_id uuid, approved_by_id uuid, approved_by_membership_id uuid, status text, approved_at timestamptz, travel_hours numeric);
create table wages(id uuid primary key default gen_random_uuid(), tenant_id uuid, user_id uuid, membership_id uuid, approved_by_id uuid, approved_by_membership_id uuid, total_wage numeric);
create table receipts(id uuid primary key default gen_random_uuid(), tenant_id uuid, uploaded_by_id uuid, uploaded_by_membership_id uuid);
create table settings(id uuid primary key default gen_random_uuid(), tenant_id uuid, field_key text, field_value text);
create table quotes(id uuid primary key default gen_random_uuid(), tenant_id uuid, title text);
create table clients(id uuid primary key default gen_random_uuid(), tenant_id uuid, notes text);
create table job_invoice_versions(id uuid primary key default gen_random_uuid(), tenant_id uuid, job_id uuid);
create table stock_items(id uuid primary key default gen_random_uuid(), tenant_id uuid, name text, current_qty numeric, updated_at timestamptz);
create table van_stock(id uuid primary key default gen_random_uuid(), tenant_id uuid, quantity numeric, last_checked_at timestamptz, last_checked_by_id uuid, last_checked_by_membership_id uuid, updated_at timestamptz);
create table stock_movements(id uuid primary key default gen_random_uuid(), tenant_id uuid, membership_id uuid);
create table tenant_files(id uuid primary key default gen_random_uuid(), tenant_id uuid, job_id uuid);
create table vehicles(id uuid primary key default gen_random_uuid(), tenant_id uuid, reg text);
create table vehicle_maintenance_log(id uuid primary key default gen_random_uuid(), tenant_id uuid, description text);
create table contact_log(id uuid primary key default gen_random_uuid(), tenant_id uuid, job_id uuid);
create table onboarding_documents(id uuid primary key default gen_random_uuid(), tenant_id uuid, title text);
grant all on all tables in schema public to authenticated, service_role;
create function public.membership_id_for_company_user(p_user_id uuid, p_company_id uuid) returns uuid language sql stable security definer as $$ select id from memberships where user_id=p_user_id and company_id=p_company_id limit 1 $$;
-- legacy permissive same-tenant policies the migration must remove (as in git today)
alter table vehicles enable row level security; create policy v_all on vehicles for all to authenticated using (true) with check (true);
alter table vehicle_maintenance_log enable row level security; create policy vm_all on vehicle_maintenance_log for all to authenticated using (true) with check (true);
alter table contact_log enable row level security; create policy cl_all on contact_log for all to authenticated using (true) with check (true);
alter table onboarding_documents enable row level security; create policy od_all on onboarding_documents for all to authenticated using (true) with check (true);
alter table receipts enable row level security; create policy r_all on receipts for all to authenticated using (true) with check (true);
-- permissive legacy policies the migration must remove
alter table jobs enable row level security; create policy jobs_update_same_tenant on jobs for update to authenticated using (true);
create policy jobs_select_same_tenant on jobs for select to authenticated using (true);
alter table tenants enable row level security; create policy tenants_select_own on tenants for select to authenticated using (true);
create policy tenants_update_own on tenants for update to authenticated using (true);
alter table memberships enable row level security; create policy memberships_select_own_or_same_tenant on memberships for select to authenticated using (true);
alter table users enable row level security; create policy users_select on users for select to authenticated using (true); create policy users_update_same_tenant on users for update to authenticated using (true);
-- Stand-in for the trigger that already exists in production on public.users
-- (blocks role/tenant/is_active changes except by owners). The real migration
-- does NOT create it; this only lets the harness exercise the same behaviour.
create function public.prevent_user_privilege_change() returns trigger language plpgsql as $$
begin
  if auth.uid() is not null and (new.role is distinct from old.role or new.tenant_id is distinct from old.tenant_id)
     and public.current_user_role() is distinct from 'owner' then
    raise exception 'privileged change blocked' using errcode='42501';
  end if;
  return new;
end $$;
create trigger trg_prevent_user_privilege_change before update on public.users
  for each row execute function public.prevent_user_privilege_change();
