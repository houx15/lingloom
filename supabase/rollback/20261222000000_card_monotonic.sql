-- Manual rollback only. Pause clients and back up first. Dropping the column
-- removes retry identifiers, but preserves the review rows and all schedules.
begin;
drop trigger if exists user_cards_keep_newer on public.user_cards;
drop policy if exists preserve_card_history on public.user_cards;
drop function if exists public.keep_newer_card();
drop function if exists public.card_version(jsonb,jsonb);
drop index if exists public.review_logs_owner_event;
alter table public.review_logs drop column if exists client_event_id;
commit;
