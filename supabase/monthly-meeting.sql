-- 전사경영회의 추가 (monthly-meeting.html)
-- 1) 기존 회의 저장소(meeting_docs)를 같이 쓰고, 회의 종류(kind)에 'monthly' 를 허용한다.
--    한 줄 = (회의 월 'YYYY-MM-01', 섹션) — agenda·review·perf·valley·lake·mkt·fm·pm·dev·fnb·ceo·notice
-- 2) 섹션마다 작성할 수 있는 소속을 서버에서도 검사한다 (화면을 고쳐도 다른 부서는 저장 불가). 관리자는 모두 가능.
--    ※ 화면(monthly-meeting.html)의 SECTIONS.teams 와 같게 유지할 것
-- 3) 첨부 파일(PPT 원본 등) 저장소 'meeting-files' — 비공개, 로그인한 직원만 보고 받을 수 있음, 한 파일 50MB 이하
-- 여러 번 실행해도 안전하다.

alter table public.meeting_docs drop constraint if exists meeting_docs_kind_check;
alter table public.meeting_docs
  add constraint meeting_docs_kind_check check (kind in ('hq', 'golf', 'group', 'sales', 'monthly'));

-- 섹션 → 작성할 수 있는 소속
create or replace function public.monthly_unit_teams(p_unit text)
returns text[] language sql immutable as $$
  select case p_unit
    when 'agenda' then array['전략팀']
    when 'review' then array['전략팀']
    when 'perf'   then array['전략팀']
    when 'mkt'    then array['전략팀']
    when 'ceo'    then array['전략팀']
    when 'notice' then array['전략팀']
    when 'valley' then array['마이다스밸리 청평 G.C']
    when 'lake'   then array['마이다스레이크 이천 G&R']
    when 'fm'     then array['FM사업부']
    when 'pm'     then array['PM사업부']
    when 'dev'    then array['개발기획팀']
    when 'fnb'    then array['식음사업부']
    else array[]::text[]
  end;
$$;

create or replace function public.can_edit_monthly(p_unit text)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((
    select p.role = 'admin' or p.team = any (public.monthly_unit_teams(p_unit))
      from public.profiles p where p.id = auth.uid()
  ), false);
$$;
revoke all on function public.can_edit_monthly(text) from public, anon;
grant execute on function public.can_edit_monthly(text) to authenticated;

-- 저장 함수: 기존 동작 그대로 + 전사경영회의는 담당 소속만 저장
create or replace function public.save_meeting_doc(
  p_kind text, p_week text, p_unit text, p_doc jsonb, p_version integer
) returns integer language plpgsql security definer set search_path = public as $$
declare v integer;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  if p_doc is null or jsonb_typeof(p_doc) <> 'object' then raise exception 'invalid doc'; end if;
  if octet_length(p_doc::text) > 1000000 then raise exception 'doc too large'; end if;
  if p_kind = 'monthly' and not public.can_edit_monthly(p_unit) then raise exception 'no permission'; end if;

  if coalesce(p_version, 0) = 0 then
    insert into public.meeting_docs (kind, week_key, unit_id, doc, version, created_by, updated_by)
    values (p_kind, p_week, p_unit, p_doc, 1, auth.uid(), auth.uid())
    on conflict (kind, week_key, unit_id) do nothing
    returning version into v;
  else
    update public.meeting_docs
       set doc = p_doc, version = version + 1, updated_by = auth.uid(), updated_at = now()
     where kind = p_kind and week_key = p_week and unit_id = p_unit and version = p_version
    returning version into v;
  end if;

  if v is null then raise exception 'conflict' using errcode = 'P0001'; end if;
  return v;
end;
$$;
revoke all on function public.save_meeting_doc(text, text, text, jsonb, integer) from public, anon;
grant execute on function public.save_meeting_doc(text, text, text, jsonb, integer) to authenticated;

-- 첨부 파일 저장소
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('meeting-files', 'meeting-files', false, 52428800, null)
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit;

drop policy if exists "meeting-files: 로그인한 직원 조회" on storage.objects;
create policy "meeting-files: 로그인한 직원 조회" on storage.objects
  for select to authenticated using (bucket_id = 'meeting-files');

drop policy if exists "meeting-files: 로그인한 직원 올리기" on storage.objects;
create policy "meeting-files: 로그인한 직원 올리기" on storage.objects
  for insert to authenticated with check (bucket_id = 'meeting-files' and owner = auth.uid());

drop policy if exists "meeting-files: 본인·관리자 삭제" on storage.objects;
create policy "meeting-files: 본인·관리자 삭제" on storage.objects
  for delete to authenticated using (bucket_id = 'meeting-files' and (owner = auth.uid() or public.is_admin()));
