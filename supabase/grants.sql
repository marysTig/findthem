-- FindThem — privileges for the PostgREST roles.
-- Run once in the Supabase SQL Editor if the app answers
-- "permission denied for table ..." (code 42501).
-- Safe to re-run.

grant usage on schema public to anon, authenticated;

grant select, insert on
  public.profiles
  to authenticated;

grant select, insert, update, delete on
  public.businesses,
  public.searches,
  public.search_businesses,
  public.saved_leads,
  public.lead_lists,
  public.lead_list_items,
  public.lead_notes,
  public.exports
  to authenticated;

grant select on public.credit_ledger to authenticated;

grant usage, select on all sequences in schema public to authenticated;

grant execute on function public.spend_credits(integer, text, bigint) to authenticated;
