/*
 * 전체화면 보기 — 회의·리포트 다섯 화면이 함께 씁니다. (React 다음에 불러옵니다)
 * 왼쪽 연도·주차 영역과 머리글을 숨기고, 본문을 화면 폭에 꽉 채워 크게 보여 줍니다.
 *
 *   const full = AXFullView.use();        // App 안에서 한 번
 *   full.on                               → 전체화면 보기 중인지
 *   full.mainStyle                        → <main style={...}> 에 넣는 확대 비율
 *   <AXFullView.Tab full={full} />        → 켜기/끄기 탭과 글자 크기 조절
 *
 * 왼쪽 영역은 지우지 않고 숨기기만 하므로, 작성 중이던 내용은 그대로 남습니다.
 */
(function () {
  const { useState, useEffect, useRef } = React;
  const h = React.createElement;
  const KEY = 'ax-full-zoom';
  const STEPS = [1, 1.1, 1.25, 1.4, 1.6, 1.8];

  const savedZoom = () => {
    try { const v = Number(localStorage.getItem(KEY)); if (STEPS.includes(v)) return v; } catch (_) { /* 저장소를 못 쓰면 기본값 */ }
    return window.innerWidth >= 1024 ? 1.25 : 1;
  };
  const quiet = (run) => { try { const p = run(); if (p && p.catch) p.catch(() => {}); } catch (_) { /* 브라우저가 막으면 화면 배치만 바꿉니다 */ } };

  function useFullView() {
    const [on, setOn] = useState(false);
    const [zoom, setZoomState] = useState(savedZoom);
    const keep = useRef(0); // 파일 선택·인쇄 창 때문에 브라우저가 전체화면을 푼 경우에는 배치를 유지

    const open = () => {
      setOn(true);
      window.scrollTo(0, 0);
      const el = document.documentElement;
      if (el.requestFullscreen && !document.fullscreenElement) quiet(() => el.requestFullscreen());
    };
    const close = () => {
      setOn(false);
      if (document.fullscreenElement) quiet(() => document.exitFullscreen());
    };
    const setZoom = (z) => { setZoomState(z); try { localStorage.setItem(KEY, String(z)); } catch (_) { /* 무시 */ } };

    useEffect(() => {
      if (!on) return;
      const onChange = () => { if (!document.fullscreenElement && Date.now() > keep.current) setOn(false); };
      const hold = () => { keep.current = Date.now() + 1500; };
      const onClick = (e) => { if (e.target.matches && e.target.matches('input[type=file]')) hold(); };
      // 브라우저 전체화면이 아닐 때의 Esc. 글을 쓰는 중이거나 다른 창이 떠 있으면 그쪽이 먼저입니다.
      const onKey = (e) => {
        if (e.key !== 'Escape' || document.fullscreenElement) return;
        if (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName || '') || e.target.isContentEditable) return;
        if (document.querySelector('.fixed.inset-0, #pp-root, .axmi-lb')) return;
        setOn(false);
      };
      document.addEventListener('fullscreenchange', onChange);
      document.addEventListener('click', onClick, true);
      document.addEventListener('keydown', onKey, true);
      window.addEventListener('beforeprint', hold);
      return () => {
        document.removeEventListener('fullscreenchange', onChange);
        document.removeEventListener('click', onClick, true);
        document.removeEventListener('keydown', onKey, true);
        window.removeEventListener('beforeprint', hold);
      };
    }, [on]);

    return { on, open, close, zoom, setZoom, mainStyle: on && zoom !== 1 ? { zoom } : undefined };
  }

  function TabIcon({ name }) {
    const C = (window.LucideReact || {})[name];
    return C ? h(C, { 'aria-hidden': true, className: 'h-4 w-4' }) : null;
  }

  function Tab({ full }) {
    const i = STEPS.indexOf(full.zoom);
    const step = (d, label, sign) => h('button', {
      type: 'button', 'aria-label': label, title: label, disabled: !STEPS[i + d], onClick: () => full.setZoom(STEPS[i + d]),
      className: 'h-8 w-8 rounded-lg text-base font-bold text-slate-600 hover:bg-white disabled:opacity-30',
    }, sign);
    return h(React.Fragment, null,
      h('button', {
        type: 'button', 'aria-pressed': full.on, onClick: full.on ? full.close : full.open,
        title: full.on ? '원래 화면으로 돌아가기 (Esc)' : '왼쪽 연도·주차를 숨기고 내용을 크게 봅니다',
        className: `inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg px-3.5 py-2 text-sm font-semibold transition ${full.on ? 'bg-navy-700 text-white hover:bg-navy-800' : 'text-slate-500 hover:text-slate-700'}`,
      }, h(TabIcon, { name: full.on ? 'Minimize2' : 'Maximize2' }), full.on ? '전체화면 끄기' : '전체화면 보기'),
      full.on && h('span', { className: 'ml-1 inline-flex items-center gap-0.5 border-l border-slate-300 pl-1.5' },
        step(-1, '글자 작게', '−'),
        h('span', { className: 'w-11 text-center text-xs font-semibold tabular-nums text-slate-600' }, `${Math.round(full.zoom * 100)}%`),
        step(1, '글자 크게', '+')));
  }

  window.AXFullView = { use: useFullView, Tab };
})();
