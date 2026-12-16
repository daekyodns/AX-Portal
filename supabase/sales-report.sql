-- 골프장 매출리포트 추가 (sales-report.html)
-- 기존 주간회의 저장소(meeting_docs)를 같이 쓰고, 회의 종류(kind)에 'sales' 를 허용한다.
--  - (주차 마지막 날짜, valley|lake)      : 골프장별 주간 매출리포트
--  - ('YYYY-00-00', targets-valley|lake)  : 그 해 월별 목표 (통합본 '연간 누적 목표' 계산용)
--  - ('0000-00-00', settings)             : 청평 휴장 기간 안내 등
-- 실제 매출 숫자는 공개 저장소에 올리지 않는다 (화면의 '엑셀 파일 불러오기'로 넣는다).
-- 여러 번 실행해도 안전하다.

alter table public.meeting_docs drop constraint if exists meeting_docs_kind_check;
alter table public.meeting_docs
  add constraint meeting_docs_kind_check check (kind in ('hq', 'golf', 'group', 'sales'));
