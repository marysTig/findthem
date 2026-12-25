-- FindThem — privileges for the PostgREST roles.
-- Run once in the Supabase SQL Editor if the app answers
-- "permission denied for table ..." (code 42501).
-- Safe to re-run.

grant usage on schema public to anon, authenticated;

grant select, insert on
  public.profiles
  to authenticated;

grant select, insert, update, delete on
  public.searches,
  public.lead_lists,
  public.lead_list_items,
  public.lead_notes,
  public.exports
  to authenticated;

grant select on public.businesses to authenticated;
grant select on public.search_businesses to authenticated;
grant select, delete on public.saved_leads to authenticated;
grant update (status, updated_at) on public.saved_leads to authenticated;

grant select on public.credit_ledger to authenticated;

grant usage, select on all sequences in schema public to authenticated;

grant execute on function public.spend_credits(integer, text, bigint) to authenticated;
grant execute on function public.save_leads(bigint[]) to authenticated;
-- finalize_search is called by the site worker with service_role only
revoke all on function public.finalize_search(uuid, text, text, text, jsonb, jsonb, text, jsonb, text, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.finalize_search(uuid, text, text, text, jsonb, jsonb, text, jsonb, text, text, text, jsonb) to service_role;
