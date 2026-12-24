-- New pricing rule:
--   • a new account starts with 10 credits
--   • one live lead costs 5 credits
--
-- Run this once in Supabase → SQL Editor. It only changes the default for new
-- accounts. Existing balances are left as they are.

alter table public.profiles alter column credits_remaining set default 10;

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, email, full_name, company, country, plan, plan_status, trial_ends_at, credits_remaining, created_at)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data->>'full_name', split_part(new.email, '@', 1)),
    new.raw_user_meta_data->>'company',
    new.raw_user_meta_data->>'country',
    coalesce(new.raw_user_meta_data->>'plan', 'starter'),
    'trial',
    now() + interval '14 days',
    10,
    now()
  )
  on conflict (id) do nothing;

  insert into public.credit_ledger (user_id, delta, reason, created_at)
  values (new.id, 10, 'Trial credits', now());

  return new;
end;
$$;

-- Show the result.
select column_name, column_default
from information_schema.columns
where table_schema = 'public' and table_name = 'profiles' and column_name = 'credits_remaining';

notify pgrst, 'reload schema';
