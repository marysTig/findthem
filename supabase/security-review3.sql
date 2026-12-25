-- Security review 3: harden saved_leads / search_businesses writes and move
-- search finalisation + trust to the server only. Safe to re-run.

-- ─── 1. saved_leads / search_businesses ────────────────────────────────────
-- A user may not insert any business_id they like. New rows are created only
-- by server-side SECURITY DEFINER functions (finalize_search, save_leads).
-- search_businesses is read-only for the app; saved_leads can only change the
-- status and the updated_at timestamp, never business_id or user_id.
revoke insert, update, delete on public.search_businesses from authenticated;
grant select on public.search_businesses to authenticated;

revoke insert, update on public.saved_leads from authenticated;
grant select, delete on public.saved_leads to authenticated;
grant update (status, updated_at) on public.saved_leads to authenticated;

-- Save leads that already belong to the user (linked to one of their searches,
-- or already saved). Any other business id is ignored.
create or replace function public.save_leads(p_business_ids bigint[])
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_id bigint;
  v_added integer := 0;
  v_total integer;
begin
  if v_user is null then raise exception 'NOT_AUTHENTICATED'; end if;

  select count(*) into v_total from public.saved_leads where user_id = v_user;
  if p_business_ids is null or array_length(p_business_ids, 1) is null then
    return jsonb_build_object('added', 0, 'total', v_total);
  end if;
  if array_length(p_business_ids, 1) > 500 then
    raise exception 'TOO_MANY';
  end if;

  for v_id in select distinct unnest(p_business_ids) loop
    if exists (
      select 1 from public.search_businesses sb
      join public.searches s on s.id = sb.search_id
      where sb.business_id = v_id and s.user_id = v_user
    ) or exists (
      select 1 from public.saved_leads sl
      where sl.business_id = v_id and sl.user_id = v_user
    ) then
      insert into public.saved_leads (user_id, business_id, status, created_at, updated_at)
      values (v_user, v_id, 'new', now(), now())
      on conflict (user_id, business_id) do nothing;
      if found then
        v_added := v_added + 1;
      end if;
    end if;
  end loop;

  select count(*) into v_total from public.saved_leads where user_id = v_user;
  return jsonb_build_object('added', v_added, 'total', v_total);
end;
$$;

revoke all on function public.save_leads(bigint[]) from public, anon, authenticated;
grant execute on function public.save_leads(bigint[]) to authenticated;

-- ─── 2. finalize_search: server only, explicit user id ─────────────────────
-- The Google search now runs in the site worker. The worker calls this
-- function with the service_role key and the user id it verified from the
-- bearer token, so the browser cannot choose the user or the business rows.
drop function if exists public.finalize_search(text, text, text, jsonb, jsonb, text, jsonb, text, text, text, jsonb);

create or replace function public.finalize_search(
  p_user_id uuid,
  p_label text,
  p_country text,
  p_region text,
  p_cities jsonb,
  p_categories jsonb,
  p_keyword text,
  p_filters jsonb,
  p_provider text,
  p_mode text,
  p_notes text,
  p_businesses jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := p_user_id;
  v_profile public.profiles;
  v_max integer;
  v_item jsonb;
  v_business_id bigint;
  v_search_id bigint;
  v_new_count integer := 0;
  v_total integer := 0;
  v_cost integer := 0;
  v_already boolean;
  v_remaining integer;
begin
  if v_user is null then raise exception 'NOT_AUTHENTICATED'; end if;

  select * into v_profile from public.profiles where id = v_user for update;
  if not found then raise exception 'PROFILE_NOT_FOUND'; end if;

  if v_profile.trial_ends_at is not null and v_profile.trial_ends_at < now() then
    update public.profiles set plan_status = 'expired' where id = v_user and plan_status <> 'expired';
    raise exception 'PLAN_EXPIRED';
  end if;

  v_max := case v_profile.plan when 'pro' then 500 when 'growth' then 300 else 100 end;

  if p_businesses is null or jsonb_typeof(p_businesses) <> 'array' then
    p_businesses := '[]'::jsonb;
  end if;
  if jsonb_array_length(p_businesses) > v_max then
    raise exception 'PLAN_LIMIT';
  end if;

  insert into public.searches (user_id, label, country, region, cities, categories, keyword, filters, provider, mode, results_count, credits_spent, notes)
  values (v_user, coalesce(p_label,'Search'), p_country, p_region, coalesce(p_cities,'[]'::jsonb), coalesce(p_categories,'[]'::jsonb), p_keyword, coalesce(p_filters,'{}'::jsonb), coalesce(p_provider,'google_places'), coalesce(p_mode,'live'), 0, 0, p_notes)
  returning id into v_search_id;

  for v_item in select value from jsonb_array_elements(p_businesses)
  loop
    v_total := v_total + 1;
    insert into public.businesses (
      source, source_id, name, category_key, category_label, country, region, city, address, phone, email, website, latitude, longitude, source_url, quality_score, score_breakdown, verification_status, verification_note, last_verified_at, raw_json
    ) values (
      v_item->>'source', v_item->>'source_id', coalesce(v_item->>'name',''), v_item->>'category_key', v_item->>'category_label', v_item->>'country', v_item->>'region', v_item->>'city', v_item->>'address', v_item->>'phone', v_item->>'email', v_item->>'website',
      nullif(v_item->>'latitude','')::double precision, nullif(v_item->>'longitude','')::double precision, v_item->>'source_url', coalesce(nullif(v_item->>'quality_score','')::integer, 0), v_item->'score_breakdown', coalesce(v_item->>'verification_status','unverified'), v_item->>'verification_note',
      nullif(v_item->>'last_verified_at','')::timestamptz, v_item->'raw_json'
    )
    on conflict (source, source_id) do update set
      name = excluded.name,
      category_key = excluded.category_key,
      category_label = excluded.category_label,
      country = excluded.country,
      region = excluded.region,
      city = excluded.city,
      address = excluded.address,
      phone = excluded.phone,
      email = excluded.email,
      website = excluded.website,
      latitude = excluded.latitude,
      longitude = excluded.longitude,
      source_url = excluded.source_url,
      quality_score = excluded.quality_score,
      score_breakdown = excluded.score_breakdown,
      verification_status = excluded.verification_status,
      verification_note = excluded.verification_note,
      last_verified_at = excluded.last_verified_at,
      raw_json = excluded.raw_json
    returning id into v_business_id;

    insert into public.search_businesses (search_id, business_id, score)
    values (v_search_id, v_business_id, coalesce((v_item->>'quality_score')::integer, 0))
    on conflict (search_id, business_id) do nothing;

    select exists (select 1 from public.saved_leads where user_id = v_user and business_id = v_business_id) into v_already;
    if not v_already then
      v_new_count := v_new_count + 1;
    end if;

    insert into public.saved_leads (user_id, business_id, status, created_at, updated_at)
    values (v_user, v_business_id, 'new', now(), now())
    on conflict (user_id, business_id) do nothing;
  end loop;

  v_cost := v_new_count * 5;
  if v_cost > 0 then
    update public.profiles
       set credits_remaining = credits_remaining - v_cost
     where id = v_user and credits_remaining >= v_cost
     returning credits_remaining into v_remaining;
    if v_remaining is null then
      raise exception 'NO_CREDITS';
    end if;
  else
    v_remaining := v_profile.credits_remaining;
  end if;

  update public.searches
     set results_count = v_total, credits_spent = v_cost
   where id = v_search_id;

  if v_cost > 0 then
    insert into public.credit_ledger (user_id, delta, reason, search_id, created_at)
    values (v_user, -v_cost, 'Search credits (' || coalesce(p_label,'Search') || ')', v_search_id, now());
  end if;

  return jsonb_build_object(
    'search_id', v_search_id,
    'results_count', v_total,
    'new_leads', v_new_count,
    'credits_spent', v_cost,
    'credits_remaining', v_remaining
  );
end;
$$;

revoke all on function public.finalize_search(uuid, text, text, text, jsonb, jsonb, text, jsonb, text, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.finalize_search(uuid, text, text, text, jsonb, jsonb, text, jsonb, text, text, text, jsonb) to service_role;

-- ─── 3. service_role grants for the worker (lead refresh / verify / search) ─
grant select, insert, update on public.businesses to service_role;
grant select on public.search_businesses to service_role;
grant select on public.saved_leads to service_role;
