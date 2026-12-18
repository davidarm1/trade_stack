\set ON_ERROR_STOP off
\pset tuples_only on
insert into tenants values ('00000000-0000-0000-0000-0000000000aa','Bank','2026-01-01');
insert into users(id,tenant_id,role) values
 ('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-0000000000aa','owner'),
 ('00000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-0000000000aa','office'),
 ('00000000-0000-0000-0000-000000000003','00000000-0000-0000-0000-0000000000aa','engineer'),
 ('00000000-0000-0000-0000-000000000004','00000000-0000-0000-0000-0000000000aa','engineer'),
 ('00000000-0000-0000-0000-000000000005','00000000-0000-0000-0000-0000000000aa','viewer');
insert into memberships(user_id,company_id,role) select id,tenant_id,role from users;
-- job assigned to E1 via LEGACY column only (trigger must fill membership)
insert into jobs(id,tenant_id,title,assigned_engineer_id) values ('00000000-0000-0000-0000-0000000000b1','00000000-0000-0000-0000-0000000000aa','J1','00000000-0000-0000-0000-000000000003');
insert into jobs(id,tenant_id,title,assigned_engineer_id) values ('00000000-0000-0000-0000-0000000000b2','00000000-0000-0000-0000-0000000000aa','J2','00000000-0000-0000-0000-000000000003');
insert into wages(tenant_id,total_wage) values ('00000000-0000-0000-0000-0000000000aa',1);
insert into stock_items(tenant_id,name,current_qty) values ('00000000-0000-0000-0000-0000000000aa','y',1);
insert into van_stock(tenant_id,quantity) values ('00000000-0000-0000-0000-0000000000aa',5),('00000000-0000-0000-0000-0000000000aa',6);
insert into quotes(tenant_id,title) values ('00000000-0000-0000-0000-0000000000aa','Q');
insert into stock_items(id,tenant_id,name,current_qty) values ('00000000-0000-0000-0000-0000000000c1','00000000-0000-0000-0000-0000000000aa','x',5);
select 'backfill/trigger: job membership filled = '||(assigned_engineer_membership_id is not null) from jobs;
create or replace function t(label text, uid text, stmt text, expect text) returns void language plpgsql as $$
declare n int; got text; begin
  perform set_config('request.jwt.sub', uid, false);
  set role authenticated;
  begin
    execute stmt; get diagnostics n = row_count; got := CASE WHEN expect = 'rowsN' AND n > 0 THEN 'rowsN' ELSE 'rows'||n END;
  exception when others then got := 'deny'; end;
  reset role;
  raise notice '% % (expected %, got %)', case when got = expect then 'PASS' else 'FAIL' end, label, expect, got;
end $$;
grant execute on function t(text,text,text,text) to public;
\set own '00000000-0000-0000-0000-000000000001'
\set off '00000000-0000-0000-0000-000000000002'
\set e1 '00000000-0000-0000-0000-000000000003'
\set e2 '00000000-0000-0000-0000-000000000004'
\set vw '00000000-0000-0000-0000-000000000005'
select t($q$owner edits bank details$q$, :'own', $q$update tenants set bank_name='N'$q$, 'rows1');
select t($q$office edits bank details$q$, :'off', $q$update tenants set bank_name='H'$q$, 'rows0');
select t($q$engineer edits bank details$q$, :'e1', $q$update tenants set bank_name='H'$q$, 'rows0');
select t($q$viewer edits bank details$q$, :'vw', $q$update tenants set bank_name='H'$q$, 'rows0');
select t($q$owner writes settings$q$, :'own', $q$insert into settings(tenant_id,field_key) values ('00000000-0000-0000-0000-0000000000aa','k')$q$, 'rows1');
select t($q$office writes settings$q$, :'off', $q$insert into settings(tenant_id,field_key) values ('00000000-0000-0000-0000-0000000000aa','k2')$q$, 'deny');
select t($q$engineer writes settings$q$, :'e1', $q$insert into settings(tenant_id,field_key) values ('00000000-0000-0000-0000-0000000000aa','k3')$q$, 'deny');
select t($q$office deletes settings$q$, :'off', $q$delete from settings$q$, 'rows0');
select t($q$owner edits wages$q$, :'own', $q$update wages set total_wage=2$q$, 'rows1');
select t($q$office edits wages$q$, :'off', $q$update wages set total_wage=3$q$, 'rows0');
select t($q$engineer edits wages$q$, :'e1', $q$update wages set total_wage=3$q$, 'rows0');
select t($q$office inserts wages$q$, :'off', $q$insert into wages(tenant_id) values ('00000000-0000-0000-0000-0000000000aa')$q$, 'deny');
select t($q$owner renames other user$q$, :'own', $q$update users set name='x' where id='00000000-0000-0000-0000-000000000004'$q$, 'rows1');
select t($q$office renames other user$q$, :'off', $q$update users set name='x' where id='00000000-0000-0000-0000-000000000004'$q$, 'rows0');
select t($q$engineer renames other user$q$, :'e1', $q$update users set name='x' where id='00000000-0000-0000-0000-000000000004'$q$, 'rows0');
select t($q$engineer renames self$q$, :'e1', $q$update users set name='me' where id='00000000-0000-0000-0000-000000000003'$q$, 'rows1');
select t($q$engineer promotes self (prod trigger)$q$, :'e1', $q$update users set role='owner' where id='00000000-0000-0000-0000-000000000003'$q$, 'deny');
select t($q$office promotes engineer (prod trigger/policy)$q$, :'off', $q$update users set role='owner' where id='00000000-0000-0000-0000-000000000004'$q$, 'rows0');
select t($q$office creates client$q$, :'off', $q$insert into clients(tenant_id) values ('00000000-0000-0000-0000-0000000000aa')$q$, 'rows1');
select t($q$office edits quote$q$, :'off', $q$update quotes set title='h'$q$, 'rows1');
select t($q$office creates job$q$, :'off', $q$insert into jobs(tenant_id,title) values ('00000000-0000-0000-0000-0000000000aa','new')$q$, 'rows1');
select t($q$office assigns engineer (legacy col)$q$, :'off', $q$update jobs set assigned_engineer_id='00000000-0000-0000-0000-000000000004' where id='00000000-0000-0000-0000-0000000000b2'$q$, 'rows1');
select t($q$office marks invoice paid$q$, :'off', $q$update jobs set invoice_paid_at=now() where id='00000000-0000-0000-0000-0000000000b1'$q$, 'rows1');
select t($q$office edits invoice versions$q$, :'off', $q$insert into job_invoice_versions(tenant_id,job_id) values ('00000000-0000-0000-0000-0000000000aa','00000000-0000-0000-0000-0000000000b1')$q$, 'rows1');
select t($q$office soft-deletes job/invoice$q$, :'off', $q$update jobs set deleted_at=now() where id='00000000-0000-0000-0000-0000000000b2'$q$, 'deny');
select t($q$owner soft-deletes job$q$, :'own', $q$update jobs set deleted_at=now() where id='00000000-0000-0000-0000-0000000000b2'$q$, 'rows1');
select t($q$office edits stock item$q$, :'off', $q$update stock_items set name='n'$q$, 'rows2');
select t($q$office adds stock item$q$, :'off', $q$insert into stock_items(tenant_id,name) values ('00000000-0000-0000-0000-0000000000aa','y')$q$, 'rows1');
select t($q$office books van stock$q$, :'off', $q$insert into van_stock(tenant_id,quantity) values ('00000000-0000-0000-0000-0000000000aa',1)$q$, 'rows1');
select t($q$office approves timesheet (after engineer insert below)$q$, :'off', $q$update timesheets set status='approved', approved_at=now()$q$, 'rows0');
select t($q$engineer writes quote$q$, :'e1', $q$update quotes set title='h'$q$, 'rows0');
select t($q$engineer writes client$q$, :'e1', $q$insert into clients(tenant_id) values ('00000000-0000-0000-0000-0000000000aa')$q$, 'deny');
select t($q$engineer creates job$q$, :'e1', $q$insert into jobs(tenant_id,title) values ('00000000-0000-0000-0000-0000000000aa','x')$q$, 'deny');
select t($q$engineer marks invoice paid (assigned job)$q$, :'e1', $q$update jobs set invoice_paid_at=now() where id='00000000-0000-0000-0000-0000000000b1'$q$, 'deny');
select t($q$engineer saves signature (assigned job)$q$, :'e1', $q$update jobs set signature_url='k', signed_at=now(), updated_at=now() where id='00000000-0000-0000-0000-0000000000b1'$q$, 'rows1');
select t($q$engineer sets received_from_engineer_at$q$, :'e1', $q$update jobs set received_from_engineer_at=now() where id='00000000-0000-0000-0000-0000000000b1'$q$, 'rows1');
select t($q$engineer soft-deletes assigned job$q$, :'e1', $q$update jobs set deleted_at=now() where id='00000000-0000-0000-0000-0000000000b1'$q$, 'deny');
select t($q$engineer2 updates engineer1 job$q$, :'e2', $q$update jobs set signed_at=now() where id='00000000-0000-0000-0000-0000000000b1'$q$, 'rows0');
select t($q$engineer2 reads engineer1 job$q$, :'e2', $q$select * from jobs where id='00000000-0000-0000-0000-0000000000b1'$q$, 'rows0');
select t($q$engineer1 reads own job$q$, :'e1', $q$select * from jobs where id='00000000-0000-0000-0000-0000000000b1'$q$, 'rows1');
select t($q$E1 completion (legacy engineer_id, own job)$q$, :'e1', $q$insert into job_completions(tenant_id,job_id,engineer_id,work_carried_out) values ('00000000-0000-0000-0000-0000000000aa','00000000-0000-0000-0000-0000000000b1','00000000-0000-0000-0000-000000000003','done')$q$, 'rows1');
select t($q$E2 completion on E1 job$q$, :'e2', $q$insert into job_completions(tenant_id,job_id,engineer_id) values ('00000000-0000-0000-0000-0000000000aa','00000000-0000-0000-0000-0000000000b1','00000000-0000-0000-0000-000000000004')$q$, 'deny');
select t($q$E1 photo (legacy uploaded_by_id)$q$, :'e1', $q$insert into job_images(tenant_id,job_id,uploaded_by_id) values ('00000000-0000-0000-0000-0000000000aa','00000000-0000-0000-0000-0000000000b1','00000000-0000-0000-0000-000000000003')$q$, 'rows1');
select t($q$E1 upload file on own job$q$, :'e1', $q$insert into tenant_files(tenant_id,job_id) values ('00000000-0000-0000-0000-0000000000aa','00000000-0000-0000-0000-0000000000b1')$q$, 'rows1');
select t($q$E1 timesheet (legacy user_id, own)$q$, :'e1', $q$insert into timesheets(tenant_id,user_id,status) values ('00000000-0000-0000-0000-0000000000aa','00000000-0000-0000-0000-000000000003','pending')$q$, 'rows1');
select t($q$E1 timesheet for E2$q$, :'e1', $q$insert into timesheets(tenant_id,user_id,status) values ('00000000-0000-0000-0000-0000000000aa','00000000-0000-0000-0000-000000000004','pending')$q$, 'deny');
select t($q$E1 edits own pending timesheet$q$, :'e1', $q$update timesheets set travel_hours=2 where user_id='00000000-0000-0000-0000-000000000003'$q$, 'rows1');
select t($q$E1 approves own timesheet$q$, :'e1', $q$update timesheets set status='approved' where user_id='00000000-0000-0000-0000-000000000003'$q$, 'deny');
select t($q$office approves E1 timesheet$q$, :'off', $q$update timesheets set status='approved', approved_at=now() where user_id='00000000-0000-0000-0000-000000000003'$q$, 'rows1');
select t($q$E1 updates van qty$q$, :'e1', $q$update van_stock set quantity=2, updated_at=now()$q$, 'rows3');
select t($q$E1 store qty (RPC path)$q$, :'e1', $q$update stock_items set current_qty=4, updated_at=now()$q$, 'rows3');
select t($q$E1 renames stock item$q$, :'e1', $q$update stock_items set name='free'$q$, 'deny');
select t($q$viewer updates van stock$q$, :'vw', $q$update van_stock set quantity=9$q$, 'rows0');
select t($q$viewer inserts timesheet$q$, :'vw', $q$insert into timesheets(tenant_id,user_id,status) values ('00000000-0000-0000-0000-0000000000aa','00000000-0000-0000-0000-000000000005','pending')$q$, 'deny');
select t($q$viewer reads jobs$q$, :'vw', $q$select * from jobs$q$, 'rowsN');
select t($q$viewer reads clients$q$, :'vw', $q$select * from clients$q$, 'rowsN');
select t($q$viewer reads invoice versions$q$, :'vw', $q$select * from job_invoice_versions$q$, 'rowsN');
select t($q$viewer reads tenants$q$, :'vw', $q$select * from tenants$q$, 'rowsN');
select t($q$viewer reads quotes$q$, :'vw', $q$select * from quotes$q$, 'rowsN');
select t($q$viewer edits job/invoice$q$, :'vw', $q$update jobs set invoice_paid_at=now() where id='00000000-0000-0000-0000-0000000000b1'$q$, 'rows0');
select t($q$viewer creates job$q$, :'vw', $q$insert into jobs(tenant_id,title) values ('00000000-0000-0000-0000-0000000000aa','v')$q$, 'deny');
select t($q$viewer creates client$q$, :'vw', $q$insert into clients(tenant_id) values ('00000000-0000-0000-0000-0000000000aa')$q$, 'deny');
select t($q$viewer edits quote$q$, :'vw', $q$update quotes set title='v'$q$, 'rows0');
select t($q$viewer edits bank details$q$, :'vw', $q$update tenants set bank_name='v'$q$, 'rows0');
select t($q$viewer edits wages$q$, :'vw', $q$update wages set total_wage=9$q$, 'rows0');
select t($q$viewer writes settings$q$, :'vw', $q$insert into settings(tenant_id,field_key) values ('00000000-0000-0000-0000-0000000000aa','v')$q$, 'deny');
select t($q$viewer adds stock item$q$, :'vw', $q$insert into stock_items(tenant_id,name) values ('00000000-0000-0000-0000-0000000000aa','v')$q$, 'deny');
select t($q$viewer adds vehicle$q$, :'vw', $q$insert into vehicles(tenant_id) values ('00000000-0000-0000-0000-0000000000aa')$q$, 'deny');
select t($q$viewer logs follow-up$q$, :'vw', $q$insert into contact_log(tenant_id) values ('00000000-0000-0000-0000-0000000000aa')$q$, 'deny');
select t($q$viewer adds receipt$q$, :'vw', $q$insert into receipts(tenant_id) values ('00000000-0000-0000-0000-0000000000aa')$q$, 'deny');
select t($q$viewer adds onboarding doc$q$, :'vw', $q$insert into onboarding_documents(tenant_id) values ('00000000-0000-0000-0000-0000000000aa')$q$, 'deny');
select t($q$viewer adds maintenance entry$q$, :'vw', $q$insert into vehicle_maintenance_log(tenant_id) values ('00000000-0000-0000-0000-0000000000aa')$q$, 'deny');
select t($q$viewer renames another user$q$, :'vw', $q$update users set name='v' where id='00000000-0000-0000-0000-000000000004'$q$, 'rows0');
select t($q$office adds vehicle$q$, :'off', $q$insert into vehicles(tenant_id) values ('00000000-0000-0000-0000-0000000000aa')$q$, 'rows1');
select t($q$office logs follow-up$q$, :'off', $q$insert into contact_log(tenant_id) values ('00000000-0000-0000-0000-0000000000aa')$q$, 'rows1');
select t($q$office adds receipt$q$, :'off', $q$insert into receipts(tenant_id) values ('00000000-0000-0000-0000-0000000000aa')$q$, 'rows1');
select t($q$office adds onboarding doc$q$, :'off', $q$insert into onboarding_documents(tenant_id) values ('00000000-0000-0000-0000-0000000000aa')$q$, 'rows1');
select t($q$engineer adds vehicle$q$, :'e1', $q$insert into vehicles(tenant_id) values ('00000000-0000-0000-0000-0000000000aa')$q$, 'deny');
select t($q$engineer logs follow-up$q$, :'e1', $q$insert into contact_log(tenant_id) values ('00000000-0000-0000-0000-0000000000aa')$q$, 'deny');
select t($q$engineer adds own receipt (legacy uploaded_by_id)$q$, :'e1', $q$insert into receipts(tenant_id,uploaded_by_id) values ('00000000-0000-0000-0000-0000000000aa','00000000-0000-0000-0000-000000000003')$q$, 'rows1');
select t($q$engineer adds receipt as someone else$q$, :'e1', $q$insert into receipts(tenant_id,uploaded_by_id) values ('00000000-0000-0000-0000-0000000000aa','00000000-0000-0000-0000-000000000004')$q$, 'deny');
select t($q$engineer adds maintenance entry$q$, :'e1', $q$insert into vehicle_maintenance_log(tenant_id) values ('00000000-0000-0000-0000-0000000000aa')$q$, 'rows1');
select t($q$engineer adds onboarding doc$q$, :'e1', $q$insert into onboarding_documents(tenant_id) values ('00000000-0000-0000-0000-0000000000aa')$q$, 'deny');
select t($q$office promotes self to owner$q$, :'off', $q$update users set role='owner' where id='00000000-0000-0000-0000-000000000002'$q$, 'deny');
