/*
 * 첨부 파일 (모든 자동화 서비스 공용) — PPT·PDF·엑셀·워드·한글·이미지·압축 파일
 * assets/auth.js 다음에 불러옵니다. React 전역이 필요합니다.
 *
 *  - 파일은 Supabase Storage 'meeting-files'(비공개)에 올리고, 보고서에는 { id, name, path, size, by, at } 만 저장합니다.
 *  - 로그인한 직원만 보고 내려받을 수 있습니다 (10분짜리 임시 주소).
 *  - 한 파일 50MB 이하. 지우기는 올린 본인 또는 관리자만 (supabase/monthly-meeting.sql 의 저장소 규칙).
 *
 *   MeetingFiles.List({ files, canEdit, folder, by, onAdd(list) → Promise<boolean>, onDelete(file) → Promise<boolean>, title })
 *     - onAdd 에는 올리기를 마친 파일 정보 목록이 옵니다. 보고서 저장에 실패하면 false 를 돌려주세요 (올린 파일을 지웁니다).
 *   MeetingFiles.Summary({ groups: [{ name, files }] })   → 여러 칸의 첨부 파일을 한 번에 보여 주는 읽기 전용 목록
 *   MeetingFiles.asText(files)                            → 수정 이력용 글자
 */
(function () {
  const h = React.createElement;
  const { useState, useRef, useEffect } = React;
  const BUCKET = 'meeting-files';
  const MAX_BYTES = 50 * 1024 * 1024;
  const EXT = /\.(pptx?|pdf|xlsx?|xlsm|csv|docx?|hwpx?|txt|png|jpe?g|gif|webp|bmp|zip)$/i;
  const ACCEPT = '.ppt,.pptx,.pdf,.xls,.xlsx,.xlsm,.csv,.doc,.docx,.hwp,.hwpx,.txt,.png,.jpg,.jpeg,.gif,.webp,.bmp,.zip';
  const store = () => window.AXAuth.client.storage.from(BUCKET);
  const pad = (n) => String(n).padStart(2, '0');
  const fmtDT = (iso) => { if (!iso) return ''; const d = new Date(iso); return `${pad(d.getMonth() + 1)}.${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`; };
  const fmtSize = (b) => (b >= 1048576 ? `${(b / 1048576).toFixed(1)}MB` : `${Math.max(1, Math.round((b || 0) / 1024))}KB`);
  const rid = () => (crypto.randomUUID && crypto.randomUUID()) || `${Date.now()}-${Math.random().toString(36).slice(2)}`;

  const KINDS = [
    [/\.pptx?$/i, 'PPT', '#d24726'], [/\.pdf$/i, 'PDF', '#c62828'], [/\.(xlsx?|xlsm|csv)$/i, 'XLS', '#1e7145'],
    [/\.docx?$/i, 'DOC', '#2b579a'], [/\.hwpx?$/i, 'HWP', '#1d6fb8'], [/\.(png|jpe?g|gif|webp|bmp)$/i, 'IMG', '#7c3aed'],
    [/\.zip$/i, 'ZIP', '#64748b'], [/./, 'FILE', '#64748b'],
  ];
  const kindOf = (name) => KINDS.find(([re]) => re.test(name || ''));
  const viewable = (name) => /\.(pdf|png|jpe?g|gif|webp|bmp)$/i.test(name || '');

  async function upload(file, folder) {
    if (!EXT.test(file.name)) throw new Error(`'${file.name}' — PPT·PDF·엑셀·워드·한글·이미지·ZIP 파일만 올릴 수 있습니다.`);
    if (file.size > MAX_BYTES) throw new Error(`'${file.name}' — 50MB 이하 파일만 올릴 수 있습니다.`);
    const ext = file.name.split('.').pop().toLowerCase();
    const path = `${folder || 'etc'}/${rid()}.${ext}`;
    const { error } = await store().upload(path, file, { contentType: file.type || 'application/octet-stream', upsert: false });
    if (error) throw new Error(/size|large/i.test(error.message) ? '50MB 이하 파일만 올릴 수 있습니다.' : `파일 올리기 실패: ${error.message}`);
    return { id: rid().slice(0, 8), name: file.name.slice(0, 120), path, size: file.size };
  }
  async function open(f, download) {
    const { data, error } = await store().createSignedUrl(f.path, 600, download ? { download: f.name } : undefined);
    if (error) throw new Error('파일을 열지 못했습니다.');
    if (download) { const a = document.createElement('a'); a.href = data.signedUrl; a.rel = 'noopener'; a.click(); }
    else window.open(data.signedUrl, '_blank', 'noopener');
  }
  const remove = (paths) => { if (paths && paths.length) store().remove(paths).catch(() => {}); };
  const asText = (files) => (files || []).map((f) => f.name).join('\n');

  /* ---------- 화면 미리보기: 올린 파일을 페이지 안에 그대로 보여 줍니다 ----------
   *  PDF(pdf.js) · PPTX(pptx-preview) · 엑셀/CSV(SheetJS) · 워드 DOCX(docx-preview) · 이미지 · 텍스트
   *  도구는 처음 필요할 때 한 번만 불러옵니다. HWP·ZIP·옛 PPT/DOC 형식은 내려받아 열어야 합니다. */
  const CDN = 'https://cdn.jsdelivr.net/npm/';
  const PDFJS = CDN + 'pdfjs-dist@3.11.174/';
  const scripts = {};
  function loadScript(src, patch) {
    if (!scripts[src]) {
      scripts[src] = (async () => {
        let url = src;
        if (patch) { const r = await fetch(src); if (!r.ok) throw new Error(); url = URL.createObjectURL(new Blob([patch(await r.text())], { type: 'text/javascript' })); }
        await new Promise((ok, no) => { const el = document.createElement('script'); el.src = url; el.onload = ok; el.onerror = no; document.head.append(el); });
      })().catch(() => { delete scripts[src]; throw new Error('미리보기 도구를 불러오지 못했습니다. 인터넷 연결을 확인해 주세요.'); });
    }
    return scripts[src];
  }
  const previewKind = (name) => {
    const n = (name || '').toLowerCase();
    if (/\.(png|jpe?g|gif|webp|bmp)$/.test(n)) return 'img';
    if (/\.pdf$/.test(n)) return 'pdf';
    if (/\.pptx$/.test(n)) return 'ppt';
    if (/\.(xlsx|xlsm|xls|csv)$/.test(n)) return 'xls';
    if (/\.docx$/.test(n)) return 'doc';
    if (/\.txt$/.test(n)) return 'txt';
    return null;
  };
  async function signed(f) {
    const { data, error } = await store().createSignedUrl(f.path, 3600);
    if (error || !data) throw new Error('파일을 불러오지 못했습니다.');
    return data.signedUrl;
  }
  async function bytes(f) {
    const r = await fetch(await signed(f));
    if (!r.ok) throw new Error('파일을 불러오지 못했습니다.');
    return r.arrayBuffer();
  }
  const decodeText = (buf) => { try { return new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch (e) { return new TextDecoder('euc-kr').decode(buf); } };
  const note = (el, text) => { const p = document.createElement('p'); p.className = 'mf-pv-note'; p.textContent = text; el.append(p); };
  const MAX_PDF_PAGES = 60;
  const MAX_ROWS = 1000;

  const RENDER = {
    async img(f, el) {
      const img = document.createElement('img');
      img.alt = f.name; img.className = 'mf-pv-img';
      await new Promise(async (ok, no) => { img.onload = ok; img.onerror = () => no(new Error('이미지를 불러오지 못했습니다.')); img.src = await signed(f).catch(no); });
      el.append(img);
    },
    async pdf(f, el, alive) {
      const [buf] = await Promise.all([bytes(f), loadScript(PDFJS + 'build/pdf.min.js')]);
      const lib = window.pdfjsLib;
      lib.GlobalWorkerOptions.workerSrc = PDFJS + 'build/pdf.worker.min.js';
      const doc = await lib.getDocument({ data: buf, cMapUrl: PDFJS + 'cmaps/', cMapPacked: true, standardFontDataUrl: PDFJS + 'standard_fonts/' }).promise;
      const n = Math.min(doc.numPages, MAX_PDF_PAGES);
      const w = Math.max(320, el.clientWidth - 20);
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      for (let i = 1; i <= n && alive(); i++) {
        const page = await doc.getPage(i);
        const vp = page.getViewport({ scale: w / page.getViewport({ scale: 1 }).width });
        const cv = document.createElement('canvas');
        cv.className = 'mf-pv-page';
        cv.width = Math.floor(vp.width * dpr); cv.height = Math.floor(vp.height * dpr);
        cv.style.width = vp.width + 'px';
        el.append(cv);
        await page.render({ canvasContext: cv.getContext('2d'), viewport: vp, transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : null }).promise;
      }
      if (doc.numPages > n) note(el, `앞 ${n}쪽만 보여 줍니다. (전체 ${doc.numPages}쪽 — 내려받아 확인해 주세요)`);
    },
    async ppt(f, el) {
      const [buf] = await Promise.all([bytes(f),
        loadScript(CDN + 'pptx-preview@1.0.7/dist/pptx-preview.umd.js', (t) => t.split('"图表标题"').join('""'))]);
      const w = Math.max(320, el.clientWidth - 20);  // 세로 스크롤 막대 자리
      await window.pptxPreview.init(el, { width: w, mode: 'list' }).preview(buf);
    },
    async doc(f, el) {
      const [buf] = await Promise.all([bytes(f), loadScript(CDN + 'jszip@3.10.1/dist/jszip.min.js').then(() => loadScript(CDN + 'docx-preview@0.4.1/dist/docx-preview.min.js'))]);
      await window.docx.renderAsync(buf, el, null, { inWrapper: true, breakPages: true, ignoreLastRenderedPageBreak: true, experimental: true });
    },
    async xls(f, el) {
      const [buf] = await Promise.all([bytes(f), loadScript(CDN + 'xlsx@0.18.5/dist/xlsx.full.min.js')]);
      const X = window.XLSX;
      const wb = /\.csv$/i.test(f.name) ? X.read(decodeText(buf), { type: 'string' }) : X.read(buf, { type: 'array', cellDates: true });
      const tabs = document.createElement('div'); tabs.className = 'mf-pv-tabs';
      const body = document.createElement('div'); body.className = 'mf-pv-sheet';
      const show = (name, btn) => {
        const ws = wb.Sheets[name];
        let cut = false;
        if (ws['!ref']) { const r = X.utils.decode_range(ws['!ref']); if (r.e.r - r.s.r >= MAX_ROWS) { r.e.r = r.s.r + MAX_ROWS - 1; ws['!ref'] = X.utils.encode_range(r); cut = true; } }
        body.innerHTML = ws['!ref'] ? X.utils.sheet_to_html(ws, { header: '', footer: '' }) : '<p class="mf-pv-note">빈 시트입니다.</p>';
        if (cut) note(body, `앞 ${MAX_ROWS}줄만 보여 줍니다. 전체는 내려받아 확인해 주세요.`);
        [...tabs.children].forEach((b) => b.classList.toggle('on', b === btn));
      };
      wb.SheetNames.forEach((name, i) => {
        const b = document.createElement('button'); b.type = 'button'; b.textContent = name;
        b.onclick = () => show(name, b); tabs.append(b);
        if (i === 0) setTimeout(() => show(name, b));
      });
      if (wb.SheetNames.length > 1) el.append(tabs);
      el.append(body);
    },
    async txt(f, el) {
      const pre = document.createElement('pre'); pre.className = 'mf-pv-txt';
      const t = decodeText(await bytes(f));
      pre.textContent = t.length > 200000 ? t.slice(0, 200000) + '\n…' : t;
      el.append(pre);
    },
  };

  function Preview({ f }) {
    const box = useRef(null);
    const [state, setState] = useState('wait');
    const [msg, setMsg] = useState('');
    const kind = previewKind(f.name);
    useEffect(() => {
      if (!kind || !box.current) return undefined;
      let alive = true;
      const el = box.current;
      const go = async () => {
        setState('loading');
        try { el.innerHTML = ''; await RENDER[kind](f, el, () => alive); if (alive) setState('done'); }
        catch (e) { if (alive) { setState('error'); setMsg((e && e.message) || '미리보기를 만들지 못했습니다. 내려받아 확인해 주세요.'); } }
      };
      // 화면에 보일 때만 불러옵니다 (파일이 많아도 느려지지 않게)
      const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { io.disconnect(); go(); } }, { rootMargin: '400px' });
      io.observe(el);
      return () => { alive = false; io.disconnect(); };
    }, [f.path]);
    if (!kind) return h('p', { className: 'mf-pv-note' }, '이 형식(한글·ZIP·옛 PPT/워드)은 화면에 바로 보여 줄 수 없습니다. 파일 이름을 눌러 내려받아 열어 주세요.');
    return h('div', { className: 'mf-pv' },
      state !== 'done' && h('p', { className: state === 'error' ? 'mf-err' : 'mf-pv-note' }, state === 'error' ? msg : '화면에 불러오는 중...'),
      h('div', { ref: box, className: `mf-pv-body mf-pv-${kind}` }));
  }

  /* ---------- 아이콘 (lucide 없이 간단히) ---------- */
  const Badge = (name) => { const k = kindOf(name); return h('span', { className: 'mf-badge', style: { background: k[2] } }, k[1]); };

  function Row({ f, canDelete, onDelete, setErr, defaultOpen }) {
    const [ask, setAsk] = useState(false);
    const [show, setShow] = useState(!!defaultOpen);
    const go = (dl) => open(f, dl).catch((e) => setErr(e.message));
    return h('li', { className: 'mf-item' }, h('div', { className: 'mf-row' },
      h('button', { type: 'button', className: 'mf-icon mf-fold', title: show ? '화면 미리보기 접기' : '화면에 펼쳐 보기', onClick: () => setShow(!show) }, show ? '▾' : '▸'),
      Badge(f.name),
      h('button', { type: 'button', className: 'mf-name', title: viewable(f.name) ? '새 창에서 보기' : '내려받기', onClick: () => go(!viewable(f.name)) }, f.name),
      h('span', { className: 'mf-meta' }, `${fmtSize(f.size)}${f.by ? ` · ${f.by.name}` : ''}${f.at ? ` ${fmtDT(f.at)}` : ''}`),
      h('button', { type: 'button', className: 'mf-icon', title: '내려받기', onClick: () => go(true) }, '⭳'),
      canDelete && (ask
        ? h('span', { className: 'mf-ask' }, '삭제할까요?',
            h('button', { type: 'button', className: 'mf-del', onClick: () => { setAsk(false); onDelete(f); } }, '삭제'),
            h('button', { type: 'button', className: 'mf-cancel', onClick: () => setAsk(false) }, '취소'))
        : h('button', { type: 'button', className: 'mf-icon mf-x', title: '삭제', onClick: () => setAsk(true) }, '✕'))),
      show && h(Preview, { f }));
  }

  function List({ files, canEdit = true, folder, by, onAdd, onDelete, title = '첨부 파일', hint }) {
    const [busy, setBusy] = useState('');
    const [err, setErr] = useState('');
    const [over, setOver] = useState(false);
    const input = useRef(null);
    const list = files || [];
    if (!list.length && !canEdit) return null;
    async function add(fs) {
      fs = [...fs];
      if (!fs.length) return;
      setErr('');
      const done = [];
      try {
        for (let i = 0; i < fs.length; i++) {
          setBusy(`올리는 중... (${i + 1}/${fs.length})`);
          done.push({ ...(await upload(fs[i], folder)), by, at: new Date().toISOString() });
        }
        setBusy('저장하는 중...');
        const ok = await onAdd(done);
        if (!ok) remove(done.map((d) => d.path));
      } catch (e) {
        setErr(e.message);
        remove(done.map((d) => d.path));
      }
      setBusy('');
    }
    async function del(f) {
      setErr('');
      const ok = await onDelete(f);
      if (ok) remove([f.path]);
    }
    return h('div', {
      className: `mf-box no-print${over ? ' mf-over' : ''}`,
      onDragOver: canEdit ? (e) => { e.preventDefault(); setOver(true); } : undefined,
      onDragLeave: canEdit ? () => setOver(false) : undefined,
      onDrop: canEdit ? (e) => { e.preventDefault(); setOver(false); if (!busy) add(e.dataTransfer.files); } : undefined,
    },
      h('div', { className: 'mf-head' },
        h('span', { className: 'mf-title' }, `📎 ${title}`, list.length ? h('span', { className: 'mf-count' }, ` ${list.length}개`) : null),
        canEdit && h('input', { ref: input, type: 'file', multiple: true, accept: ACCEPT, style: { display: 'none' }, onChange: (e) => { const fs = e.target.files; add(fs); e.target.value = ''; } }),
        canEdit && h('button', { type: 'button', className: 'mf-up', disabled: !!busy, onClick: () => input.current.click() }, busy || '⭱ 파일 올리기')),
      err && h('p', { className: 'mf-err' }, err),
      list.length > 0 && h('ul', { className: 'mf-list' }, list.map((f) => h(Row, { key: f.id || f.path, f, canDelete: canEdit, onDelete: del, setErr, defaultOpen: true }))),
      canEdit && !list.length && h('p', { className: 'mf-hint' }, hint || 'PPT·PDF·엑셀·워드·이미지 파일을 올리면 이 화면에 그대로 보여 줍니다. (여기로 끌어다 놓아도 됩니다 · 한 파일 50MB 이하)'));
  }

  function Summary({ groups, title = '첨부 파일' }) {
    const [err, setErr] = useState('');
    const gs = (groups || []).filter((g) => g.files && g.files.length);
    if (!gs.length) return null;
    return h('div', { className: 'mf-box no-print' },
      h('div', { className: 'mf-head' }, h('span', { className: 'mf-title' }, `📎 ${title}`, h('span', { className: 'mf-count' }, ` ${gs.reduce((n, g) => n + g.files.length, 0)}개`))),
      err && h('p', { className: 'mf-err' }, err),
      gs.map((g) => h('div', { key: g.name, className: 'mf-group' },
        h('div', { className: 'mf-gname' }, g.name),
        h('ul', { className: 'mf-list' }, g.files.map((f) => h(Row, { key: f.id || f.path, f, canDelete: false, setErr }))))));
  }

  const css = document.createElement('style');
  css.textContent = `
  .mf-box { margin-top: 16px; border: 1px dashed #cbd5e1; border-radius: 12px; background: rgba(248,250,252,.7); padding: 12px; }
  .mf-box.mf-over { border-color: #2f4e78; background: #f1f4f9; }
  .mf-head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; }
  .mf-title { font-size: 14px; font-weight: 600; color: #334155; }
  .mf-count { font-size: 12px; font-weight: 500; color: #94a3b8; }
  .mf-up { height: 32px; padding: 0 12px; border-radius: 8px; background: #fff; border: 1px solid #e2e8f0; font-size: 13px; font-weight: 600; color: #475569; cursor: pointer; }
  .mf-up:hover { background: #f8fafc; } .mf-up:disabled { opacity: .6; cursor: default; }
  .mf-list { margin: 8px 0 0; padding: 0; list-style: none; display: grid; gap: 4px; }
  .mf-item { background: #fff; border: 1px solid #e2e8f0; border-radius: 8px; overflow: hidden; }
  .mf-fold { width: 22px; font-size: 13px; }
  .mf-pv { border-top: 1px solid #e2e8f0; background: #f8fafc; padding: 8px; }
  .mf-pv-body { max-height: 80vh; overflow: auto; }
  .mf-pv-img .mf-pv-img { display: block; max-width: 100%; height: auto; margin: 0 auto; }
  .mf-pv-img { max-height: none; }
  .mf-pv-page { display: block; margin: 0 auto 8px; background: #fff; box-shadow: 0 1px 3px rgba(15,23,42,.15); }
  .mf-pv-ppt > div > div { margin-bottom: 8px !important; box-shadow: 0 1px 3px rgba(15,23,42,.15); }
  .mf-pv-sheet table { border-collapse: collapse; background: #fff; font-size: 12px; }
  .mf-pv-sheet td, .mf-pv-sheet th { border: 1px solid #e2e8f0; padding: 3px 6px; white-space: nowrap; }
  .mf-pv-tabs { display: flex; flex-wrap: wrap; gap: 4px; margin-bottom: 6px; }
  .mf-pv-tabs button { height: 26px; padding: 0 10px; border-radius: 6px; border: 1px solid #e2e8f0; background: #fff; font-size: 12px; color: #475569; cursor: pointer; }
  .mf-pv-tabs button.on { background: #16304f; border-color: #16304f; color: #fff; }
  .mf-pv-txt { margin: 0; white-space: pre-wrap; font-size: 12px; background: #fff; padding: 10px; border-radius: 6px; }
  .mf-pv-note { margin: 4px 2px; font-size: 12px; color: #94a3b8; }
  .mf-row { display: flex; align-items: center; gap: 8px; padding: 6px 10px 6px 4px; font-size: 13px; }
  .mf-badge { flex: none; min-width: 34px; text-align: center; border-radius: 4px; padding: 1px 4px; font-size: 10px; font-weight: 700; color: #fff; }
  .mf-name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; text-align: left; font-weight: 500; color: #16304f; background: none; border: 0; padding: 0; cursor: pointer; }
  .mf-name:hover { text-decoration: underline; }
  .mf-meta { flex: none; font-size: 11px; color: #94a3b8; }
  .mf-icon { flex: none; width: 26px; height: 26px; border-radius: 6px; border: 0; background: none; color: #94a3b8; cursor: pointer; font-size: 14px; }
  .mf-icon:hover { background: #f1f5f9; color: #16304f; } .mf-x:hover { background: #fff1f2; color: #e11d48; }
  .mf-ask { flex: none; display: inline-flex; align-items: center; gap: 4px; font-size: 12px; color: #be123c; }
  .mf-del, .mf-cancel { height: 24px; padding: 0 8px; border-radius: 6px; font-size: 12px; font-weight: 600; cursor: pointer; border: 1px solid #e2e8f0; background: #fff; color: #475569; }
  .mf-del { background: #e11d48; border-color: #e11d48; color: #fff; }
  .mf-err { margin: 8px 0 0; border-radius: 8px; background: #fff1f2; padding: 6px 10px; font-size: 13px; color: #be123c; }
  .mf-hint { margin: 6px 0 0; font-size: 12px; color: #94a3b8; }
  .mf-group + .mf-group { margin-top: 8px; } .mf-gname { margin-top: 8px; font-size: 12px; font-weight: 700; color: #475569; }
  @media print { .mf-box { display: none !important; } }`;
  document.head.append(css);

  window.MeetingFiles = { List, Summary, Preview, upload, open, remove, asText, ACCEPT, MAX_BYTES };
})();
