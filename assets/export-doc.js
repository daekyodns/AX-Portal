/*
 * 인쇄 미리보기 → PDF / 파워포인트 내려받기 (본사·그룹·골프장 주간회의 공용)
 * assets/print-preview.js 가 [PDF 다운로드]·[PPT 다운로드] 버튼을 누를 때 불러옵니다.
 *
 *  - PDF : 미리보기 페이지를 그대로 사진처럼 찍어 A4 가로 PDF로 만듭니다 (인쇄물과 똑같음).
 *  - PPT : 미리보기 페이지마다 슬라이드 한 장 (A4 가로). 표는 파워포인트 '표'로 만들어서
 *          내려받은 뒤에도 글자를 고칠 수 있습니다. 칸 위치·크기·색·굵기는 미리보기와 같게 맞춥니다.
 *
 *   AXExport.pdf(pageEls, title)
 *   AXExport.pptx(pageEls, title)
 */
(function () {
  // [주소, 내용 지문(SRI)] — 파일 내용이 지문과 다르면 브라우저가 실행하지 않습니다. 버전을 바꾸면 지문도 바꿔야 합니다.
  const LIBS = {
    // html2canvas-pro: 원본 html2canvas 보다 글자 위치(기준선)가 정확합니다 (전역 이름은 같은 html2canvas)
    html2canvas: ['https://cdn.jsdelivr.net/npm/html2canvas-pro@1.5.8/dist/html2canvas-pro.min.js', 'sha384-QbVSYhU9faw2C7l92rI0Dmke8Yod6KaOixC1kkbO/dGnMDKtbWhwcxSSOkmHXWom'],
    jspdf: ['https://cdn.jsdelivr.net/npm/jspdf@2.5.1/dist/jspdf.umd.min.js', 'sha384-JcnsjUPPylna1s1fvi1u12X5qjY5OL56iySh75FdtrwhO/SWXgMjoVqcKyIIWOLk'],
    pptx: ['https://cdn.jsdelivr.net/npm/pptxgenjs@3.12.0/dist/pptxgen.bundle.js', 'sha384-Cck14aA9cifjYolcnjebXRfWGkz5ltHMBiG4px/j8GS+xQcb7OhNQWZYyWjQ+UwQ'],
  };
  const loaded = {};
  const load = (name) => (loaded[name] ||= new Promise((ok, fail) => {
    const s = document.createElement('script');
    [s.src, s.integrity] = LIBS[name]; s.crossOrigin = 'anonymous'; s.onload = ok;
    s.onerror = () => { delete loaded[name]; fail(new Error('내려받기 도구를 불러오지 못했습니다. 인터넷 연결을 확인해 주세요.')); };
    document.head.append(s);
  }));

  const PAGE_W_IN = 11.69, PAGE_H_IN = 8.27; // A4 가로
  const FONT = 'Malgun Gothic';              // 파워포인트에서 고칠 때 어느 PC에나 있는 글꼴
  const fileName = (title) => (title || '보고서').replace(/\s*·\s*/g, '_').replace(/[\\/:*?"<>|]/g, '').trim();

  /* 미리보기 축소를 잠시 풀고(실제 크기) 작업한 뒤 되돌립니다. */
  async function atFullSize(pageEls, fn) {
    const scaler = pageEls[0] && pageEls[0].closest('.pp-scaler');
    const saved = scaler && { t: scaler.style.transform, m: scaler.style.marginLeft };
    if (scaler) { scaler.style.transform = 'none'; scaler.style.marginLeft = '0px'; }
    try { return await fn(); } finally { if (scaler) { scaler.style.transform = saved.t; scaler.style.marginLeft = saved.m; } }
  }

  /* ---------------- PDF ---------------- */
  async function pdf(pageEls, title) {
    await Promise.all([load('html2canvas'), load('jspdf')]);
    await atFullSize(pageEls, async () => {
      const doc = new window.jspdf.jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4', compress: true });
      for (let i = 0; i < pageEls.length; i++) {
        const canvas = await window.html2canvas(pageEls[i], { scale: 2, useCORS: true, backgroundColor: '#ffffff', logging: false });
        if (i) doc.addPage();
        doc.addImage(canvas.toDataURL('image/jpeg', 0.92), 'JPEG', 0, 0, 297, 210);
      }
      doc.save(`${fileName(title)}.pdf`);
    });
  }

  /* ---------------- PPT ---------------- */
  const hex = (c) => {
    const m = /rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?/.exec(c || '');
    if (!m || (m[4] !== undefined && +m[4] < 0.05)) return null;
    return [m[1], m[2], m[3]].map((v) => Math.round(+v).toString(16).padStart(2, '0')).join('').toUpperCase();
  };
  const css = (el) => getComputedStyle(el);
  const scaleOf = (el) => (el.offsetWidth ? el.getBoundingClientRect().width / el.offsetWidth : 1);
  const isFlexRow = (cs) => (cs.display === 'flex' || cs.display === 'inline-flex') && !cs.flexDirection.startsWith('column');
  const isBlock = (el, parentCs) => {
    if (parentCs && isFlexRow(parentCs)) return false; // 가로 flex 안의 칸은 한 줄로 이어 씀
    const d = css(el).display;
    return !d.startsWith('inline') && d !== 'contents';
  };

  /* 칸 안의 글자 → 문단·글자 조각 (굵기·색·크기 유지) */
  function textRuns(root) {
    const paras = [];
    let cur = null;
    const sc = scaleOf(root);
    const walk = (node, indent, inFlex) => {
      const ncs = css(node);
      node.childNodes.forEach((ch) => {
        if (ch.nodeType === 3) {
          const t = ch.textContent.replace(/\s+/g, ' ');
          if (!t.trim()) return;
          if (!cur) { cur = { runs: [], indent }; paras.push(cur); }
          const cs = css(ch.parentElement);
          let text = cur.runs.length ? t : t.replace(/^\s+/, '');
          if (cur.gap && cur.runs.length) text = ' ' + text.replace(/^\s+/, '');
          cur.gap = false;
          cur.runs.push({ text, bold: +cs.fontWeight >= 600, color: hex(cs.color) || '1E293B', size: Math.round(parseFloat(cs.fontSize) * sc * 0.75 * 2) / 2 });
          return;
        }
        if (ch.nodeType !== 1) return;
        const cs = css(ch);
        if (cs.display === 'none' || cs.visibility === 'hidden' || ch.tagName === 'IMG' || ch.tagName === 'svg') return;
        if (isBlock(ch, ncs)) {
          cur = null;
          walk(ch, indent + (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.marginLeft) || 0), false);
          cur = null;
        } else {
          walk(ch, indent, isFlexRow(cs));
          if (isFlexRow(ncs) && cur) cur.gap = true;
        }
      });
    };
    walk(root, 0, false);
    return paras.filter((p) => p.runs.length).map((p, i, all) => p.runs.map((r, j) => ({
      text: (j === 0 && p.indent > 6 ? ' '.repeat(Math.round(p.indent / 4)) : '') + r.text,
      options: { bold: r.bold, color: r.color, fontSize: r.size, fontFace: FONT, breakLine: j === p.runs.length - 1 && i < all.length - 1 },
    }))).flat();
  }

  function border(cs, side, k) {
    const w = parseFloat(cs[`border${side}Width`]) || 0;
    if (!w || cs[`border${side}Style`] === 'none') return { type: 'none' };
    return { type: cs[`border${side}Style`] === 'dashed' ? 'dash' : 'solid', pt: Math.max(0.5, Math.round(w * k * 72 * 4) / 4), color: hex(cs[`border${side}Color`]) || 'CBD5E1' };
  }

  /* HTML 표 → 파워포인트 표 (칸 합치기·색·테두리·칸 너비·줄 높이 그대로) */
  function addTable(slide, tbl, origin, k) {
    const rows = [...tbl.rows];
    const taken = [], colW = [];
    const data = rows.map((tr, ri) => {
      taken[ri] ||= [];
      let c = 0;
      const trBg = hex(css(tr).backgroundColor);
      return [...tr.cells].map((td) => {
        while (taken[ri][c]) c++;
        const cs = css(td), r = td.getBoundingClientRect();
        for (let a = 0; a < td.rowSpan; a++) for (let b = 0; b < td.colSpan; b++) (taken[ri + a] ||= [])[c + b] = true;
        if (td.colSpan === 1 && colW[c] === undefined) colW[c] = r.width * k;
        c += td.colSpan;
        const fill = hex(cs.backgroundColor) || trBg;
        const runs = textRuns(td);
        return {
          text: runs.length ? runs : '',
          options: {
            rowspan: td.rowSpan > 1 ? td.rowSpan : undefined, colspan: td.colSpan > 1 ? td.colSpan : undefined,
            fill: fill ? { color: fill } : undefined,
            align: ({ center: 'center', right: 'right' })[cs.textAlign] || 'left',
            valign: cs.verticalAlign === 'middle' ? 'middle' : 'top',
            border: ['Top', 'Right', 'Bottom', 'Left'].map((s) => border(cs, s, k)),
            margin: ['Top', 'Right', 'Bottom', 'Left'].map((s) => Math.round((parseFloat(cs[`padding${s}`]) || 0) * scaleOf(td) * 0.75)),
            fontFace: FONT,
          },
        };
      });
    });
    const tr0 = tbl.getBoundingClientRect();
    const cols = Math.max(...taken.map((t) => t.length));
    const known = colW.filter((w) => w !== undefined).reduce((a, b) => a + b, 0);
    const missing = Array.from({ length: cols }, (_, i) => i).filter((i) => colW[i] === undefined);
    missing.forEach((i) => { colW[i] = Math.max(0.2, (tr0.width * k - known) / missing.length); });
    slide.addTable(data, {
      x: (tr0.left - origin.left) * k, y: (tr0.top - origin.top) * k, w: tr0.width * k,
      colW: colW.slice(0, cols), rowH: rows.map((tr) => tr.getBoundingClientRect().height * k),
      autoPage: false, fontFace: FONT,
    });
  }

  /* 표 밖의 글자(제목·주차·바닥글)와 밑줄 */
  function addLooseText(slide, page, origin, k, pr) {
    const els = [...page.querySelectorAll('*')].filter((el) => !el.closest('table'));
    els.forEach((el) => {
      const cs = css(el), r = el.getBoundingClientRect();
      const bw = parseFloat(cs.borderBottomWidth) || 0;
      // 색이 칠해진 상자·테두리 상자 (대시보드 카드, 막대 등) → 도형
      const bg = hex(cs.backgroundColor);
      const boxed = ['Top', 'Right', 'Bottom', 'Left'].every((s) => (parseFloat(cs[`border${s}Width`]) || 0) > 0 && cs[`border${s}Style`] !== 'none');
      if ((bg && bg !== 'FFFFFF') || boxed) {
        if (r.width > 1 && r.height > 1 && !el.classList.contains('pp-page')) {
          const radius = parseFloat(cs.borderTopLeftRadius) || 0;
          slide.addShape(radius > 2 ? 'roundRect' : 'rect', {
            x: (r.left - origin.left) * k, y: (r.top - origin.top) * k, w: r.width * k, h: r.height * k,
            fill: bg ? { color: bg } : { type: 'none' },
            line: boxed ? { color: hex(cs.borderTopColor) || 'CBD5E1', width: Math.max(0.5, (parseFloat(cs.borderTopWidth) || 1) * scaleOf(el) * 0.75) } : { type: 'none' },
            rectRadius: radius > 2 ? Math.min(0.5, (radius * k) / Math.min(r.width * k, r.height * k)) : undefined,
          });
        }
      } else if (bw && cs.borderBottomStyle !== 'none' && r.width > 20) {
        slide.addShape('line', { x: (r.left - origin.left) * k, y: (r.bottom - bw / 2 - origin.top) * k, w: r.width * k, h: 0,
          line: { color: hex(cs.borderBottomColor) || '1F4E8C', width: Math.max(0.5, bw * scaleOf(el) * 0.75) } });
      }
      if (!el.innerText || !el.innerText.trim()) return;
      const parentCs = el.parentElement ? css(el.parentElement) : null;
      if (!isBlock(el, null) && !(parentCs && isFlexRow(parentCs))) return;
      // 가장 안쪽 글자 덩어리만 (안에 다른 글자 덩어리가 있으면 그쪽에서 처리)
      const inner = [...el.children].some((c) => c.innerText && c.innerText.trim() && (isBlock(c, cs) || isFlexRow(cs)) && css(c).display !== 'none');
      if (inner) return;
      const runs = textRuns(el);
      if (!runs.length) return;
      const extra = 1.2; // 글꼴이 달라 줄이 바뀌지 않도록 폭 여유
      const atRight = pr.right - r.right < 60 && r.left - pr.left > pr.width / 2;
      slide.addText(runs, {
        x: Math.max(0, (r.left - origin.left) * k - (atRight ? extra : 0)), y: (r.top - origin.top) * k,
        w: r.width * k + extra, h: Math.max(0.2, r.height * k), margin: 0, valign: 'top',
        align: atRight ? 'right' : (cs.textAlign === 'center' ? 'center' : 'left'), fontFace: FONT,
      });
    });
  }

  async function imageData(src) {
    try {
      const b = await (await fetch(src, { mode: 'cors' })).blob();
      return await new Promise((ok) => { const fr = new FileReader(); fr.onload = () => ok(fr.result); fr.onerror = () => ok(null); fr.readAsDataURL(b); });
    } catch (e) { return null; }
  }

  async function pptx(pageEls, title) {
    await load('pptx');
    await atFullSize(pageEls, async () => {
      const p = new window.PptxGenJS();
      p.defineLayout({ name: 'A4L', width: PAGE_W_IN, height: PAGE_H_IN });
      p.layout = 'A4L';
      p.title = title || '';
      p.company = '대교디앤에스';
      for (const page of pageEls) {
        const slide = p.addSlide();
        const pr = page.getBoundingClientRect();
        const k = PAGE_W_IN / pr.width; // 화면 px → 인치
        addLooseText(slide, page, pr, k, pr);
        page.querySelectorAll('table').forEach((t) => addTable(slide, t, pr, k));
        for (const img of page.querySelectorAll('img')) {
          const r = img.getBoundingClientRect();
          if (!img.complete || !r.width || !img.currentSrc) continue;
          const data = await imageData(img.currentSrc);
          if (data) slide.addImage({ data, x: (r.left - pr.left) * k, y: (r.top - pr.top) * k, w: r.width * k, h: r.height * k });
        }
      }
      await p.writeFile({ fileName: `${fileName(title)}.pptx` });
    });
  }

  window.AXExport = { pdf, pptx };
})();
