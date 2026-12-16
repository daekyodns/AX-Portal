-- AX Portal 주간회의 저장소 (본사 주간회의 + 골프장 주간회의 + 그룹 주간 경영정보 + 골프장 매출리포트)
-- 한 줄 = (회의 종류, 주차, 팀/골프장) 보고서 한 장. 내용과 수정 이력은 doc(JSON)에 함께 저장된다.
-- 로그인한 직원은 모두 읽고 쓸 수 있다. 저장은 save_meeting_doc()로만 하며,
-- 내가 불러온 뒤에 다른 사람이 먼저 저장했다면 'conflict' 오류를 돌려줘서 덮어쓰기를 막는다.

create table if not exists public.meeting_docs (
  kind       text not null check (kind in ('hq', 'golf', 'group', 'sales')),
  week_key   text not null check (week_key ~ '^\d{4}-\d{2}-\d{2}$'),
  unit_id    text not null check (length(unit_id) between 1 and 40),
  doc        jsonb not null,
  version    integer not null default 1,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_by uuid references auth.users (id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (kind, week_key, unit_id)
);
create index if not exists meeting_docs_unit_week on public.meeting_docs (kind, unit_id, week_key desc);

alter table public.meeting_docs enable row level security;

drop policy if exists "meeting_docs: 로그인한 직원 조회" on public.meeting_docs;
create policy "meeting_docs: 로그인한 직원 조회" on public.meeting_docs
  for select to authenticated using (true);

revoke all on public.meeting_docs from anon, authenticated;
grant select on public.meeting_docs to authenticated;

-- 저장: p_version = 화면이 불러온 버전 (새 보고서면 0). 저장 후 새 버전 번호를 돌려준다.
create or replace function public.save_meeting_doc(
  p_kind text, p_week text, p_unit text, p_doc jsonb, p_version integer
) returns integer language plpgsql security definer set search_path = public as $$
declare v integer;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  if p_doc is null or jsonb_typeof(p_doc) <> 'object' then raise exception 'invalid doc'; end if;
  if octet_length(p_doc::text) > 1000000 then raise exception 'doc too large'; end if;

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
