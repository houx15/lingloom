-- Keep in lockstep with lib/progress.ts. An observed successor always has
-- higher FSRS reps, even when the phone clock moves backwards. Concurrent
-- branches at the same depth use a logical revision, review time and ASCII id.
-- No data rewrite, grant changes or dependency on a particular RLS policy.
create or replace function public.card_version(fsrs jsonb, payload jsonb)
returns table(rated boolean, reps bigint, revision bigint, reviewed_ms bigint, device text)
language plpgsql stable set search_path = '' as $$
declare
  stamp text := fsrs ->> 'last_review';
begin
  rated := false;
  reviewed_ms := 0;
  if stamp ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}([.][0-9]{1,6})?Z$' then
    begin
      reviewed_ms := floor(extract(epoch from stamp::timestamptz) * 1000)::bigint;
      rated := to_char(stamp::timestamptz at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS') = left(stamp, 19);
    exception when invalid_datetime_format or datetime_field_overflow then
      rated := false;
    end;
  end if;
  if not rated then reviewed_ms := 0; end if;
  reps := 0;
  if jsonb_typeof(fsrs -> 'reps') = 'number' and (fsrs ->> 'reps') ~ '^[0-9]{1,16}([.]0+)?$' then
    reps := (fsrs ->> 'reps')::numeric::bigint;
    if reps > 9007199254740991 then reps := 0; end if;
  end if;
  revision := 0;
  if jsonb_typeof(payload -> 'rev') = 'number' and (payload ->> 'rev') ~ '^[0-9]{1,16}([.]0+)?$' then
    revision := (payload ->> 'rev')::numeric::bigint;
    if revision > 9007199254740991 then revision := 0; end if;
  end if;
  if revision = 0 then revision := reviewed_ms; end if;
  device := case when jsonb_typeof(payload -> 'dev') = 'string' and
    (payload ->> 'dev') collate "C" ~ '^[A-Za-z0-9_-]*$' then payload ->> 'dev' else '' end;
  return next;
end $$;

-- An offset timestamp can be valid ISO while looking unrated to the client.
-- Check the actual comparator (including calendar validity) before enabling it.
do $$
begin
  lock table public.user_cards in share row exclusive mode;
  if exists (
    select 1 from public.user_cards c
    cross join lateral public.card_version(c.fsrs_state, c.payload) v
    where c.fsrs_state ->> 'last_review' is not null and not v.rated
  ) then
    raise exception 'Non-canonical user_cards.last_review. Inspect and normalize to UTC before retrying.'
      using errcode = '22007';
  end if;
end $$;

create or replace function public.keep_newer_card() returns trigger
language plpgsql set search_path = '' as $$
declare
  incoming record;
  stored record;
begin
  select * into incoming from public.card_version(new.fsrs_state, new.payload);
  if not incoming.rated and new.fsrs_state ->> 'last_review' is not null then
    raise exception 'Invalid card review timestamp' using errcode = '22007';
  end if;
  if tg_op = 'UPDATE' then
    select * into stored from public.card_version(old.fsrs_state, old.payload);
    if (incoming.rated, incoming.reps, incoming.revision, incoming.reviewed_ms, incoming.device collate "C")
       <= (stored.rated, stored.reps, stored.revision, stored.reviewed_ms, stored.device collate "C") then
      -- RETURNING must expose the actual winner. The normal touch trigger
      -- may advance updated_at, which is deliberately not a rating version.
      return old;
    end if;
  end if;
  return new;
end $$;

drop trigger if exists user_cards_keep_newer on public.user_cards;
create trigger user_cards_keep_newer before insert or update on public.user_cards
  for each row execute function public.keep_newer_card();

-- Cards have no per-card delete/reset operation. In particular, a stale client
-- must not turn an omitted row into a hard delete followed by a stale insert.
-- Account deletion still cascades through the foreign key. Administrative
-- deletion remains possible, and clean clients honor that absence on pull.
drop policy if exists preserve_card_history on public.user_cards;
create policy preserve_card_history on public.user_cards as restrictive
  for delete to authenticated using (false);

-- A retry after a lost response must not duplicate a review. Old clients can
-- still append rows without a key. Two taps at the same time are distinct.
alter table public.review_logs add column if not exists client_event_id uuid;
create unique index if not exists review_logs_owner_event
  on public.review_logs (user_id, client_event_id);
