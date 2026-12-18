-- 작성 권한: 모든 자동화 업무를 담당 부서와 관리자만 작성할 수 있게 한다. (보기는 로그인한 직원 모두 가능)
--   hq      본사 스탭 주간회의   (weekly-meeting.html)
--   golf    골프장 주간회의     (golf-meeting.html)
--   group   그룹 주간 경영정보   (group-report.html)
--   sales   골프장 매출리포트   (sales-report.html)
--   monthly 전사경영회의       (monthly-meeting.html) — 규칙은 monthly-meeting.sql 의 monthly_unit_teams() 그대로
-- ※ 각 화면의 담당 부서 설정과 같게 유지할 것
-- ※ 먼저 monthly-meeting.sql 이 적용되어 있어야 한다. meetings.sql·monthly-meeting.sql 을 다시 실행했다면 이 파일도 다시 실행할 것
--    (두 파일이 save_meeting_doc 을 예전 규칙으로 되돌린다)
-- 여러 번 실행해도 안전하고, 저장된 내용은 바뀌지 않는다.

begin;

-- (회의 종류, 칸) → 작성할 수 있는 소속. 목록에 없는 칸은 관리자만 작성할 수 있다.
create or replace function public.meeting_unit_teams(p_kind text, p_unit text)
returns text[] language sql immutable set search_path = public as $$
  select case
    when p_kind = 'monthly' then public.monthly_unit_teams(p_unit)
    else case p_kind || '/' || p_unit
      -- 본사 스탭 주간회의
      when 'hq/strategy' then array['전략팀']
      when 'hq/devplan'  then array['개발기획팀']
      when 'hq/fm'       then array['FM사업부']
      when 'hq/pm'       then array['PM사업부']
      when 'hq/fnb'      then array['식음사업부']
      when 'hq/support'  then array['경영지원팀']
      -- 골프장 주간회의
      when 'golf/cheongpyeong' then array['마이다스밸리 청평 G.C']
      when 'golf/icheon'       then array['마이다스레이크 이천 G&R']
      -- 그룹 주간 경영정보
      when 'group/golf-common' then array['마이다스밸리 청평 G.C', '마이다스레이크 이천 G&R']
      when 'group/valley'      then array['마이다스밸리 청평 G.C']
      when 'group/lake'        then array['마이다스레이크 이천 G&R']
      when 'group/devplan'     then array['개발기획팀']
      when 'group/fm'          then array['FM사업부']
      when 'group/pm'          then array['PM사업부']
      when 'group/fnb'         then array['식음사업부']
      when 'group/mgmt'        then array['경영지원팀']
      when 'group/withgreen'   then array['개발기획팀']
      -- 골프장 매출리포트 (settings = 청평 휴장 기간 안내)
      when 'sales/valley'         then array['마이다스밸리 청평 G.C']
      when 'sales/lake'           then array['마이다스레이크 이천 G&R']
      when 'sales/targets-valley' then array['마이다스밸리 청평 G.C']
      when 'sales/targets-lake'   then array['마이다스레이크 이천 G&R']
      when 'sales/settings'       then array['마이다스밸리 청평 G.C']
      else array[]::text[]
    end
  end;
$$;

create or replace function public.can_edit_meeting(p_kind text, p_unit text)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((
    select p.role = 'admin' or p.team = any (public.meeting_unit_teams(p_kind, p_unit))
      from public.profiles p where p.id = auth.uid()
  ), false);
$$;
revoke all on function public.can_edit_meeting(text, text) from public, anon;
grant execute on function public.can_edit_meeting(text, text) to authenticated;

-- 저장 함수: 기존 동작 그대로 + 모든 회의 종류에서 작성 권한 검사
create or replace function public.save_meeting_doc(
  p_kind text, p_week text, p_unit text, p_doc jsonb, p_version integer
) returns integer language plpgsql security definer set search_path = public as $$
declare v integer;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  if p_doc is null or jsonb_typeof(p_doc) <> 'object' then raise exception 'invalid doc'; end if;
  if octet_length(p_doc::text) > 1000000 then raise exception 'doc too large'; end if;
  if not public.can_edit_meeting(p_kind, p_unit) then raise exception 'no permission'; end if;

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

commit;
