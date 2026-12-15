/*
 * 안내 팝업 — 포털 첫 화면에서 게시 중인 안내를 보여 주고, 관리자 화면의 미리보기에도 씁니다.
 * assets/auth.js 다음에 불러옵니다. 화면 스타일은 이 파일 안에 들어 있어 어느 페이지에서나 같게 보입니다.
 *
 *   AXNotice.showForCurrentUser()        게시 중인 안내 중 '오늘 하루 보지 않기' 안 한 것만 팝업
 *   AXNotice.show([{ title, body, imageUrl }], { preview: true })   미리보기
 */
(function () {
  const BUCKET = 'notice-images';
  const HIDE_KEY = 'ax-notice-hide:';

  const CSS = `
  .axn-backdrop { position: fixed; inset: 0; z-index: 1000; display: flex; align-items: center; justify-content: center;
    padding: 16px; background: rgba(10, 26, 48, .55); animation: axn-fade .15s ease-out;
    font-family: Pretendard, system-ui, -apple-system, 'Malgun Gothic', sans-serif; }
  .axn-box { width: 100%; max-width: 520px; max-height: calc(100vh - 32px); display: flex; flex-direction: column;
    background: #fff; border-radius: 16px; overflow: hidden; box-shadow: 0 24px 60px -12px rgba(15, 36, 64, .45);
    animation: axn-pop .2s ease-out; }
  .axn-head { display: flex; align-items: center; gap: 10px; padding: 16px 20px; border-bottom: 1px solid #E2E8F0; }
  .axn-tag { flex-shrink: 0; padding: 3px 9px; border-radius: 999px; background: #1E3A5F; color: #fff; font-size: 12px; font-weight: 700; }
  .axn-title { flex: 1; margin: 0; font-size: 17px; font-weight: 700; color: #0F2440; line-height: 1.35; word-break: keep-all; }
  .axn-x { flex-shrink: 0; width: 32px; height: 32px; border: 0; border-radius: 8px; background: transparent; color: #64748B;
    font-size: 22px; line-height: 1; cursor: pointer; }
  .axn-x:hover { background: #F1F5F9; color: #1E293B; }
  .axn-scroll { overflow-y: auto; }
  .axn-img { display: block; width: 100%; max-height: 60vh; object-fit: contain; background: #F8FAFC; }
  .axn-body { margin: 0; padding: 18px 20px; font-size: 15px; line-height: 1.7; color: #334155; white-space: pre-wrap; word-break: break-word; }
  .axn-body a { color: #1E3A5F; font-weight: 600; }
  .axn-foot { display: flex; align-items: center; gap: 8px; padding: 12px 16px; border-top: 1px solid #E2E8F0; background: #F8FAFC; }
  .axn-foot .axn-sp { flex: 1; }
  .axn-btn { height: 38px; padding: 0 14px; border-radius: 9px; border: 1px solid #E2E8F0; background: #fff; color: #334155;
    font: inherit; font-size: 14px; font-weight: 600; cursor: pointer; }
  .axn-btn:hover { background: #F1F5F9; }
  .axn-btn.primary { border-color: #1E3A5F; background: #1E3A5F; color: #fff; }
  .axn-btn.primary:hover { background: #16304F; }
  .axn-link { border: 0; background: none; padding: 0; color: #64748B; font: inherit; font-size: 13px; cursor: pointer; text-decoration: underline; }
  .axn-page { font-size: 13px; color: #64748B; min-width: 36px; text-align: center; }
  .axn-preview { padding: 8px 16px; background: #FFFBEB; color: #92400E; font-size: 12px; font-weight: 600; text-align: center; }
  @keyframes axn-fade { from { opacity: 0 } to { opacity: 1 } }
  @keyframes axn-pop { from { opacity: 0; transform: translateY(8px) scale(.98) } to { opacity: 1; transform: none } }
  @media (max-width: 480px) { .axn-foot { flex-wrap: wrap; } }
  `;

  function injectCss() {
    if (document.getElementById('axn-style')) return;
    const st = document.createElement('style');
    st.id = 'axn-style';
    st.textContent = CSS;
    document.head.append(st);
  }

  const el = (tag, cls, text) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  };

  // 본문은 글자 그대로 보여 주고, http(s) 주소만 눌러서 열 수 있게 링크로 바꿉니다.
  function renderBody(text) {
    const p = el('p', 'axn-body');
    String(text || '').split(/(https?:\/\/[^\s<>"']+)/g).forEach((part, i) => {
      if (i % 2 === 1) {
        const a = el('a', null, part);
        a.href = part; a.target = '_blank'; a.rel = 'noopener noreferrer';
        p.append(a);
      } else {
        p.append(document.createTextNode(part));
      }
    });
    return p;
  }

  const today = () => {
    const d = new Date();
    return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
  };
  const hideKey = (n) => `${HIDE_KEY}${n.id}:${n.updated_at || ''}`;
  const isHiddenToday = (n) => { try { return localStorage.getItem(hideKey(n)) === today(); } catch (_) { return false; } };
  const hideToday = (n) => { try { localStorage.setItem(hideKey(n), today()); } catch (_) { /* 저장 못 해도 팝업은 닫힘 */ } };

  /** notices: [{ id, title, body, imageUrl, updated_at }] */
  function show(notices, opts = {}) {
    if (!notices || !notices.length) return;
    injectCss();
    document.querySelectorAll('.axn-backdrop').forEach((x) => x.remove());

    let idx = 0;
    const list = notices.slice();
    const back = el('div', 'axn-backdrop');
    const box = el('div', 'axn-box');
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-modal', 'true');
    back.append(box);

    const close = () => { back.remove(); document.removeEventListener('keydown', onKey); };
    const onKey = (e) => { if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', onKey);
    back.addEventListener('click', (e) => { if (e.target === back) close(); });

    // 지금 보이는 안내를 목록에서 빼고, 남은 게 있으면 다음 것을 보여 줍니다.
    const dismissCurrent = () => {
      list.splice(idx, 1);
      if (!list.length) return close();
      idx = Math.min(idx, list.length - 1);
      render();
    };

    function render() {
      const n = list[idx];
      box.innerHTML = '';
      if (opts.preview) box.append(el('div', 'axn-preview', '미리보기 — 직원에게는 이렇게 보입니다'));

      const head = el('div', 'axn-head');
      const title = el('h2', 'axn-title', n.title || '(제목 없음)');
      title.id = 'axn-title';
      box.setAttribute('aria-labelledby', 'axn-title');
      const x = el('button', 'axn-x', '×');
      x.type = 'button'; x.setAttribute('aria-label', '닫기');
      x.addEventListener('click', close);
      head.append(el('span', 'axn-tag', '안내'), title, x);

      const scroll = el('div', 'axn-scroll');
      if (n.imageUrl) {
        const img = el('img', 'axn-img');
        img.alt = n.title || '안내 이미지';
        img.addEventListener('error', () => img.remove());   // 이미지를 못 불러오면 깨진 그림 대신 숨김
        img.src = n.imageUrl;
        scroll.append(img);
      }
      if (n.body && n.body.trim()) scroll.append(renderBody(n.body));

      const foot = el('div', 'axn-foot');
      if (!opts.preview && n.id) {
        const hide = el('button', 'axn-link', '오늘 하루 보지 않기');
        hide.type = 'button';
        hide.addEventListener('click', () => { hideToday(n); dismissCurrent(); });
        foot.append(hide);
      }
      foot.append(el('span', 'axn-sp'));
      if (list.length > 1) {
        const prev = el('button', 'axn-btn', '‹'); prev.type = 'button'; prev.setAttribute('aria-label', '이전 안내');
        const next = el('button', 'axn-btn', '›'); next.type = 'button'; next.setAttribute('aria-label', '다음 안내');
        prev.disabled = idx === 0; next.disabled = idx === list.length - 1;
        prev.addEventListener('click', () => { idx--; render(); });
        next.addEventListener('click', () => { idx++; render(); });
        foot.append(prev, el('span', 'axn-page', `${idx + 1} / ${list.length}`), next);
      }
      const ok = el('button', 'axn-btn primary', '닫기');
      ok.type = 'button';
      ok.addEventListener('click', close);
      foot.append(ok);

      box.append(head, scroll, foot);
      ok.focus();
    }

    render();
    document.body.append(back);
  }

  async function signedUrl(path) {
    if (!path) return null;
    const { data, error } = await window.AXAuth.client.storage.from(BUCKET).createSignedUrl(path, 60 * 60);
    if (error) { console.warn('[AXNotice] 이미지 주소 실패:', error.message); return null; }
    return data.signedUrl;
  }

  /** 게시 중인 안내 (최근 것부터). 이미지는 1시간짜리 주소를 붙여 돌려줍니다. */
  async function loadActive() {
    const now = new Date().toISOString();
    const { data, error } = await window.AXAuth.client.from('notices')
      .select('id, title, body, image_path, updated_at, starts_at, ends_at, active')
      .eq('active', true)
      .or(`starts_at.is.null,starts_at.lte.${now}`)
      .or(`ends_at.is.null,ends_at.gt.${now}`)
      .order('created_at', { ascending: false });
    if (error) { console.warn('[AXNotice] 안내 불러오기 실패:', error.message); return []; }
    return Promise.all(data.map(async (n) => ({ ...n, imageUrl: await signedUrl(n.image_path) })));
  }

  async function showForCurrentUser() {
    try {
      const list = (await loadActive()).filter((n) => !isHiddenToday(n));
      if (list.length) show(list);
    } catch (err) {
      console.warn('[AXNotice]', err);   // 안내 팝업이 실패해도 포털은 그대로 쓸 수 있어야 합니다.
    }
  }

  window.AXNotice = { BUCKET, show, loadActive, showForCurrentUser, signedUrl };
})();
