-- Run once in a NEW Supabase project's SQL editor. No service key goes in Vite.
create table public.room_curators (
  user_id uuid primary key references auth.users(id) on delete cascade
);
alter table public.room_curators enable row level security;
grant select on public.room_curators to authenticated;
create policy curator_self on public.room_curators for select to authenticated using (user_id = auth.uid());

create function public.is_room_curator() returns boolean language sql stable security definer
set search_path = '' as $$ select exists(select 1 from public.room_curators where user_id = (select auth.uid())); $$;
revoke all on function public.is_room_curator() from public;
grant execute on function public.is_room_curator() to anon, authenticated;

create table public.room_submissions (
  id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 120),
  author text not null default '' check (char_length(author) <= 80),
  note text not null default '' check (char_length(note) <= 1600),
  image_path text not null unique,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  created_at timestamptz not null default now(),
  check (image_path = user_id::text || '/' || id::text || '.jpg')
);
alter table public.room_submissions enable row level security;
grant select on public.room_submissions to anon, authenticated;
grant insert on public.room_submissions to authenticated;
grant update (status) on public.room_submissions to authenticated;
create policy read_submissions on public.room_submissions for select using
  (status = 'approved' or user_id = (select auth.uid()) or (select public.is_room_curator()));
create policy submit_pending on public.room_submissions for insert to authenticated with check
  (user_id = (select auth.uid()) and status = 'pending');
create policy curate_submissions on public.room_submissions for update to authenticated using
  ((select public.is_room_curator())) with check ((select public.is_room_curator()));

create function public.limit_room_submissions() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtext(new.user_id::text));
  if (select count(*) from public.room_submissions where user_id = new.user_id and created_at > now() - interval '1 day') >= 5 then
    raise exception '每天最多提交五幅作品';
  end if;
  new.created_at := now();
  return new;
end $$;
create trigger room_submission_quota before insert on public.room_submissions for each row execute function public.limit_room_submissions();

insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
values ('room-submissions', 'room-submissions', false, 1200000, array['image/jpeg']);
create policy upload_room_image on storage.objects for insert to authenticated with check
  (bucket_id = 'room-submissions' and (storage.foldername(name))[1] = (select auth.uid())::text and name ~ '^[a-f0-9-]{36}/[a-f0-9-]{36}\.jpg$');
create policy read_room_image on storage.objects for select using
  (bucket_id = 'room-submissions' and (
    (storage.foldername(name))[1] = (select auth.uid())::text or (select public.is_room_curator()) or
    exists(select 1 from public.room_submissions s where s.image_path = name and s.status = 'approved')
  ));
-- Allow client cleanup only for its own upload with no submitted metadata.
create policy cleanup_room_image on storage.objects for delete to authenticated using
  (bucket_id = 'room-submissions' and (storage.foldername(name))[1] = (select auth.uid())::text and
    not exists(select 1 from public.room_submissions s where s.image_path = name));

-- After creating your permanent owner account in Auth, manually add its UUID:
-- insert into public.room_curators(user_id) values ('YOUR_OWNER_AUTH_UUID');
-- Never grant INSERT/UPDATE/DELETE on room_curators to visitors.
