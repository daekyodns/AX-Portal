-- 관리자 지정·해제
-- 관리자가 다른 회원을 관리자로 지정하거나 해제한다.
--  - 자기 자신의 권한은 바꿀 수 없다 (실수로 관리자가 아무도 없어지는 것 방지)
--  - 마지막 남은 관리자는 해제할 수 없다

alter table public.profiles add column if not exists role_changed_at timestamptz;
alter table public.profiles add column if not exists role_changed_by uuid references auth.users (id) on delete set null;

create or replace function public.admin_set_role(target uuid, new_role text)
returns void language plpgsql security definer set search_path = public as $$
declare cur text;
begin
  if not public.is_admin() then raise exception 'admin only'; end if;
  if target = auth.uid() then raise exception 'cannot change own role'; end if;
  if new_role not in ('member', 'admin') then raise exception 'invalid role'; end if;

  select role into cur from public.profiles where id = target for update;
  if cur is null then raise exception 'member not found'; end if;
  if cur = new_role then return; end if;

  if new_role = 'member' and (select count(*) from public.profiles where role = 'admin') <= 1 then
    raise exception 'last admin';
  end if;

  update public.profiles
     set role = new_role, role_changed_at = now(), role_changed_by = auth.uid()
   where id = target;
end;
$$;
revoke all on function public.admin_set_role(uuid, text) from public, anon;
grant execute on function public.admin_set_role(uuid, text) to authenticated;
