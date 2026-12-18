-- 비밀번호 규칙 강화: 8자 이상, 아이디와 같은 비밀번호 금지
--  - 관리자 초기화(admin_reset_password): 8자 이상 + 아이디와 다르게
--  - 계정 만들기·본인 변경: 아이디와 같은 비밀번호는 서버가 거부
--  - ※ 계정 만들기·본인 변경의 '8자 이상'은 Supabase 화면의 인증(Authentication) 설정에서
--       비밀번호 최소 길이(Minimum password length)를 8로 바꿔야 서버에서도 막힌다.
-- 먼저 admin-reset-password.sql 이 적용되어 있어야 한다. 지금 쓰는 비밀번호는 바뀌지 않는다. 여러 번 실행해도 안전하다.

begin;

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

-- 비밀번호가 새로 저장될 때 아이디와 같은지 확인 (비밀번호는 암호화된 값으로만 비교)
create or replace function public.reject_id_as_password()
returns trigger language plpgsql security definer set search_path = public, extensions as $$
declare lid text := split_part(coalesce(new.email, ''), '@', 1);
begin
  if tg_op = 'UPDATE' then
    if new.encrypted_password is not distinct from old.encrypted_password then return new; end if;
  end if;
  if lid <> '' and new.encrypted_password like '$2a$%'
     and crypt(lid, new.encrypted_password) = new.encrypted_password then
    raise exception 'password same as login id';
  end if;
  return new;
end;
$$;
revoke all on function public.reject_id_as_password() from public, anon, authenticated;
drop trigger if exists reject_id_as_password on auth.users;
create trigger reject_id_as_password before insert or update of encrypted_password on auth.users
  for each row execute function public.reject_id_as_password();

commit;
