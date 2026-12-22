-- Read-only. Expect 0 before deploying either the client or the migration.
-- Inspect exceptions before converting verified instants to UTC. The migration
-- also checks calendar validity under a lock with the real version comparator.
select count(*) as noncanonical_last_review
from public.user_cards
where fsrs_state ->> 'last_review' is not null
  and fsrs_state ->> 'last_review' !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}([.][0-9]{1,6})?Z$';
