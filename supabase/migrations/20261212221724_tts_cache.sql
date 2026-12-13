insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'tts-cache',
  'tts-cache',
  true,
  2097152,
  array['audio/mpeg', 'application/json']
)
on conflict (id) do nothing;
