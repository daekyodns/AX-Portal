-- 주간회의 이미지 저장소
-- 주간회의(본사·골프장) 표의 각 칸에 붙이는 이미지. 로그인한 직원만 보고 올릴 수 있다 (비공개).
--  - 올리기: 로그인한 직원 누구나 (주간회의는 누구나 작성하므로)
--  - 지우기: 올린 본인 또는 관리자 (작성 중 취소한 이미지 정리용)
--  - 형식: PNG / JPG / GIF / WEBP, 한 장 10MB 이하

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('meeting-images', 'meeting-images', false, 10485760, array['image/png', 'image/jpeg', 'image/gif', 'image/webp'])
on conflict (id) do update
  set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "meeting-images: 로그인한 직원 조회" on storage.objects;
create policy "meeting-images: 로그인한 직원 조회" on storage.objects
  for select to authenticated using (bucket_id = 'meeting-images');

drop policy if exists "meeting-images: 로그인한 직원 올리기" on storage.objects;
create policy "meeting-images: 로그인한 직원 올리기" on storage.objects
  for insert to authenticated with check (bucket_id = 'meeting-images' and owner = auth.uid());

drop policy if exists "meeting-images: 본인·관리자 삭제" on storage.objects;
create policy "meeting-images: 본인·관리자 삭제" on storage.objects
  for delete to authenticated using (bucket_id = 'meeting-images' and (owner = auth.uid() or public.is_admin()));
