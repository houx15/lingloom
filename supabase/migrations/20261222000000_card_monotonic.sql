-- A card never moves back on the server, whichever device writes last.
-- Devices merge by fsrs_state.last_review before writing (lib/sync.ts, guardStaleCards); this trigger
-- is the second line of defence for the moment between that check and the write, when two devices race.
-- An update whose card was rated earlier than the stored one is ignored; the stored row stays as it is.
-- Insert is untouched, so a new card always lands.

create or replace function public.keep_newer_card() returns trigger
language plpgsql as $$
declare
  old_at timestamptz;
  new_at timestamptz;
begin
  begin
    old_at := nullif(old.fsrs_state ->> 'last_review', '')::timestamptz;
    new_at := nullif(new.fsrs_state ->> 'last_review', '')::timestamptz;
  exception when others then
    -- A row that does not carry parseable timestamps is left alone.
    return new;
  end;
  if old_at is not null and (new_at is null or new_at < old_at) then
    return old;
  end if;
  return new;
end $$;

drop trigger if exists user_cards_keep_newer on public.user_cards;
create trigger user_cards_keep_newer before update on public.user_cards
  for each row execute function public.keep_newer_card();
