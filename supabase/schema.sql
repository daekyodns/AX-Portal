-- AX Portal 회원 관리 스키마 (Supabase / Postgres)
-- 회원 정보(profiles)와 로그인 기록(login_logs)을 저장한다.
-- 회원은 자기 정보만, 관리자(role = 'admin')는 모든 회원 정보를 볼 수 있다.

-- 1) 회원 정보 ------------------------------------------------------------
create table if not exists public.profiles (
  id                  uuid primary key references auth.users (id) on delete cascade,
  login_id            text not null unique,
  name                text not null default '',
  team                text not null default '',
  role                text not null default 'member' check (role in ('member', 'admin')),
  created_by          uuid references auth.users (id) on delete set null,
  created_at          timestamptz not null default now(),
  last_login_at       timestamptz,
  password_changed_at timestamptz
);

-- 2) 로그인 기록 ----------------------------------------------------------
create table if not exists public.login_logs (
  id         bigint generated always as identity primary key,
  user_id    uuid not null references auth.users (id) on delete cascade,
  at         timestamptz not null default now(),
  user_agent text
);
create index if not exists login_logs_user_at on public.login_logs (user_id, at desc);

-- 3) 관리자 여부 ----------------------------------------------------------
create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role = 'admin');
$$;

-- 4) 가입 시 회원 정보 자동 생성 (역할은 항상 member로 시작) ---------------
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, login_id, name, team)
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'login_id', split_part(new.email, '@', 1)),
    coalesce(new.raw_user_meta_data ->> 'name', ''),
    coalesce(new.raw_user_meta_data ->> 'team', '')
  );
  return new;
end;
$$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- 5) 화면에서 호출하는 기능 ------------------------------------------------
-- 로그인 기록 남기기
create or replace function public.record_login(ua text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  insert into public.login_logs (user_id, user_agent) values (auth.uid(), left(ua, 300));
  update public.profiles set last_login_at = now() where id = auth.uid();
end;
$$;

-- 비밀번호 변경 시각 남기기
create or replace function public.record_password_change()
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  update public.profiles set password_changed_at = now() where id = auth.uid();
end;
$$;

-- 관리자가 만든 계정 표시 (관리자만 호출 가능)
create or replace function public.admin_mark_created(target uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'admin only'; end if;
  update public.profiles set created_by = auth.uid() where id = target;
end;
$$;

revoke all on function public.record_login(text), public.record_password_change(),
  public.admin_mark_created(uuid), public.handle_new_user() from public, anon;
grant execute on function public.record_login(text), public.record_password_change(),
  public.admin_mark_created(uuid), public.is_admin() to authenticated;

-- 6) 접근 권한 (RLS) -------------------------------------------------------
alter table public.profiles   enable row level security;
alter table public.login_logs enable row level security;

drop policy if exists "profiles: 본인 또는 관리자 조회" on public.profiles;
create policy "profiles: 본인 또는 관리자 조회" on public.profiles
  for select to authenticated using (id = auth.uid() or public.is_admin());

drop policy if exists "profiles: 본인 수정" on public.profiles;
create policy "profiles: 본인 수정" on public.profiles
  for update to authenticated using (id = auth.uid()) with check (id = auth.uid());

drop policy if exists "login_logs: 본인 또는 관리자 조회" on public.login_logs;
create policy "login_logs: 본인 또는 관리자 조회" on public.login_logs
  for select to authenticated using (user_id = auth.uid() or public.is_admin());

-- 회원은 이름만 고칠 수 있다 (소속·역할·아이디는 못 고침. 소속은 관리자만 — member-team.sql)
revoke all on public.profiles, public.login_logs from anon, authenticated;
grant select on public.profiles, public.login_logs to authenticated;
grant update (name) on public.profiles to authenticated;
