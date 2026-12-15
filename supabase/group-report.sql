-- 그룹 주간 경영정보 추가 (group-report.html)
-- 기존 주간회의 저장소(meeting_docs)를 같이 쓰고, 회의 종류(kind)에 'group' 을 허용한다.
-- 저장·이력·충돌 방지·이미지·이미지 정리는 본사/골프장 주간회의와 똑같이 동작한다.
-- 여러 번 실행해도 안전하다.

alter table public.meeting_docs drop constraint if exists meeting_docs_kind_check;
alter table public.meeting_docs
  add constraint meeting_docs_kind_check check (kind in ('hq', 'golf', 'group'));
