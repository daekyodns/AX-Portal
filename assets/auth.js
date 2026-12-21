/*
 * AX Portal 로그인 공통 코드 (Supabase)
 * - 모든 페이지에서 supabase-js <script> 다음에 불러옵니다.
 * - 아래 키는 "공개용(publishable)" 키라서 웹페이지에 넣어도 됩니다.
 *   누가 무엇을 볼 수 있는지는 Supabase 쪽 접근 권한(RLS)이 막아 줍니다. (supabase/schema.sql 참고)
 */
(function () {
  const SUPABASE_URL = 'https://ngzestdcbmihryygwcao.supabase.co';
  const SUPABASE_KEY = 'sb_publishable_XFnfkMhNa_YQL2JtmKWFgA_B91IKqgT';

  // 아이디 로그인을 위해 내부적으로 쓰는 이메일 도메인 (실제 메일은 보내지 않음)
  const ID_DOMAIN = 'ax-portal.local';

  const TEAMS = [
    '대표이사', '전략팀', '개발기획팀', 'FM사업부', 'PM사업부', '식음사업부', '경영지원팀', '경영지원실',
    '마이다스밸리 청평 G.C', '마이다스레이크 이천 G&R',
  ];

  const client = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, {
    auth: { persistSession: true, autoRefreshToken: true, storageKey: 'ax-portal-auth' },
  });

  const ID_RULE = /^[a-z0-9._-]{3,30}$/;
  const normalizeId = (id) => String(id || '').trim().toLowerCase();
  const idToEmail = (id) => `${normalizeId(id)}@${ID_DOMAIN}`;

  // Supabase 오류 메시지를 알기 쉬운 한국어로
  function explain(error) {
    const m = String((error && (error.message || error.msg)) || error || '');
    if (/Invalid login credentials/i.test(m)) return '아이디 또는 비밀번호가 맞지 않습니다.';
    if (/already registered|already exists|duplicate key/i.test(m)) return '이미 사용 중인 아이디입니다.';
    if (/Password should be at least/i.test(m)) return '비밀번호는 8자 이상이어야 합니다.';
    if (/same as login id/i.test(m)) return '아이디와 같은 비밀번호는 쓸 수 없습니다.';
    if (/should be different/i.test(m)) return '지금 쓰는 비밀번호와 다른 비밀번호를 입력해 주세요.';
    if (/Database error saving new user|signup disabled/i.test(m)) return '회원가입은 막혀 있습니다. 관리자에게 계정을 요청해 주세요.';
    if (/Signups not allowed/i.test(m)) return '회원가입은 막혀 있습니다. 관리자에게 계정을 요청해 주세요.';
    if (/no permission/i.test(m)) return '담당 부서와 관리자만 작성할 수 있습니다.';
    if (/admin only/i.test(m)) return '관리자만 할 수 있습니다.';
    if (/use account page/i.test(m)) return '본인 비밀번호는 [내 정보]에서 바꿔 주세요.';
    if (/invalid team/i.test(m)) return '목록에 있는 소속만 고를 수 있습니다.';
    if (/member not found/i.test(m)) return '회원을 찾을 수 없습니다.';
    if (/cannot change own role/i.test(m)) return '본인 권한은 바꿀 수 없습니다.';
    if (/last admin/i.test(m)) return '마지막 관리자는 해제할 수 없습니다.';
    if (/rate limit|too many/i.test(m)) return '요청이 너무 잦습니다. 잠시 후 다시 시도해 주세요.';
    if (/Failed to fetch|NetworkError/i.test(m)) return '서버에 연결하지 못했습니다. 인터넷 연결을 확인해 주세요.';
    return m || '알 수 없는 오류가 발생했습니다.';
  }

  // 기록용 RPC 호출. Supabase의 rpc()는 진짜 Promise가 아니라서 .catch()를 바로 붙일 수 없습니다.
  // { data, error }로 결과를 받고, 네트워크 오류 같은 예외는 try/catch로 잡습니다.
  // 기록이 실패해도 로그인·비밀번호 변경 자체는 계속 진행되도록 경고만 남깁니다.
  async function callRpc(name, args) {
    try {
      const { data, error } = await client.rpc(name, args);
      if (error) console.warn(`[AXAuth] ${name} 실패:`, error.message);
      return { data, error };
    } catch (err) {
      console.warn(`[AXAuth] ${name} 실패:`, err);
      return { data: null, error: err };
    }
  }

  async function getSession() {
    const { data } = await client.auth.getSession();
    return data.session;
  }

  async function getProfile() {
    const session = await getSession();
    if (!session) return null;
    const { data, error } = await client.from('profiles').select('*').eq('id', session.user.id).single();
    if (error) return null;
    return data;
  }

  async function signIn(id, password) {
    const { error } = await client.auth.signInWithPassword({ email: idToEmail(id), password });
    if (error) throw new Error(explain(error));
    await callRpc('record_login', { ua: navigator.userAgent });
    return getProfile();
  }

  // 비밀번호 규칙 (문제가 없으면 null). 서버 규칙은 supabase/password-policy.sql
  function passwordProblem(password, id) {
    const pw = String(password || '');
    if (pw.length < 8) return '비밀번호는 8자 이상이어야 합니다.';
    if (normalizeId(pw) === normalizeId(id)) return '아이디와 같은 비밀번호는 쓸 수 없습니다.';
    return null;
  }

  function validateNew({ id, name, team, password, password2 }) {
    if (!ID_RULE.test(normalizeId(id))) return '아이디는 영문 소문자·숫자·( . _ - ) 3~30자로 입력해 주세요.';
    if (!String(name || '').trim()) return '이름을 입력해 주세요.';
    if (!team) return '소속을 골라 주세요.';
    const weak = passwordProblem(password, id);
    if (weak) return weak;
    if (password2 !== undefined && password !== password2) return '비밀번호 확인이 일치하지 않습니다.';
    return null;
  }

  // 관리자만 계정을 만들 수 있습니다 (회원가입 화면 없음).
  // 1) 서버에서 관리자인지 확인하고 10분짜리 일회용 허가표를 받습니다.
  // 2) 관리자 로그인 상태는 그대로 두고, 별도 연결로 그 허가표를 붙여 계정을 만듭니다.
  //    허가표가 없는 가입 요청은 데이터베이스가 거부합니다 (supabase/admin-only-signup.sql).
  async function adminCreateUser({ id, name, team, password }) {
    const { data: ticket, error: ticketErr } = await callRpc('create_signup_ticket', { p_login_id: normalizeId(id) });
    if (ticketErr || !ticket) throw new Error(explain(ticketErr || '허가표를 받지 못했습니다.'));
    const temp = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storageKey: 'ax-portal-admin-temp' },
    });
    const { data, error } = await temp.auth.signUp({
      email: idToEmail(id), password,
      options: { data: { login_id: normalizeId(id), name: name.trim(), team, ticket } },
    });
    if (error) throw new Error(explain(error));
    if (!data.user || (data.user.identities && data.user.identities.length === 0)) throw new Error('이미 사용 중인 아이디입니다.');
    try { await temp.auth.signOut(); } catch (_) { /* 임시 연결 정리 실패는 무시 */ }
    return data.user;
  }

  // 비밀번호 변경: 현재 비밀번호를 먼저 확인합니다.
  async function changePassword(current, next) {
    const session = await getSession();
    if (!session) throw new Error('로그인이 필요합니다.');
    const weak = passwordProblem(next, session.user.email.split('@')[0]);
    if (weak) throw new Error(weak);
    const { error: checkErr } = await client.auth.signInWithPassword({ email: session.user.email, password: current });
    if (checkErr) throw new Error('현재 비밀번호가 맞지 않습니다.');
    const { error } = await client.auth.updateUser({ password: next });
    if (error) throw new Error(explain(error));
    await callRpc('record_password_change');
  }

  // 관리자: 회원 비밀번호를 임시 비밀번호로 초기화 (그 회원은 다른 기기에서 로그아웃되고, 다음 로그인 때 새 비밀번호로 바꿔야 함)
  async function adminResetPassword(targetId, tempPassword) {
    if (String(tempPassword || '').length < 8) throw new Error('임시 비밀번호는 8자 이상이어야 합니다.');
    const { error } = await callRpc('admin_reset_password', { target: targetId, new_password: tempPassword });
    if (error) throw new Error(explain(error));
  }

  // 관리자: 다른 회원을 관리자로 지정('admin')하거나 해제('member')
  async function adminSetRole(targetId, role) {
    const { error } = await callRpc('admin_set_role', { target: targetId, new_role: role });
    if (error) throw new Error(explain(error));
  }

  // 관리자: 회원의 소속 변경 (회원 본인은 바꿀 수 없음. supabase/member-team.sql)
  async function adminSetTeam(targetId, team) {
    const { error } = await callRpc('admin_set_team', { target: targetId, new_team: team });
    if (error) throw new Error(explain(error));
  }

  // 읽기 쉬운 임시 비밀번호 (헷갈리는 글자 0·O·1·l·I 제외)
  function makeTempPassword() {
    const chars = 'abcdefghjkmnpqrstuvwxyz23456789';
    const buf = new Uint32Array(8);
    crypto.getRandomValues(buf);
    return Array.from(buf, (n) => chars[n % chars.length]).join('');
  }

  async function signOut() {
    await client.auth.signOut();
  }

  // 로그인하지 않았으면 로그인 페이지로 보냅니다. 돌아올 주소를 함께 넘깁니다.
  async function requireLogin() {
    const profile = await getProfile();
    const page = location.pathname.split('/').pop() || 'index.html';
    if (!profile) {
      location.replace(`./login.html?next=${encodeURIComponent(page)}`);
      return null;
    }
    // 관리자가 비밀번호를 초기화했으면 새 비밀번호로 바꾸기 전까지 [내 정보]로 보냅니다.
    if (profile.must_change_password && page !== 'account.html') {
      location.replace(`./account.html?next=${encodeURIComponent(page)}`);
      return null;
    }
    return profile;
  }

  // ./ 로 시작하는 이 사이트 안의 주소만 허용 (다른 사이트로 튕기는 것 방지)
  function safeNext(fallback) {
    const n = new URLSearchParams(location.search).get('next') || '';
    return /^[\w.-]+\.html$/.test(n) ? `./${n}` : (fallback || './index.html');
  }

  const fmt = (iso, withTime = true) => {
    if (!iso) return '-';
    const d = new Date(iso);
    const p = (n) => String(n).padStart(2, '0');
    const day = `${d.getFullYear()}.${p(d.getMonth() + 1)}.${p(d.getDate())}`;
    return withTime ? `${day} ${p(d.getHours())}:${p(d.getMinutes())}` : day;
  };

  window.AXAuth = {
    client, TEAMS, ID_DOMAIN, normalizeId, idToEmail, explain, getSession, getProfile,
    signIn, passwordProblem, validateNew, adminCreateUser, changePassword, adminResetPassword, adminSetRole, adminSetTeam, makeTempPassword, signOut, requireLogin, safeNext, fmt, callRpc,
  };
})();
