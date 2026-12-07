-- Lingloom user layer (SPEC §9.2). Content (words, grammar, themes) stays versioned in the repo for now;
-- rows reference it by string ids such as word_id = 'kissaten'.

create type public.lang_code as enum ('ja', 'es', 'fr');
create type public.ui_lang as enum ('zh', 'en');
create type public.word_status as enum ('new', 'learning', 'mastered');
create type public.card_type as enum ('R1', 'R2', 'R3', 'K', 'G', 'E');
create type public.session_type as enum ('A', 'B', 'C', 'intro');

create or replace function public.touch_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end $$;

-- profiles ------------------------------------------------------------------
create table public.profiles (
  user_id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null default '',
  ui_language public.ui_lang not null default 'zh',
  onboarded boolean not null default false,
  active_language public.lang_code not null default 'ja',
  pinned_language public.lang_code,
  anchor_minutes smallint not null default 10 check (anchor_minutes in (5, 10, 15, 20)),
  sessions_per_day smallint not null default 2 check (sessions_per_day between 1 and 6),
  silent_default boolean not null default false,
  auto_adjust boolean not null default true,
  reminder boolean not null default false,
  reminder_time time not null default '20:00',
  timezone text not null default 'Asia/Shanghai',
  furigana text not null default 'new' check (furigana in ('all', 'new', 'none')),
  show_stress boolean not null default true,
  show_silent boolean not null default true,
  show_gender boolean not null default true,
  font_scale real not null default 1 check (font_scale between 0.8 and 1.5),
  recent_topics text[] not null default '{}',
  tips_seen jsonb not null default '{}',
  role text not null default 'learner' check (role in ('learner', 'admin')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger profiles_touch before update on public.profiles
  for each row execute function public.touch_updated_at();

-- Learners may never grant themselves admin.
create or replace function public.guard_profile_role() returns trigger
language plpgsql as $$
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    if tg_op = 'INSERT' then
      new.role = 'learner';
    elsif new.role is distinct from old.role then
      raise exception 'role can only be changed by an administrator';
    end if;
  end if;
  return new;
end $$;

create trigger profiles_guard_role before insert or update on public.profiles
  for each row execute function public.guard_profile_role();

-- Create a profile row for every new auth user.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (user_id, display_name)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'display_name', split_part(coalesce(new.email, ''), '@', 1)))
  on conflict (user_id) do nothing;
  return new;
end $$;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- languages -----------------------------------------------------------------
create table public.user_languages (
  user_id uuid not null references auth.users (id) on delete cascade,
  language public.lang_code not null,
  mode text not null default 'main' check (mode in ('main', 'light')),
  daily_new_limit smallint not null default 10 check (daily_new_limit between 5 and 20),
  theme_no smallint not null default 1 check (theme_no >= 1),
  accent_pref text check (accent_pref in ('latam', 'spain')),
  placement_result jsonb,
  added_at timestamptz not null default now(),
  primary key (user_id, language)
);

create table public.theme_progress (
  user_id uuid not null references auth.users (id) on delete cascade,
  language public.lang_code not null,
  theme_no smallint not null,
  status text not null default 'active' check (status in ('active', 'done')),
  manual_advance boolean not null default false,
  started_at timestamptz not null default now(),
  completed_at timestamptz,
  primary key (user_id, language, theme_no)
);

-- vocabulary & review -------------------------------------------------------
create table public.user_words (
  user_id uuid not null references auth.users (id) on delete cascade,
  language public.lang_code not null,
  word_id text not null,
  status public.word_status not null default 'learning',
  marked_known boolean not null default false,
  lapses integer not null default 0,
  source_text_id uuid,
  source_idx smallint,
  updated_at timestamptz not null default now(),
  primary key (user_id, language, word_id)
);
create trigger user_words_touch before update on public.user_words
  for each row execute function public.touch_updated_at();

create table public.custom_words (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  language public.lang_code not null,
  surface text not null check (char_length(surface) between 1 and 60),
  gloss text check (char_length(gloss) <= 200),
  created_at timestamptz not null default now()
);
create index custom_words_user on public.custom_words (user_id, language);

create table public.user_cards (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  language public.lang_code not null,
  word_id text not null,
  card_type public.card_type not null,
  fsrs_state jsonb not null,
  due_at timestamptz not null,
  lapses integer not null default 0,
  payload jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, language, word_id, card_type)
);
create index user_cards_due on public.user_cards (user_id, language, due_at);
create trigger user_cards_touch before update on public.user_cards
  for each row execute function public.touch_updated_at();

create table public.review_logs (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  language public.lang_code not null,
  card_id uuid references public.user_cards (id) on delete set null,
  card_type public.card_type not null,
  target_id text not null,
  rating smallint not null check (rating between 1 and 4),
  elapsed_ms integer check (elapsed_ms >= 0),
  reviewed_at timestamptz not null default now()
);
create index review_logs_user on public.review_logs (user_id, reviewed_at desc);

create table public.user_mnemonics (
  user_id uuid not null references auth.users (id) on delete cascade,
  language public.lang_code not null,
  word_id text not null,
  text text not null check (char_length(text) between 1 and 300),
  source text not null default 'self' check (source in ('self', 'generated')),
  created_at timestamptz not null default now(),
  primary key (user_id, language, word_id)
);

-- texts ---------------------------------------------------------------------
create table public.texts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  language public.lang_code not null,
  theme_no smallint not null,
  topic text not null check (char_length(topic) <= 50),
  genre text not null default 'any',
  series_id uuid,
  stage smallint not null default 1 check (stage in (1, 2)),
  sample_text_id text,
  check_report jsonb,
  fallback_flag boolean not null default false,
  new_word_count smallint not null default 0,
  saved_at timestamptz,
  created_at timestamptz not null default now()
);
create index texts_user on public.texts (user_id, created_at desc);

create table public.text_sentences (
  id uuid primary key default gen_random_uuid(),
  text_id uuid not null references public.texts (id) on delete cascade,
  idx smallint not null,
  original text not null,
  translation jsonb not null,
  tokens jsonb not null,
  annotations jsonb,
  audio_path text,
  unique (text_id, idx)
);

create table public.text_new_word_snapshot (
  text_id uuid not null references public.texts (id) on delete cascade,
  word_id text not null,
  primary key (text_id, word_id)
);

-- practice, sessions, activity ---------------------------------------------
create table public.outputs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  language public.lang_code not null,
  text_id uuid references public.texts (id) on delete set null,
  input text not null check (char_length(input) <= 500),
  correction jsonb,
  created_at timestamptz not null default now()
);
create index outputs_user on public.outputs (user_id, created_at desc);

create table public.sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  language public.lang_code not null,
  type public.session_type not null,
  text_id uuid references public.texts (id) on delete set null,
  state jsonb not null default '{}',
  started_at timestamptz not null default now(),
  completed_at timestamptz
);
create index sessions_open on public.sessions (user_id, started_at desc) where completed_at is null;

create table public.daily_activity (
  user_id uuid not null references auth.users (id) on delete cascade,
  date date not null,
  language public.lang_code not null,
  kinds public.session_type[] not null default '{}',
  minutes integer not null default 0 check (minutes >= 0),
  sessions integer not null default 0 check (sessions >= 0),
  new_words integer not null default 0 check (new_words >= 0),
  reviews integer not null default 0 check (reviews >= 0),
  primary key (user_id, date, language)
);

create table public.feedback (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  target_type text not null check (target_type in ('sentence', 'mnemonic', 'exercise', 'correction', 'text', 'answer')),
  target_id text not null,
  rating text check (rating in ('up', 'down')),
  flag boolean not null default false,
  note text check (char_length(note) <= 500),
  review_status text not null default 'open' check (review_status in ('open', 'confirmed', 'rejected')),
  created_at timestamptz not null default now(),
  unique (user_id, target_type, target_id)
);

create table public.events (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null check (char_length(name) <= 64),
  props jsonb not null default '{}',
  at timestamptz not null default now()
);
create index events_user on public.events (user_id, at desc);

-- RLS -----------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array[
    'profiles', 'user_languages', 'theme_progress', 'user_words', 'custom_words', 'user_cards',
    'review_logs', 'user_mnemonics', 'texts', 'outputs', 'sessions', 'daily_activity', 'feedback', 'events'
  ] loop
    execute format('alter table public.%I enable row level security', t);
    execute format(
      'create policy own_rows on public.%I for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()))',
      t
    );
  end loop;
end $$;

-- Append-only logs: no update/delete from clients.
drop policy own_rows on public.review_logs;
create policy own_select on public.review_logs for select to authenticated using (user_id = (select auth.uid()));
create policy own_insert on public.review_logs for insert to authenticated with check (user_id = (select auth.uid()));
drop policy own_rows on public.events;
create policy own_insert on public.events for insert to authenticated with check (user_id = (select auth.uid()));

-- Profiles are created by the auth trigger and removed with the account.
drop policy own_rows on public.profiles;
create policy own_select on public.profiles for select to authenticated using (user_id = (select auth.uid()));
create policy own_update on public.profiles for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- Child tables of texts inherit ownership from the parent text.
alter table public.text_sentences enable row level security;
alter table public.text_new_word_snapshot enable row level security;
create policy via_text on public.text_sentences for all to authenticated
  using (exists (select 1 from public.texts t where t.id = text_id and t.user_id = (select auth.uid())))
  with check (exists (select 1 from public.texts t where t.id = text_id and t.user_id = (select auth.uid())));
create policy via_text on public.text_new_word_snapshot for all to authenticated
  using (exists (select 1 from public.texts t where t.id = text_id and t.user_id = (select auth.uid())))
  with check (exists (select 1 from public.texts t where t.id = text_id and t.user_id = (select auth.uid())));

revoke all on all tables in schema public from anon;
