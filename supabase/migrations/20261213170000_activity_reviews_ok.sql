alter table public.daily_activity
  add column reviews_ok integer not null default 0 check (reviews_ok >= 0);
