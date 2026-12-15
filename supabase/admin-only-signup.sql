-- 회원가입 차단: 관리자가 발급한 일회용 허가표(ticket)가 있어야만 계정이 만들어진다.
-- 흐름: 관리자 → create_signup_ticket(아이디) → 허가표 id(10분 유효, 1회용)
--       → 그 id를 가입 요청 정보(metadata.ticket)에 넣어 가입 → DB가 허가표를 확인하고 사용 처리
-- 허가표 없이 들어오는 가입 요청(회원가입 화면, API 직접 호출 등)은 모두 거부된다.

create table if not exists public.signup_tickets (
  id         uuid primary key default gen_random_uuid(),
  login_id   text not null,
  created_by uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  used_at    timestamptz,
  used_for   uuid
);
alter table public.signup_tickets enable row level security;   -- 정책 없음 = 화면에서 직접 접근 불가
revoke all on public.signup_tickets from anon, authenticated;

-- 1) 관리자만 허가표 발급
create or replace function public.create_signup_ticket(p_login_id text)
returns uuid language plpgsql security definer set search_path = public as $$
declare t uuid;
begin
  if not public.is_admin() then raise exception 'admin only'; end if;
  if p_login_id !~ '^[a-z0-9._-]{3,30}$' then raise exception 'invalid login id'; end if;
  delete from public.signup_tickets where used_at is null and created_at < now() - interval '1 day';
  insert into public.signup_tickets (login_id, created_by) values (p_login_id, auth.uid()) returning id into t;
  return t;
end;
$$;
revoke all on function public.create_signup_ticket(text) from public, anon;
grant execute on function public.create_signup_ticket(text) to authenticated;

-- 2) 계정이 만들어지기 직전에 허가표 확인 (없거나 틀리면 가입 거부)
create or replace function public.enforce_signup_ticket()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  t   uuid;
  lid text := new.raw_user_meta_data ->> 'login_id';
begin
  begin
    t := (new.raw_user_meta_data ->> 'ticket')::uuid;
  exception when others then
    t := null;
  end;

  update public.signup_tickets
     set used_at = now(), used_for = new.id
   where id = t and used_at is null and created_at > now() - interval '10 minutes'
     and login_id = lid and new.email = lid || '@ax-portal.local';
  if not found then
    raise exception 'signup disabled: ask an administrator';
  end if;

  new.raw_user_meta_data := new.raw_user_meta_data - 'ticket';   -- 허가표 번호는 남기지 않음
  return new;
end;
$$;
revoke all on function public.enforce_signup_ticket() from public, anon, authenticated;

drop trigger if exists enforce_signup_ticket on auth.users;
create trigger enforce_signup_ticket before insert on auth.users
  for each row execute function public.enforce_signup_ticket();

-- 3) 회원 정보 만들 때 "누가 만들었는지"를 허가표에서 가져와 기록
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, login_id, name, team, created_by)
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'login_id', split_part(new.email, '@', 1)),
    coalesce(new.raw_user_meta_data ->> 'name', ''),
    coalesce(new.raw_user_meta_data ->> 'team', ''),
    (select created_by from public.signup_tickets where used_for = new.id limit 1)
  );
  return new;
end;
$$;

-- 4) Supabase가 가입 직후 사용자 정보를 한 번 더 저장하므로, 그때도 허가표 번호를 지운다.
create or replace function public.strip_signup_ticket()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.raw_user_meta_data ? 'ticket' then
    new.raw_user_meta_data := new.raw_user_meta_data - 'ticket';
  end if;
  return new;
end;
$$;
revoke all on function public.strip_signup_ticket() from public, anon, authenticated;
drop trigger if exists strip_signup_ticket on auth.users;
create trigger strip_signup_ticket before update on auth.users
  for each row execute function public.strip_signup_ticket();
