-- 소속 변경은 관리자만
-- 소속에 따라 작성할 수 있는 칸이 정해지므로(meeting-permissions.sql), 회원이 자기 소속을 바꾸지 못하게 한다.
--  - 회원 본인: 이름만 고칠 수 있다 (화면을 고치거나 서버에 직접 요청해도 소속은 거부됨)
--  - 관리자: admin_set_team() 으로 모든 회원의 소속을 바꿀 수 있다
-- ※ 소속 목록은 assets/auth.js 의 TEAMS 와 같게 유지할 것
-- 여러 번 실행해도 안전하고, 지금 등록된 소속은 바뀌지 않는다.

begin;

revoke update on public.profiles from public, anon, authenticated;
grant update (name) on public.profiles to authenticated;

alter table public.profiles add column if not exists team_changed_at timestamptz;
alter table public.profiles add column if not exists team_changed_by uuid references auth.users (id) on delete set null;

create or replace function public.admin_set_team(target uuid, new_team text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'admin only'; end if;
  if new_team is null or new_team <> all (array[
    '대표이사', '전략팀', '개발기획팀', 'FM사업부', 'PM사업부', '식음사업부', '경영지원팀', '경영지원실',
    '마이다스밸리 청평 G.C', '마이다스레이크 이천 G&R'
  ]) then raise exception 'invalid team'; end if;

  update public.profiles
     set team = new_team, team_changed_at = now(), team_changed_by = auth.uid()
   where id = target;
  if not found then raise exception 'member not found'; end if;
end;
$$;
revoke all on function public.admin_set_team(uuid, text) from public, anon;
grant execute on function public.admin_set_team(uuid, text) to authenticated;

commit;
