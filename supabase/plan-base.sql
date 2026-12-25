-- New accounts start on a free base plan ("basic") with 10 credits.
-- The base plan has no expiry and no monthly price. Paid plans stay
-- starter / growth / pro (SlickPay, DZD).

alter table public.profiles alter column plan set default 'basic';
alter table public.profiles alter column plan_status set default 'active';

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
    'basic',
    'active',
    null,
    10,
    now()
  )
  on conflict (id) do nothing;

  insert into public.credit_ledger (user_id, delta, reason, created_at)
  values (new.id, 10, 'Base plan credits', now());

  return new;
end;
$$;

-- Admin can also put an account back on the base plan.
create or replace function public.admin_set_user(
  target_user uuid,
  p_plan text default null,
  p_plan_status text default null,
  p_credits integer default null,
  p_admin_note text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  previous integer;
begin
  if not public.is_admin() then
    raise exception 'NOT_ADMIN';
  end if;

  if p_plan is not null and p_plan not in ('basic', 'starter', 'growth', 'pro') then
    raise exception 'INVALID_PLAN';
  end if;

  if p_plan_status is not null and p_plan_status not in ('trial', 'active', 'cancelled', 'suspended') then
    raise exception 'INVALID_STATUS';
  end if;

  if p_credits is not null and p_credits < 0 then
    raise exception 'INVALID_CREDITS';
  end if;

  select credits_remaining into previous from public.profiles where id = target_user;
  if previous is null then
    raise exception 'USER_NOT_FOUND';
  end if;

  update public.profiles
     set plan              = coalesce(p_plan, plan),
         plan_status       = coalesce(p_plan_status, plan_status),
         credits_remaining = coalesce(p_credits, credits_remaining),
         admin_note        = coalesce(p_admin_note, admin_note)
   where id = target_user;

  if p_credits is not null and p_credits <> previous then
    insert into public.credit_ledger (user_id, delta, reason, created_at)
    values (target_user, p_credits - previous, 'Admin adjustment', now());
  end if;
end;
$$;

grant execute on function public.admin_set_user(uuid, text, text, integer, text) to authenticated;

-- Existing trial accounts created under the old rule move to the base plan.
-- Paid accounts (plan_status = 'active' with a paid plan) are left unchanged.
update public.profiles
   set plan = 'basic',
       plan_status = 'active',
       trial_ends_at = null
 where plan = 'starter'
   and plan_status = 'trial';

select plan, plan_status, count(*) as accounts
from public.profiles
group by 1, 2
order by 1, 2;

notify pgrst, 'reload schema';
