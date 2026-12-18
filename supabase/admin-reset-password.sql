-- 관리자 비밀번호 초기화
-- 관리자가 회원의 비밀번호를 임시 비밀번호로 바꾼다.
--  - 그 회원은 다른 기기에서 모두 로그아웃된다.
--  - 다음 로그인 때 비밀번호를 새로 바꾸기 전까지는 포털을 쓸 수 없다 (must_change_password).

alter table public.profiles add column if not exists must_change_password boolean not null default false;
alter table public.profiles add column if not exists password_reset_at timestamptz;
alter table public.profiles add column if not exists password_reset_by uuid references auth.users (id) on delete set null;

create or replace function public.admin_reset_password(target uuid, new_password text)
returns void language plpgsql security definer set search_path = public, extensions as $$
begin
  if not public.is_admin() then raise exception 'admin only'; end if;
  if target = auth.uid() then raise exception 'use account page for your own password'; end if;
  if new_password is null or length(new_password) < 8 then raise exception 'Password should be at least 8 characters'; end if;
  if not exists (select 1 from public.profiles where id = target) then raise exception 'member not found'; end if;
  if exists (select 1 from public.profiles where id = target and login_id = lower(new_password)) then raise exception 'same as login id'; end if;

  update auth.users
     set encrypted_password = crypt(new_password, gen_salt('bf')), updated_at = now()
   where id = target;

  -- 다른 기기 로그인 끊기
  delete from auth.sessions where user_id = target;
  delete from auth.refresh_tokens where user_id = target::text;

  update public.profiles
     set must_change_password = true, password_reset_at = now(), password_reset_by = auth.uid()
   where id = target;
end;
$$;
revoke all on function public.admin_reset_password(uuid, text) from public, anon;
grant execute on function public.admin_reset_password(uuid, text) to authenticated;

-- 회원이 직접 비밀번호를 바꾸면 "변경 필요" 표시를 지운다
create or replace function public.record_password_change()
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  update public.profiles set password_changed_at = now(), must_change_password = false where id = auth.uid();
end;
$$;
