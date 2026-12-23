-- Grants for the site worker (SlickPay payment confirmation).
-- The worker uses the service_role key to apply a paid plan and to write the
-- credit ledger row after SlickPay confirms an invoice.

grant select, update on public.profiles to service_role;
grant select, insert on public.credit_ledger to service_role;
grant usage, select on all sequences in schema public to service_role;

-- Control: return the grants for these two tables.
select json_build_object(
  'profiles', (select array_agg(privilege_type) from information_schema.role_table_grants where grantee = 'service_role' and table_name = 'profiles'),
  'credit_ledger', (select array_agg(privilege_type) from information_schema.role_table_grants where grantee = 'service_role' and table_name = 'credit_ledger')
) as result;
