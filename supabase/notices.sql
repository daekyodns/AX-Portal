-- 안내 팝업 (관리자가 작성, 로그인한 직원에게 포털 첫 화면에서 팝업으로 표시)
-- 텍스트와 이미지 모두 가능. 이미지는 Storage 'notice-images' (비공개, 로그인한 사람만 볼 수 있음)

create table if not exists public.notices (
  id          uuid primary key default gen_random_uuid(),
  title       text not null check (length(title) between 1 and 100),
  body        text not null default '' check (length(body) <= 5000),
  image_path  text,
  active      boolean not null default true,
  starts_at   timestamptz,
  ends_at     timestamptz,
  created_by  uuid references auth.users (id) on delete set null default auth.uid(),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  check (ends_at is null or starts_at is null or ends_at > starts_at)
);

alter table public.notices enable row level security;

drop policy if exists "notices: 게시 중인 안내 조회" on public.notices;
create policy "notices: 게시 중인 안내 조회" on public.notices
  for select to authenticated using (
    public.is_admin()
    or (active and (starts_at is null or starts_at <= now()) and (ends_at is null or ends_at > now()))
  );

drop policy if exists "notices: 관리자 작성" on public.notices;
create policy "notices: 관리자 작성" on public.notices
  for insert to authenticated with check (public.is_admin());
drop policy if exists "notices: 관리자 수정" on public.notices;
create policy "notices: 관리자 수정" on public.notices
  for update to authenticated using (public.is_admin()) with check (public.is_admin());
drop policy if exists "notices: 관리자 삭제" on public.notices;
create policy "notices: 관리자 삭제" on public.notices
  for delete to authenticated using (public.is_admin());

revoke all on public.notices from anon, authenticated;
grant select, insert, update, delete on public.notices to authenticated;

-- 수정 시각 자동 기록
create or replace function public.touch_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end;
$$;
drop trigger if exists notices_touch on public.notices;
create trigger notices_touch before update on public.notices
  for each row execute function public.touch_updated_at();

-- 이미지 저장소 (비공개, 5MB, 그림 파일만)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('notice-images', 'notice-images', false, 5242880, array['image/png', 'image/jpeg', 'image/gif', 'image/webp'])
on conflict (id) do update
  set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "notice-images: 로그인한 직원 보기" on storage.objects;
create policy "notice-images: 로그인한 직원 보기" on storage.objects
  for select to authenticated using (bucket_id = 'notice-images');
drop policy if exists "notice-images: 관리자 올리기" on storage.objects;
create policy "notice-images: 관리자 올리기" on storage.objects
  for insert to authenticated with check (bucket_id = 'notice-images' and public.is_admin());
drop policy if exists "notice-images: 관리자 바꾸기" on storage.objects;
create policy "notice-images: 관리자 바꾸기" on storage.objects
  for update to authenticated using (bucket_id = 'notice-images' and public.is_admin());
drop policy if exists "notice-images: 관리자 지우기" on storage.objects;
create policy "notice-images: 관리자 지우기" on storage.objects
  for delete to authenticated using (bucket_id = 'notice-images' and public.is_admin());
