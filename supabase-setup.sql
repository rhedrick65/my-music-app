begin;

create table public.my_music_entries (
  user_id uuid not null references auth.users(id) on delete cascade,
  collection text not null check (collection in ('tracks', 'lists')),
  item_id text not null check (item_id ~ '^[a-zA-Z0-9-]+$'),
  deleted boolean not null default false,
  metadata jsonb not null,
  audio_path text check (audio_path is null or
    split_part(audio_path, '/', 1) = user_id::text),
  audio_type text not null default '',
  audio_name text not null default '',
  primary key (user_id, collection, item_id)
);

alter table public.my_music_entries enable row level security;
revoke all on public.my_music_entries from anon, authenticated;
grant select, insert, update on public.my_music_entries to authenticated;
create policy "My Music account entries" on public.my_music_entries
  for all to authenticated using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

insert into storage.buckets (id, name, public)
values ('my-music-audio', 'my-music-audio', false);

create policy "My Music read own files" on storage.objects
  for select to authenticated using (
    bucket_id = 'my-music-audio' and (storage.foldername(name))[1] = (select auth.uid())::text
  );

create policy "My Music upload own files" on storage.objects
  for insert to authenticated with check (
    bucket_id = 'my-music-audio' and (storage.foldername(name))[1] = (select auth.uid())::text
  );

create policy "My Music retry own uploads" on storage.objects
  for update to authenticated using (
    bucket_id = 'my-music-audio' and (storage.foldername(name))[1] = (select auth.uid())::text
  ) with check (
    bucket_id = 'my-music-audio' and (storage.foldername(name))[1] = (select auth.uid())::text
  );

commit;
