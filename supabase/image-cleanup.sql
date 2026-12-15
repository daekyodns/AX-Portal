-- 이미지 정리 (관리자 전용)
-- 어디에서도 쓰이지 않는 이미지를 찾아 준다. 실제 삭제는 화면에서 Storage API로 한다.
--  - 주간회의 이미지(meeting-images): 어떤 주간회의 보고서에도 들어 있지 않은 것
--  - 안내 팝업 이미지(notice-images): 어떤 안내에도 연결되지 않은 것
--  - 방금 올려서 아직 저장 전일 수 있는 이미지는 건드리지 않도록, 올린 지 p_min_hours 시간이 지난 것만 대상

create or replace function public.admin_image_usage(p_min_hours integer default 24)
returns table (bucket text, path text, bytes bigint, created_at timestamptz, used boolean, cleanable boolean)
language plpgsql security definer set search_path = public, storage as $$
begin
  if not public.is_admin() then raise exception 'admin only'; end if;
  return query
  with refs as (
    select distinct jsonb_path_query(d.doc, 'strict $.**.images[*].path') #>> '{}' as p
      from public.meeting_docs d
  )
  select o.bucket_id::text, o.name::text,
         coalesce((o.metadata ->> 'size')::bigint, 0),
         o.created_at,
         u.used,
         (not u.used and o.created_at < now() - make_interval(hours => greatest(p_min_hours, 1)))
    from storage.objects o
    cross join lateral (
      select case
        when o.bucket_id = 'meeting-images' then exists (select 1 from refs r where r.p = o.name)
        else exists (select 1 from public.notices n where n.image_path = o.name)
      end as used
    ) u
   where o.bucket_id in ('meeting-images', 'notice-images')
   order by o.created_at;
end;
$$;
revoke all on function public.admin_image_usage(integer) from public, anon;
grant execute on function public.admin_image_usage(integer) to authenticated;
