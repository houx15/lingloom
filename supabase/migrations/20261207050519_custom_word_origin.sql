alter table public.custom_words
  add column origin text not null default 'manual'
  check (origin in ('manual', 'generated'));
