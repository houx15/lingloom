-- Run with psql -v ON_ERROR_STOP=1 after applying the migration to a local
-- database. No account required. These temporary rows never touch user data.
begin;
create temporary table ratings (
  id int primary key, fsrs_state jsonb, payload jsonb, grade text
);
insert into ratings values (1, '{"reps":5,"last_review":"2026-12-21T00:32:00.000Z"}', '{"rev":17,"dev":"b"}', 'original');
-- Without the guard the same stale upsert really does replace the schedule.
insert into ratings values (1, '{"reps":4,"last_review":"2026-12-21T00:33:00.000Z"}', '{"rev":20}', 'stale')
on conflict(id) do update set fsrs_state=excluded.fsrs_state, grade=excluded.grade;
do $$ begin
  assert (select grade = 'stale' from ratings);
end $$;
update ratings set fsrs_state='{"reps":5,"last_review":"2026-12-21T00:32:00.000Z"}', grade='original';
create trigger test_version before insert or update on ratings
  for each row execute function public.keep_newer_card();
do $$
declare
  returned text;
begin
  insert into ratings values (1, '{"reps":4,"last_review":"2026-12-21T00:33:00.000Z"}', '{"rev":20}', 'stale')
    on conflict(id) do update set fsrs_state=excluded.fsrs_state, payload=excluded.payload, grade=excluded.grade
    returning grade into returned;
  assert returned = 'original', 'RETURNING must identify the winning row';
  update ratings set fsrs_state='{"reps":2,"last_review":"2026-12-21T00:32:00.000Z"}', grade='fewer';
  update ratings set payload='{"rev":16,"dev":"z"}', grade='lower revision';
  update ratings set payload='{"rev":17,"dev":"a"}', grade='lower id';
  update ratings set grade='different grade with same version';
  update ratings set fsrs_state='{"reps":0,"last_review":null}', grade='reset';
  assert (select grade = 'original' from ratings), 'stale or equal update won';
  update ratings set payload='{"rev":17,"dev":"z"}', grade='device z';
  assert (select grade = 'device z' from ratings), 'ASCII tie-break failed';
  update ratings set fsrs_state='{"reps":6,"last_review":"2026-12-21T00:30:00Z"}', payload='{"rev":18,"dev":"a"}', grade='successor';
  assert (select grade = 'successor' from ratings), 'clock skew beat observed progress';
  begin
    update ratings set fsrs_state='{"reps":7,"last_review":"bad-date"}';
    raise exception 'malformed timestamp was accepted';
  exception when invalid_datetime_format then null;
  end;
  assert (select grade = 'successor' from ratings);
  assert (select revision = 1767225600123 from public.card_version('{"last_review":"2026-01-01T00:00:00.123456Z"}', null));
  assert (select not rated from public.card_version('{"last_review":"2026-02-31T00:00:00Z"}', null));
  assert (select not rated from public.card_version('{"last_review":"2026-12-20T10:00:00+00:00"}', null));
  assert exists (select from pg_index where indexrelid = 'public.review_logs_owner_event'::regclass
    and indrelid = 'public.review_logs'::regclass and indisvalid and indisunique);
  assert exists (select from pg_trigger where tgrelid = 'public.user_cards'::regclass and tgname = 'user_cards_keep_newer' and tgenabled = 'O');
end $$;
rollback;
