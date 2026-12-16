/*
 * 인쇄 미리보기 (A4 가로) — 미리보기 화면 = 실제 출력물
 *
 * 원리
 *  1) 보고서를 실제 종이와 같은 폭(277mm)으로 한 번 그려서 각 행·각 줄의 높이를 잽니다.
 *  2) 그 높이로 페이지를 직접 나눕니다. 행이 한 페이지보다 길면 줄 단위로 나눠 다음 페이지에 이어 씁니다.
 *  3) 나눈 페이지를 297×210mm 종이 모양으로 화면에 보여 주고, 인쇄할 때도 이 페이지들을 그대로 보냅니다.
 *     (브라우저가 페이지를 마음대로 나누지 않고, 배경색도 항상 인쇄되며, 머리글·바닥글이 붙지 않습니다)
 *
 * 사용: React.createElement(AXPrintPreview, { title, reports, onClose })
 *   reports: [{
 *     key, name,                          // 바닥글에 쓰는 이름
 *     units: [...],                        // 행 목록
 *     blockCount(unitIndex) → 줄(블록) 수  // 0이면 나눌 수 없는 행
 *     renderHead(), renderContHead(),      // 첫 페이지 머리 / 이어지는 페이지 머리
 *     renderTable(pieces)                  // pieces: [{ u, from, to }] → <table> (각 행 [data-unit] — 보통 tr, 내용 묶음 [data-blocks])
 *   }]
 */
(function () {
  const h = React.createElement;
  const { useState, useLayoutEffect, useEffect, useRef } = React;
  const PX_PER_MM = 96 / 25.4;
  const PAGE_W_MM = 297, PAGE_H_MM = 209.6, MARGIN_MM = 10, FOOT_MM = 6;
  const SAFETY = 6; // px, 반올림 오차 여유
  // PDF·PPT 내려받기 (assets/export-doc.js) — 이 파일과 같은 폴더에서 필요할 때만 불러옵니다.
  const EXPORT_SRC = (document.currentScript && document.currentScript.src || './assets/print-preview.js').replace(/print-preview\.js(\?.*)?$/, 'export-doc.js');
  let exportLoad = null;
  const loadExport = () => (exportLoad ||= new Promise((ok, fail) => {
    if (window.AXExport) return ok();
    const s = document.createElement('script');
    s.src = EXPORT_SRC; s.onload = ok;
    s.onerror = () => { exportLoad = null; fail(new Error('내려받기 기능을 불러오지 못했습니다.')); };
    document.head.append(s);
  }));

  const CSS = `
  #pp-root { position: fixed; inset: 0; z-index: 2000; background: #525659; overflow: auto; }
  #pp-root .pp-toolbar { position: sticky; top: 0; z-index: 2; display: flex; flex-wrap: wrap; align-items: center; gap: 10px;
    padding: 10px 20px; background: #1f2937; color: #fff; font-size: 14px; box-shadow: 0 2px 8px rgba(0,0,0,.3); }
  #pp-root .pp-toolbar b { font-size: 15px; }
  #pp-root .pp-toolbar .pp-sp { flex: 1; }
  #pp-root .pp-toolbar .pp-hint { color: #cbd5e1; font-size: 12px; }
  #pp-root .pp-btn { height: 36px; padding: 0 16px; border-radius: 8px; border: 1px solid #475569; background: #334155; color: #fff;
    font: inherit; font-weight: 600; cursor: pointer; }
  #pp-root .pp-btn:hover { background: #475569; }
  #pp-root .pp-btn.primary { background: #2563eb; border-color: #2563eb; }
  #pp-root .pp-btn.primary:hover { background: #1d4ed8; }
  #pp-root .pp-btn:disabled { opacity: .5; cursor: default; }
  #pp-root .pp-stage { padding: 24px 0 48px; overflow: hidden; box-sizing: border-box; }
  #pp-root .pp-scaler { transform-origin: top left; width: ${PAGE_W_MM}mm; }
  #pp-root .pp-page { position: relative; width: ${PAGE_W_MM}mm; height: ${PAGE_H_MM}mm; padding: ${MARGIN_MM}mm; box-sizing: border-box;
    background: #fff; overflow: hidden; margin: 0 auto 24px; box-shadow: 0 4px 18px rgba(0,0,0,.35); color: #1e293b; }
  #pp-root .pp-body { position: relative; height: calc(${PAGE_H_MM - 2 * MARGIN_MM}mm - ${FOOT_MM}mm); overflow: hidden; }
  #pp-root .pp-content { transform-origin: top left; }
  #pp-root .pp-content table { table-layout: fixed; }
  #pp-root .pp-foot { position: absolute; left: ${MARGIN_MM}mm; right: ${MARGIN_MM}mm; bottom: ${MARGIN_MM}mm; height: ${FOOT_MM}mm;
    display: flex; align-items: flex-end; justify-content: space-between; font-size: 10px; color: #94a3b8; }
  #pp-root .pp-measure { position: absolute; left: -99999px; top: 0; visibility: hidden; pointer-events: none; }
  #pp-root .pp-loading { color: #e2e8f0; text-align: center; padding: 80px 0; font-size: 15px; }
  #pp-root, #pp-root * { -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }

  @media print {
    html, body { margin: 0 !important; padding: 0 !important; background: #fff !important; }
    body.pp-printing > *:not(#pp-root) { display: none !important; }
    body.pp-printing #pp-root { position: static !important; inset: auto !important; overflow: visible !important; background: none !important; }
    body.pp-printing #pp-root .pp-toolbar, body.pp-printing #pp-root .pp-measure { display: none !important; }
    body.pp-printing #pp-root .pp-stage { padding: 0 !important; height: auto !important; overflow: visible !important; }
    body.pp-printing #pp-root .pp-scaler { transform: none !important; margin: 0 !important; }
    body.pp-printing #pp-root .pp-page { margin: 0 !important; box-shadow: none !important; break-after: page; page-break-after: always; }
    body.pp-printing #pp-root .pp-page:last-child { break-after: auto; page-break-after: auto; }
  }`;

  function injectCss() {
    if (document.getElementById('pp-style')) return;
    const st = document.createElement('style');
    st.id = 'pp-style';
    st.textContent = CSS;
    document.head.append(st);
  }

  const rectH = (el) => (el ? el.getBoundingClientRect().height : 0);

  /* 한 보고서를 잰 값으로 페이지 나누기 */
  function paginate(report, m) {
    const pages = [];
    let cur = { pieces: [], used: 0, first: true };
    const avail = () => m.bodyH - m.theadH - (cur.first ? m.headH : m.contH) - SAFETY;
    const newPage = () => { pages.push(cur); cur = { pieces: [], used: 0, first: false }; };

    report.units.forEach((_, u) => {
      const row = m.rows[u];
      const full = row.h + 1;
      const n = row.blocks.length;
      if (cur.used + full <= avail()) { cur.pieces.push({ u, from: 0, to: n }); cur.used += full; return; }

      if (n >= 2) {
        let from = 0;
        while (from < n) {
          const room = avail() - cur.used - row.overhead - 1;
          let to = from, hh = 0;
          while (to < n && hh + row.blocks[to] <= room) { hh += row.blocks[to]; to++; }
          // 한두 줄만 덩그러니 남지 않게: 앞 페이지에 1줄만 들어가면 다음 페이지로 넘김
          if (to === from || (to - from < 2 && to < n && cur.pieces.length)) {
            if (!cur.pieces.length) { to = from + 1; hh = row.blocks[from]; } // 빈 페이지에도 안 들어가는 큰 덩어리
            else { newPage(); continue; }
          }
          cur.pieces.push({ u, from, to });
          cur.used += row.overhead + hh + 1;
          from = to;
          if (from < n) newPage();
        }
        return;
      }
      if (cur.pieces.length) newPage();
      cur.pieces.push({ u, from: 0, to: n });
      cur.used += full;
    });
    pages.push(cur);
    return pages;
  }

  /* 화면에 그려진 측정용 보고서에서 높이 재기 */
  function measure(el, report) {
    const q = (s) => el.querySelector(s);
    const m = {
      bodyH: q('.pp-body').clientHeight,
      headH: rectH(q('[data-pp="head"]')),
      contH: rectH(q('[data-pp="cont"]')),
      theadH: rectH(q('thead')),
      rows: [],
    };
    report.units.forEach((_, u) => {
      const tr = q(`[data-unit="${u}"]`);
      const trH = rectH(tr);
      const box = tr && tr.querySelector('[data-blocks]');
      const kids = box ? Array.from(box.children) : [];
      const blocks = [];
      if (box && kids.length) {
        const bottom = box.getBoundingClientRect().bottom;
        kids.forEach((k, i) => {
          const top = k.getBoundingClientRect().top;
          const next = i < kids.length - 1 ? kids[i + 1].getBoundingClientRect().top : bottom;
          blocks.push(Math.max(0, next - top));
        });
      }
      const contentH = box ? rectH(box) : 0;
      m.rows.push({ h: trH, blocks: report.blockCount(u) > 0 ? blocks : [], overhead: Math.max(0, trH - contentH) });
    });
    return m;
  }

  function Page({ report, page, index, total, globalIndex, globalTotal, fit, pageRef }) {
    const style = fit && fit < 1 ? { transform: `scale(${fit})`, width: `${100 / fit}%` } : null;
    return h('div', { className: 'pp-page', ref: pageRef },
      h('div', { className: 'pp-body' },
        h('div', { className: 'pp-content', style },
          page.first ? h('div', { 'data-pp': 'head' }, report.renderHead())
                     : h('div', { 'data-pp': 'cont' }, report.renderContHead()),
          report.renderTable(page.pieces))),
      h('div', { className: 'pp-foot' },
        h('span', null, `대교디앤에스 · ${report.name}${total > 1 ? ` (${index + 1}/${total})` : ''}`),
        h('span', null, `${globalIndex + 1} / ${globalTotal}`)));
  }

  function AXPrintPreview({ title, reports, onClose }) {
    const [pages, setPages] = useState(null);      // [{ report, page, index, total }]
    const [fits, setFits] = useState({});          // 페이지별 축소 비율 (넘치는 페이지만)
    const [view, setView] = useState({ scale: 1, left: 0 });
    const [imgWait, setImgWait] = useState(0);     // 아직 불러오는 중인 이미지 수 (다 불러와야 인쇄)
    const [busy, setBusy] = useState('');          // '' | 'pdf' | 'pptx' (내려받기 만드는 중)
    const [err, setErr] = useState('');
    const download = async (kind) => {
      if (busy || !readyRef.current) return;
      setBusy(kind); setErr('');
      try {
        await loadExport();
        await window.AXExport[kind](pageRefs.current.filter(Boolean), title);
      } catch (e) {
        console.error(e);
        setErr(e.message || '파일을 만들지 못했습니다. 잠시 후 다시 시도해 주세요.');
      } finally { setBusy(''); }
    };
    const readyRef = useRef(false);
    const doPrint = () => { if (readyRef.current) window.print(); };
    const measureRef = useRef(null);
    const pageRefs = useRef([]);

    useEffect(() => {
      injectCss();
      document.body.classList.add('pp-printing');
      const pageStyle = document.createElement('style');
      pageStyle.textContent = '@page { size: A4 landscape; margin: 0; }';
      document.head.append(pageStyle);
      const onKey = (e) => {
        if (e.key === 'Escape') onClose();
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'p') { e.preventDefault(); doPrint(); }
      };
      document.addEventListener('keydown', onKey);
      return () => {
        document.body.classList.remove('pp-printing');
        pageStyle.remove();
        document.removeEventListener('keydown', onKey);
      };
    }, []);

    // 화면 폭에 맞춰 미리보기만 축소 (인쇄에는 영향 없음, 줄바꿈도 그대로)
    useEffect(() => {
      const fit = () => {
        const w = document.documentElement.clientWidth, pw = PAGE_W_MM * PX_PER_MM;
        const scale = Math.min(1, (w - 40) / pw);
        setView({ scale, left: Math.max(0, (w - pw * scale) / 2) });
      };
      fit();
      window.addEventListener('resize', fit);
      return () => window.removeEventListener('resize', fit);
    }, []);

    // 1단계: 측정 → 페이지 나누기 (글꼴을 다 불러온 뒤에 잽니다)
    useLayoutEffect(() => {
      if (pages) return;
      let alive = true;
      const run = () => {
        if (!alive || !measureRef.current) return;
        const els = measureRef.current.querySelectorAll('.pp-measure-report');
        const out = [];
        reports.forEach((r, i) => {
          const ps = paginate(r, measure(els[i], r));
          ps.forEach((p, j) => out.push({ report: r, page: p, index: j, total: ps.length }));
        });
        setPages(out);
      };
      (document.fonts && document.fonts.ready ? document.fonts.ready : Promise.resolve()).then(() => setTimeout(() => requestAnimationFrame(run), 200));
      return () => { alive = false; };
    }, [pages]);

    // 2단계: 그린 페이지가 넘치는지 확인 → 넘치면 그 페이지만 살짝 축소 (화면과 인쇄에 똑같이 적용)
    useLayoutEffect(() => {
      if (!pages) return;
      const next = {};
      pageRefs.current.forEach((pg, i) => {
        if (!pg) return;
        const body = pg.querySelector('.pp-body'), content = pg.querySelector('.pp-content');
        const limit = body.clientHeight;
        if (content.scrollHeight <= limit) return;
        let s = 1;
        for (let k = 0; k < 8; k++) {
          content.style.width = `${100 / s}%`;
          content.style.transform = `scale(${s})`;
          const hgt = content.scrollHeight * s;
          if (hgt <= limit) break;
          s = Math.max(0.3, s * (limit / hgt) * 0.99);
        }
        next[i] = s;
      });
      if (Object.keys(next).length) setFits(next);
    }, [pages]);

    // 이미지가 모두 불러와졌는지 확인 (안 그러면 빈 칸으로 인쇄될 수 있음)
    useEffect(() => {
      if (!pages) return;
      const check = () => {
        const stage = document.querySelector('#pp-root .pp-stage');
        if (!stage) return;
        const n = stage.querySelectorAll('[data-img-pending]').length + [...stage.querySelectorAll('img')].filter((i) => !i.complete).length;
        readyRef.current = n === 0;
        setImgWait(n);
      };
      check();
      const t = setInterval(check, 300);
      return () => clearInterval(t);
    }, [pages]);

    const toolbar = h('div', { className: 'pp-toolbar' },
      h('b', null, '인쇄 미리보기 · 내려받기'),
      h('span', null, title),
      pages && h('span', { className: 'pp-hint' }, `A4 가로 · ${pages.length}쪽 · 이 화면 그대로 인쇄됩니다${imgWait ? ` · 이미지 불러오는 중(${imgWait})` : ''}`),
      h('span', { className: 'pp-sp' }),
      err && h('span', { className: 'pp-hint', style: { color: '#fca5a5' } }, err),
      h('span', { className: 'pp-hint' }, '인쇄 창에서 배율은 "기본값(100%)"으로 두세요'),
      h('button', { className: 'pp-btn', disabled: !pages || imgWait > 0 || !!busy, onClick: () => download('pdf') }, busy === 'pdf' ? 'PDF 만드는 중...' : 'PDF 다운로드'),
      h('button', { className: 'pp-btn', disabled: !pages || imgWait > 0 || !!busy, onClick: () => download('pptx') }, busy === 'pptx' ? 'PPT 만드는 중...' : 'PPT 다운로드'),
      h('button', { className: 'pp-btn primary', disabled: !pages || imgWait > 0 || !!busy, onClick: doPrint }, imgWait > 0 ? '이미지 불러오는 중...' : '인쇄하기'),
      h('button', { className: 'pp-btn', onClick: onClose }, '닫기'));

    let body;
    if (!pages) {
      body = h(React.Fragment, null,
        h('div', { className: 'pp-loading' }, '페이지를 나누는 중...'),
        h('div', { className: 'pp-measure', ref: measureRef },
          reports.map((r) => h('div', { key: r.key, className: 'pp-measure-report' },
            h('div', { className: 'pp-page' },
              h('div', { className: 'pp-body' },
                h('div', { className: 'pp-content' },
                  h('div', { 'data-pp': 'head' }, r.renderHead()),
                  h('div', { 'data-pp': 'cont' }, r.renderContHead()),
                  r.renderTable(r.units.map((_, u) => ({ u, from: 0, to: Infinity }))))))))));
    } else {
      const pageHpx = PAGE_H_MM * PX_PER_MM + 24;
      body = h('div', { className: 'pp-stage', style: { height: pages.length * pageHpx * view.scale + 72 } },
        h('div', { className: 'pp-scaler', style: { transform: `scale(${view.scale})`, marginLeft: view.left } },
          pages.map((p, i) => h(Page, {
            key: i, report: p.report, page: p.page, index: p.index, total: p.total,
            globalIndex: i, globalTotal: pages.length, fit: fits[i],
            pageRef: (el) => { pageRefs.current[i] = el; },
          }))));
    }

    return ReactDOM.createPortal(h('div', { id: 'pp-root' }, toolbar, body), document.body);
  }

  window.AXPrintPreview = AXPrintPreview;
})();
