/*
 * 주간회의 이미지 (본사·골프장 주간회의 공용)
 * assets/auth.js 다음에 불러옵니다. React 전역이 필요합니다.
 *
 *  - 이미지는 Supabase Storage 'meeting-images'(비공개)에 올리고, 보고서에는 { path, name, w, h } 만 저장합니다.
 *  - 화면에 보여 줄 때는 1시간짜리 임시 주소(서명 URL)를 받아 씁니다 → 로그인한 직원만 볼 수 있음.
 *  - 큰 사진은 올리기 전에 긴 변 1920px로 줄여 용량을 아낍니다.
 *  - 가로·세로 크기를 함께 저장해서, 사진이 늦게 불러와져도 표 모양(인쇄 쪽 나누기)이 바뀌지 않습니다.
 *
 *   MeetingImages.Strip   ({ images, size })            → 보기용 썸네일 줄 (누르면 크게 보기)
 *   MeetingImages.Editor  ({ images, onChange, kind })  → 작성용 (추가·삭제·순서, 붙여넣기·끌어놓기)
 *     붙여넣기: 글자와 이미지가 함께 복사됐으면 글자는 커서 자리에, 이미지는 아래 이미지 칸에 들어갑니다.
 *     pasteTarget(ref) 안에서 붙여넣은 것을 받습니다. 없으면 Editor를 감싼 가장 가까운 data-paste-scope 요소 안에서 받습니다.
 *   MeetingImages.fromClipboard(event) → 붙여넣은 이미지 파일 목록
 */
(function () {
  const h = React.createElement;
  const { useState, useEffect, useRef } = React;
  const BUCKET = 'meeting-images';
  const TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'];
  const MAX_BYTES = 10 * 1024 * 1024;
  const MAX_SIDE = 1920;
  const MAX_COUNT = 10;
  const storage = () => window.AXAuth.client.storage.from(BUCKET);

  /* ---------- 서명 URL (같은 그림은 50분 동안 다시 받지 않음) ---------- */
  const cache = new Map();
  let queue = [], timer = null;
  function flush() {
    const batch = queue; queue = []; timer = null;
    const paths = [...new Set(batch.map((q) => q.path))];
    storage().createSignedUrls(paths, 3600).then(({ data, error }) => {
      const map = {};
      (data || []).forEach((d) => { if (d.signedUrl) map[d.path] = d.signedUrl; });
      batch.forEach((q) => (map[q.path] ? q.ok(map[q.path]) : q.fail(error || new Error('이미지를 찾을 수 없습니다.'))));
    }, (e) => batch.forEach((q) => q.fail(e)));
  }
  function signedUrl(path) {
    const hit = cache.get(path);
    if (hit && hit.until > Date.now()) return hit.p;
    const p = new Promise((ok, fail) => { queue.push({ path, ok, fail }); if (!timer) timer = setTimeout(flush, 30); });
    cache.set(path, { p, until: Date.now() + 50 * 60 * 1000 });
    p.catch(() => cache.delete(path));
    return p;
  }

  /* ---------- 올리기 ---------- */
  const loadImage = (file) => new Promise((ok, fail) => {
    const url = URL.createObjectURL(file), img = new Image();
    img.onload = () => { ok(img); URL.revokeObjectURL(url); };
    img.onerror = () => { fail(new Error(`'${file.name}' 은(는) 열 수 없는 이미지입니다.`)); URL.revokeObjectURL(url); };
    img.src = url;
  });

  async function prepare(file) {
    if (!TYPES.includes(file.type)) throw new Error(`'${file.name}' — PNG·JPG·GIF·WEBP 이미지만 올릴 수 있습니다.`);
    const img = await loadImage(file);
    let w = img.naturalWidth, hgt = img.naturalHeight;
    const big = Math.max(w, hgt) > MAX_SIDE;
    // GIF(움직이는 그림)는 그대로, 작은 PNG(캡처 화면)도 그대로. 나머지 큰 사진은 줄여서 JPG로.
    if (file.type === 'image/gif' || (!big && file.size <= 1.5 * 1024 * 1024)) {
      if (file.size > MAX_BYTES) throw new Error(`'${file.name}' — 10MB 이하 이미지만 올릴 수 있습니다.`);
      return { blob: file, type: file.type, w, h: hgt };
    }
    const k = big ? MAX_SIDE / Math.max(w, hgt) : 1;
    w = Math.round(w * k); hgt = Math.round(hgt * k);
    const c = document.createElement('canvas'); c.width = w; c.height = hgt;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, hgt);
    ctx.drawImage(img, 0, 0, w, hgt);
    const blob = await new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.86));
    if (!blob || blob.size > MAX_BYTES) throw new Error(`'${file.name}' — 이미지가 너무 큽니다.`);
    return { blob, type: 'image/jpeg', w, h: hgt };
  }

  async function upload(file, kind) {
    const p = await prepare(file);
    const ext = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp' }[p.type];
    const id = (crypto.randomUUID && crypto.randomUUID()) || `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const path = `${kind || 'meeting'}/${new Date().getFullYear()}/${id}.${ext}`;
    const { error } = await storage().upload(path, p.blob, { contentType: p.type, upsert: false });
    if (error) throw new Error(/mime|type/i.test(error.message) ? '이 형식의 파일은 올릴 수 없습니다.' : /size|large/i.test(error.message) ? '10MB 이하 이미지만 올릴 수 있습니다.' : `이미지 올리기 실패: ${error.message}`);
    return { path, name: (file.name && file.name !== 'image.png' ? file.name : '붙여넣은 이미지').slice(0, 80), w: p.w, h: p.h };
  }

  // 작성하다 취소한 이미지 정리 (내가 올린 것만 지워짐, 실패해도 무시)
  function discard(paths) {
    if (paths.length) storage().remove(paths).catch(() => {});
  }

  const fromClipboard = (e) => Array.from(e.clipboardData?.items || [])
    .filter((it) => it.kind === 'file' && it.type.startsWith('image/'))
    .map((it) => it.getAsFile()).filter(Boolean);

  /* ---------- 글과 함께 복사된 이미지 (Word·아웃룩·웹페이지) ---------- */
  const MAGIC = { png: '89504e47', jpeg: 'ffd8ff' };
  const hexFile = (hex, type) => {
    const at = hex.indexOf(MAGIC[type]);
    if (at < 0) return null;
    const n = (hex.length - at) >> 1, b = new Uint8Array(n);
    for (let i = 0; i < n; i++) b[i] = parseInt(hex.substr(at + i * 2, 2), 16);
    return new File([b], 'image.png', { type: `image/${type}` });
  };
  // Word는 글 속 그림을 RTF 안에 16진수로 넣어 줍니다.
  function fromRtf(rtf) {
    const out = [], re = /\\(png|jpeg)blip/g;
    let m;
    while ((m = re.exec(rtf))) {
      let from = re.lastIndex;
      const uidAt = rtf.indexOf('{\\*\\blipuid', from), close = rtf.indexOf('}', from);
      if (uidAt >= 0 && uidAt < close) from = close + 1;
      const end = rtf.indexOf('}', from);
      if (end < 0) break;
      const f = hexFile(rtf.slice(from, end).replace(/\s+/g, '').toLowerCase(), m[1]);
      if (f) out.push(f);
      re.lastIndex = end;
    }
    return out;
  }
  // 글 속 이미지 → { files: 바로 쓸 수 있는 것, urls: 주소로 받아야 하는 것, lost: 가져올 수 없는 것의 수 }
  function embedded(html, rtf) {
    const none = { files: [], urls: [], lost: 0 };
    if (!/<img|<v:imagedata/i.test(html)) return none;
    const inRtf = fromRtf(rtf);
    if (inRtf.length) return { ...none, files: inRtf };
    const srcs = Array.from(new DOMParser().parseFromString(html, 'text/html').querySelectorAll('img'))
      .filter((i) => !['width', 'height'].some((k) => i.hasAttribute(k) && parseFloat(i.getAttribute(k)) < 40)) // 아이콘·추적용 점 제외
      .map((i) => i.getAttribute('src') || '');
    const urls = srcs.filter((s) => /^(https?:|data:image\/)/i.test(s));
    return { files: [], urls, lost: srcs.length - urls.length };
  }
  async function download(url) {
    const r = await fetch(url, { credentials: 'omit', referrerPolicy: 'no-referrer' });
    if (!r.ok) throw new Error(String(r.status));
    const b = await r.blob();
    if (!TYPES.includes(b.type)) throw new Error('type');
    return new File([b], 'image.png', { type: b.type });
  }
  const handled = new WeakSet(); // 안쪽 칸이 이미 받은 붙여넣기는 바깥 칸이 다시 받지 않음

  /* ---------- 그림 한 장 (크기를 미리 잡아 둠) ---------- */
  function Pic({ img, height, onClick }) {
    const [src, setSrc] = useState(null);
    const [bad, setBad] = useState(false);
    useEffect(() => {
      let alive = true;
      signedUrl(img.path).then((u) => alive && setSrc(u), () => alive && setBad(true));
      return () => { alive = false; };
    }, [img.path]);
    const ratio = img.w && img.h ? img.w / img.h : 4 / 3;
    const box = { height, aspectRatio: String(ratio), maxWidth: '100%' };
    if (bad) return h('div', { className: 'axmi-pic axmi-bad', style: box, title: img.name }, '이미지를 불러올 수 없음');
    if (!src) return h('div', { className: 'axmi-pic axmi-wait', style: box, 'data-img-pending': '' });
    return h('img', {
      className: 'axmi-pic', style: box, src, alt: img.name || '이미지', title: img.name, onClick,
      onError: () => setBad(true), draggable: false,
    });
  }

  /* ---------- 크게 보기 ---------- */
  function Lightbox({ images, index, onClose }) {
    const [i, setI] = useState(index);
    const [src, setSrc] = useState(null);
    useEffect(() => { setSrc(null); signedUrl(images[i].path).then(setSrc, () => {}); }, [i]);
    useEffect(() => {
      const k = (e) => {
        if (e.key === 'Escape') { e.stopPropagation(); onClose(); }
        if (e.key === 'ArrowRight') setI((x) => Math.min(images.length - 1, x + 1));
        if (e.key === 'ArrowLeft') setI((x) => Math.max(0, x - 1));
      };
      document.addEventListener('keydown', k, true);
      return () => document.removeEventListener('keydown', k, true);
    }, []);
    return ReactDOM.createPortal(h('div', { className: 'axmi-lb no-print', onClick: onClose },
      h('div', { className: 'axmi-lb-top' },
        h('span', null, `${images[i].name || '이미지'}${images.length > 1 ? `  (${i + 1}/${images.length})` : ''}`),
        src && h('a', { href: src, target: '_blank', rel: 'noopener', onClick: (e) => e.stopPropagation() }, '원본 열기'),
        h('button', { type: 'button', onClick: onClose, 'aria-label': '닫기' }, '×')),
      src ? h('img', { src, alt: images[i].name || '', onClick: (e) => e.stopPropagation() }) : h('div', { className: 'axmi-lb-wait' }, '불러오는 중...'),
      images.length > 1 && h('button', { type: 'button', className: 'axmi-lb-nav l', disabled: i === 0, onClick: (e) => { e.stopPropagation(); setI(i - 1); } }, '‹'),
      images.length > 1 && h('button', { type: 'button', className: 'axmi-lb-nav r', disabled: i === images.length - 1, onClick: (e) => { e.stopPropagation(); setI(i + 1); } }, '›')),
    document.body);
  }

  /* ---------- 보기용 ---------- */
  function Strip({ images, size = 140 }) {
    const [open, setOpen] = useState(null);
    if (!images || !images.length) return null;
    return h('div', { className: 'axmi-strip' },
      images.map((img, i) => h(Pic, { key: img.path, img, height: size, onClick: () => setOpen(i) })),
      open !== null && h(Lightbox, { images, index: open, onClose: () => setOpen(null) }));
  }

  /* ---------- 작성용 ---------- */
  function Editor({ images, onChange, kind, pasteTarget }) {
    const [busy, setBusy] = useState(0);
    const [err, setErr] = useState('');
    const [note, setNote] = useState('');
    const [over, setOver] = useState(false);
    const [open, setOpen] = useState(null);
    const fileRef = useRef(null);
    const list = images || [];
    const latest = useRef(list); latest.current = list;
    const change = useRef(onChange); change.current = onChange;
    const rootRef = useRef(null);

    async function add(files) {
      setErr(''); setNote('');
      const room = MAX_COUNT - latest.current.length;
      if (room <= 0) { setErr(`한 칸에는 이미지를 ${MAX_COUNT}장까지 넣을 수 있습니다.`); return; }
      const pick = Array.from(files).slice(0, room);
      if (files.length > room) setErr(`한 칸에는 이미지를 ${MAX_COUNT}장까지 넣을 수 있어서 ${room}장만 넣었습니다.`);
      setBusy((b) => b + pick.length);
      for (const f of pick) {
        try {
          const img = await upload(f, kind);
          img.fresh = true; // 이번에 올린 것 (취소하면 지움)
          change.current([...latest.current, img]);
          latest.current = [...latest.current, img];
        } catch (e) { setErr(e.message); }
        setBusy((b) => b - 1);
      }
    }

    // 글 속 이미지를 받아서 추가. 못 가져온 것은 알려 줌
    async function addEmbedded({ files, urls, lost }) {
      setErr(''); setNote('');
      setBusy((b) => b + 1);
      const got = await Promise.allSettled(urls.slice(0, MAX_COUNT).map(download));
      setBusy((b) => b - 1);
      const ok = [...files, ...got.filter((g) => g.status === 'fulfilled').map((g) => g.value)];
      const miss = lost + got.filter((g) => g.status === 'rejected').length;
      if (ok.length) await add(ok);
      if (miss) setErr(`글자는 붙여넣었지만 글 속 이미지 ${miss}장은 가져오지 못했습니다. 그 이미지만 따로 복사해서 붙여넣어 주세요.`);
    }

    // 내용 칸에 붙여넣기(Ctrl+V): 글자는 브라우저가 커서 자리에 넣고, 이미지는 여기서 추가
    useEffect(() => {
      const el = (pasteTarget && pasteTarget.current) || (rootRef.current && rootRef.current.closest('[data-paste-scope]'));
      if (!el) return;
      const onPaste = (e) => {
        if (handled.has(e) || !e.clipboardData) return;
        const hasText = !!e.clipboardData.getData('text/plain').trim();
        if (hasText && e.target.tagName === 'INPUT') return; // 제목 같은 한 줄 칸에는 글자만
        const fs = fromClipboard(e);
        if (fs.length) {
          handled.add(e);
          if (!hasText) e.preventDefault();
          add(fs).then(() => { if (hasText) setNote('글자와 이미지를 함께 붙여넣었습니다. 이미지가 필요 없으면 이미지의 ×를 누르세요. (글자만 붙여넣기: Ctrl+Shift+V)'); });
          return;
        }
        const em = embedded(e.clipboardData.getData('text/html'), e.clipboardData.getData('text/rtf'));
        if (em.files.length || em.urls.length || em.lost) { handled.add(e); addEmbedded(em); }
      };
      el.addEventListener('paste', onPaste);
      return () => el.removeEventListener('paste', onPaste);
    }, [pasteTarget && pasteTarget.current]);

    const remove = (i) => {
      const img = list[i];
      if (img.fresh) discard([img.path]);
      onChange(list.filter((_, j) => j !== i));
    };
    const move = (i, d) => { const n = [...list]; [n[i], n[i + d]] = [n[i + d], n[i]]; onChange(n); };

    return h('div', {
      ref: rootRef,
      className: `axmi-editor${over ? ' over' : ''}`,
      onDragOver: (e) => { if (Array.from(e.dataTransfer.types).includes('Files')) { e.preventDefault(); setOver(true); } },
      onDragLeave: () => setOver(false),
      onDrop: (e) => { e.preventDefault(); setOver(false); add(e.dataTransfer.files); },
    },
      list.length > 0 && h('div', { className: 'axmi-strip' },
        list.map((img, i) => h('div', { key: img.path, className: 'axmi-item' },
          h(Pic, { img, height: 96, onClick: () => setOpen(i) }),
          h('div', { className: 'axmi-tools' },
            i > 0 && h('button', { type: 'button', title: '앞으로', onClick: () => move(i, -1) }, '‹'),
            i < list.length - 1 && h('button', { type: 'button', title: '뒤로', onClick: () => move(i, 1) }, '›'),
            h('button', { type: 'button', title: '이미지 빼기', className: 'del', onClick: () => remove(i) }, '×'))))),
      h('div', { className: 'axmi-bar' },
        h('button', { type: 'button', className: 'axmi-add', disabled: busy > 0, onClick: () => fileRef.current.click() },
          busy > 0 ? `올리는 중... (${busy})` : '+ 이미지 추가'),
        h('span', null, '파일 선택 · 끌어놓기 · 내용 칸에 Ctrl+V (글자·이미지 함께 가능) · 한 칸 최대 10장'),
        h('input', { ref: fileRef, type: 'file', accept: TYPES.join(','), multiple: true, hidden: true,
          onChange: (e) => { add(e.target.files); e.target.value = ''; } })),
      note && !err && h('div', { className: 'axmi-note' }, note),
      err && h('div', { className: 'axmi-err' }, err),
      open !== null && h(Lightbox, { images: list, index: open, onClose: () => setOpen(null) }));
  }

  // 저장할 때는 화면용 표시(fresh)를 떼고 저장
  const clean = (images) => (images || []).map(({ path, name, w, h: hh }) => ({ path, name, w, h: hh }));
  // 이력·비교용 글자 표현
  const asText = (images) => (images || []).map((i) => `[이미지] ${i.name || i.path.split('/').pop()}`).join('\n');

  const css = document.createElement('style');
  css.textContent = `
  .axmi-strip { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 8px; }
  .axmi-pic { display: block; object-fit: contain; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 6px; cursor: zoom-in; box-sizing: border-box; }
  .axmi-wait { background: linear-gradient(90deg,#f1f5f9,#e2e8f0,#f1f5f9); background-size: 200% 100%; animation: axmi-sh 1.2s infinite; cursor: default; }
  @keyframes axmi-sh { to { background-position: -200% 0; } }
  .axmi-bad { display: flex; align-items: center; justify-content: center; font-size: 11px; color: #94a3b8; cursor: default; text-align: center; padding: 4px; }
  .axmi-editor { margin-top: 8px; border: 1px dashed #cbd5e1; border-radius: 10px; padding: 8px 10px; background: #fff; }
  .axmi-editor.over { border-color: #2F4E78; background: #F1F4F9; }
  .axmi-editor .axmi-strip { margin: 0 0 8px; }
  .axmi-item { position: relative; }
  .axmi-tools { position: absolute; top: 4px; right: 4px; display: flex; gap: 2px; }
  .axmi-tools button { width: 22px; height: 22px; border-radius: 6px; border: 0; background: rgba(15,23,42,.7); color: #fff; font-size: 14px; line-height: 22px; cursor: pointer; padding: 0; }
  .axmi-tools button.del:hover { background: #e11d48; }
  .axmi-bar { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; font-size: 11px; color: #94a3b8; }
  .axmi-add { border: 1px solid #cbd5e1; background: #fff; color: #334155; font-weight: 600; font-size: 12px; border-radius: 8px; padding: 5px 10px; cursor: pointer; }
  .axmi-add:hover { border-color: #2F4E78; color: #16304F; }
  .axmi-add:disabled { opacity: .6; cursor: default; }
  .axmi-note { margin-top: 6px; font-size: 12px; color: #236642; }
  .axmi-err { margin-top: 6px; font-size: 12px; color: #be123c; }
  .axmi-lb { position: fixed; inset: 0; z-index: 3000; background: rgba(2,6,23,.88); display: flex; align-items: center; justify-content: center; padding: 56px 64px 24px; }
  .axmi-lb > img { max-width: 100%; max-height: 100%; object-fit: contain; border-radius: 4px; background: #fff; }
  .axmi-lb-top { position: absolute; top: 0; left: 0; right: 0; display: flex; align-items: center; gap: 16px; padding: 12px 16px; color: #e2e8f0; font-size: 14px; }
  .axmi-lb-top span { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .axmi-lb-top a { color: #93c5fd; font-size: 13px; }
  .axmi-lb-top button { background: none; border: 0; color: #fff; font-size: 28px; line-height: 1; cursor: pointer; }
  .axmi-lb-wait { color: #cbd5e1; }
  .axmi-lb-nav { position: absolute; top: 50%; transform: translateY(-50%); width: 44px; height: 64px; border: 0; border-radius: 10px; background: rgba(255,255,255,.12); color: #fff; font-size: 32px; cursor: pointer; }
  .axmi-lb-nav.l { left: 10px; } .axmi-lb-nav.r { right: 10px; }
  .axmi-lb-nav:disabled { opacity: .25; cursor: default; }
  #pp-root .axmi-pic { cursor: default; }
  #pp-root, #pp-root .axmi-pic { -webkit-print-color-adjust: exact; print-color-adjust: exact; }`;
  document.head.append(css);

  window.MeetingImages = { Strip, Editor, upload, discard, signedUrl, fromClipboard, clean, asText, MAX_COUNT };
})();
