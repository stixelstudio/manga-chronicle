/* Reader: streams parts of one PDF into memory, draws only nearby pages, and never keeps manga on the device. */
(function () {
  const { h, icon, toast, confirmBox } = MCUI, S = MCState, R = MCRules, { call, store } = MCApi;
  const CH = 65536, BIG = 1048576, lib = import(new URL('pdfjs/pdf.min.mjs', document.baseURI)).then(p => { p.GlobalWorkerOptions.workerSrc = new URL('pdfjs/pdf.worker.min.mjs', document.baseURI).href; return p; });
  const bytes = s => { const b = atob(s), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; };
  const quiet = matchMedia('(prefers-reduced-motion: reduce)');

  /* ---- One open file. Every trip to the server takes seconds whatever its size, so the whole file is asked for at once in
     a few large parts side by side. It lives in memory only and is dropped with the file. ---- */
  const HEAD = 24 * CH, PART = 40 * CH, tailOf = n => n > HEAD ? Math.max(HEAD, Math.floor((n - 196608) / CH) * CH) : n;
  class Doc {
    constructor(it, light) { this.id = it.id; this.ac = new AbortController(); this.want = []; this.live = 0; this.loaded = 0; this.fly = []; this.light = light; if (it.size) this.room(it.size); this.ready = this.start(); this.ready.catch(() => { }); }
    get direct() { return S.server && S.server !== '7.1.0'; } // 7.1.0 needs a pass from "open" before it sends parts
    room(n) { if (this.size === n) return; this.size = n; this.buf = new Uint8Array(n); this.got = new Uint8Array(Math.ceil(n / CH)); }
    ask(r) { return call('media', { id: this.id, pass: this.pass, r }, { signal: this.ac.signal }); }
    async start() {
      if (!this.light && this.direct && this.size) this.stream();
      const [p, o] = await Promise.all([lib, call('open', { id: this.id }, { signal: this.ac.signal })]); this.pass = o.pass; this.room(o.size); o.parts.forEach(x => this.put(x.a, bytes(x.d))); if (!this.light) this.stream();
      if (this.size <= HEAD) this.task = p.getDocument({ data: this.buf.slice(), isEvalSupported: false });
      else {
        const tr = new p.PDFDataRangeTransport(this.size, this.buf.slice(0, HEAD)); tr.requestDataRange = (a, b) => this.range(a, b).then(d => tr.onDataRange(a, d), e => { this.err = e; this.onerror?.(e); });
        this.task = p.getDocument({ range: tr, rangeChunkSize: CH, disableAutoFetch: true, disableStream: true, isEvalSupported: false });
      }
      this.pdf = await this.task.promise; this.n = this.pdf.numPages; return this;
    }
    put(a, d) { if (this.closed) return; this.buf.set(d, a); this.loaded += d.length; const e = a + d.length; for (let c = a / CH; c * CH < e; c++) this.got[c] = 1; }
    has(a, b) { for (let c = Math.floor(a / CH); c * CH < b; c++) if (!this.got[c]) return false; return true; }
    /* Very large files are read in pieces as needed instead of being held whole. */
    stream() {
      this.light = false; if (this.streaming || this.size > 80 * 1048576) return; this.streaming = true; const l = []; for (let a = HEAD; a < tailOf(this.size); a += PART) l.push([a, Math.min(a + PART, tailOf(this.size))]);
      const next = () => { const x = l.shift(); if (!x || this.closed) return; if (this.has(x[0], x[1])) return next(); const f = { a: x[0], b: x[1] }; this.fly.push(f); f.p = this.ask([x]).then(d => this.put(x[0], bytes(d[0])), () => { }).finally(() => { this.fly.splice(this.fly.indexOf(f), 1); next(); }); }; for (let k = 0; k < 8; k++) next();
    }
    async range(a, b) {
      b = Math.min(b, this.size); for (let k = 0; !this.has(a, b); k++) {
        if (k > 3) throw new MCApi.ApiError('net', 'Connection lost. Check your internet and retry.'); const wait = this.fly.filter(f => f.a < b && f.b > a).map(f => f.p); let run = null; const gaps = [];
        for (let c = Math.floor(a / CH); c * CH < b; c++) { const x = c * CH, y = Math.min(x + CH, this.size); if (this.got[c] || this.fly.some(f => f.a <= x && f.b >= y)) { run = null; continue; } if (run && y - run[0] <= BIG) run[1] = y; else gaps.push(run = [x, y]); }
        gaps.forEach(g => wait.push(new Promise((ok, no) => this.want.push([...g, ok, no])))); if (gaps.length && !this.timer) this.timer = setTimeout(() => { this.timer = 0; this.pump(); }, 12); await Promise.all(wait); if (this.closed) throw new DOMException('closed', 'AbortError');
      } return this.buf.slice(a, b);
    }
    /* PDF.js may ask for many small pieces at once, often one per page. They travel together. */
    pump() {
      while (this.live < 4 && this.want.length) {
        const run = []; let size = 0; while (this.want.length && run.length < 40 && (!run.length || size + this.want[0][1] - this.want[0][0] <= 2 * BIG)) { const w = this.want.shift(); size += w[1] - w[0]; run.push(w); }
        this.live++; this.ask(run.map(w => [w[0], w[1]])).then(d => run.forEach((w, k) => { this.put(w[0], bytes(d[k])); w[2](); }), e => run.forEach(w => w[3](e))).finally(() => { this.live--; this.pump(); });
      }
    }
    close() { this.closed = true; this.ac.abort(); this.want.forEach(x => x[3](new DOMException('closed', 'AbortError'))); this.want = []; this.buf = null; try { this.task?.destroy().catch(() => { }); } catch { } }
  }

  let V = null, ahead = null; // the open view, and at most one next file prepared in memory
  const PREF = () => ({ mode: 'auto', fit: 'page', ...store.get('view', {}) }), savePref = o => store.set('view', { ...PREF(), ...o });

  function openReader(it, o = {}) {
    closeReader(true); const root = h('div', { class: 'rd', role: 'dialog', 'aria-label': 'Reader', tabindex: '-1' }); document.body.append(root); document.documentElement.classList.add('reading');
    V = { it, root, cur: 0, sheets: new Map(), pages: new Map(), sizes: [], drag: 0, z: 1, x: 0, y: 0, secs: 0, act: Date.now(), seen: {}, o };
    build(); V.tick = setInterval(tick, 1000); V.ro = new ResizeObserver(() => { clearTimeout(V.rt); V.rt = setTimeout(() => V?.doc?.pdf && relayout(), 120); }); V.ro.observe(root); root.focus(); load(); return V;
  }
  function closeReader(keep) {
    if (!V) return; const v = V; note(true); V = null; clearInterval(v.tick); clearTimeout(v.dw); v.ro.disconnect(); v.vio?.disconnect(); v.doc?.close(); v.pages.forEach(drop); v.root.remove(); if (!keep) document.documentElement.classList.remove('reading'); S.flush();
  }
  const drop = p => { p.task?.cancel(); if (p.cv) { p.cv.width = p.cv.height = 0; } p.cv = null; };

  async function load() {
    const v = V, it = v.it; v.msg.replaceChildren(h('div', { class: 'rd-wait' }, h('i', { class: 'spin' }), h('p', {}, 'Opening ' + it.label))); v.msg.hidden = false;
    v.doc = ahead && ahead.id === it.id && !ahead.failed ? ahead : new Doc(it); if (v.doc === ahead && ahead.size && ahead.direct) ahead.stream(); v.doc.light = false; if (ahead && ahead !== v.doc) ahead.close(); clearTimeout(MCApp.warmT); ahead = null;
    v.doc.onerror = e => { if (V === v && e.name !== 'AbortError') fail(e); };
    try { await v.doc.ready; if (V !== v) return; if (v.doc.err) throw v.doc.err; const pg = await v.doc.pdf.getPage(1); if (V !== v) return; const b = pg.getViewport({ scale: 1 }); v.sizes = Array.from({ length: v.doc.n }, () => null); v.base = b.width / b.height; v.sizes[0] = v.base; }
    catch (e) { if (V === v && e.name !== 'AbortError') fail(e); return; }
    v.msg.hidden = true; const p = S.prog(it.id), start = v.o.page || (p && !p.d && p.p > 1 ? Math.min(p.p, v.doc.n) : 1); v.page = start; layout(); show(start); v.sl.max = v.doc.n; if (!store.get('hint')) { store.set('hint', 1); v.root.classList.add('bars'); } bars(true); clearTimeout(v.bt); v.bt = setTimeout(() => bars(false), 2600);
  }
  function fail(e) {
    const v = V, lock = e.name === 'PasswordException', bad = lock || e.name === 'InvalidPDFException' || e.c === 'pdf', gone = e.c === 'missing' || e.c === 'denied', nx = S.next(v.it); v.doc.err = null; v.msg.hidden = false; bars(true);
    v.msg.replaceChildren(h('div', { class: 'rd-err' }, h('h2', {}, lock ? 'This PDF has a password' : bad ? 'This file cannot be read' : gone ? 'Not available right now' : e.c === 'net' ? 'Connection lost' : 'The page did not load'), h('p', {}, lock ? 'The file was locked by whoever made it, so it cannot be shown here. Replace it in Google Drive with an unlocked copy you are allowed to use.' : bad ? 'The PDF looks damaged. The original file was not changed.' : e.c ? e.message : 'Try again. Your place is saved.'),
      h('div', { class: 'row' }, h('button', { class: 'btn pri', onclick: () => { const pg = v.page; v.doc.close(); v.pages.forEach(drop); v.pages.clear(); clearSheets(); v.o = { page: pg }; load(); } }, 'Retry'), (bad || gone) && nx && h('button', { class: 'btn', onclick: () => go(nx) }, 'Open ' + nx.label), h('button', { class: 'btn', onclick: () => MCApp.leaveReader() }, 'Close'))));
  }

  /* ---- Frame ---- */
  function build() {
    const v = V, it = v.it, s = S.by.s[it.s], b = (n, l, f, x = {}) => h('button', { class: 'rb', 'aria-label': l, title: l, onclick: f, ...x }, icon(n));
    v.stage = h('div', { class: 'rd-stage' }); v.msg = h('div', { class: 'rd-msg' }); v.num = h('output', { class: 'rd-num' }); v.pc = h('span', { class: 'rd-pc' });
    v.sl = h('input', { type: 'range', min: 1, max: 1, value: 1, 'aria-label': 'Page', oninput: () => { v.num.textContent = v.sl.value + ' / ' + v.doc.n; }, onchange: () => show(+v.sl.value) }); v.line = h('i', { class: 'rd-line' });
    v.top = h('header', { class: 'rd-top' }, b('back', 'Close reader', () => MCApp.leaveReader()), h('div', { class: 'rd-ti' }, h('b', {}, it.kind === 'title' ? it.label : s.title), h('span', {}, it.kind === 'title' ? s.title : it.label + (it.sub ? ' · ' + it.sub : ''))), b('minus', 'Zoom out', () => zoom(v.z / 1.4)), b('plus', 'Zoom in', () => zoom(v.z * 1.4)), b('tune', 'Reading options', options, { 'aria-haspopup': 'true' }));
    v.bot = h('footer', { class: 'rd-bot' }, b('prev', 'Previous ' + S.unit([it]), () => { const p = S.next(it, -1); p ? go(p) : toast('This is the first one'); }), h('div', { class: 'rd-sl' }, v.sl, h('div', { class: 'rd-nums' }, v.num, v.pc)), b('next', 'Next ' + S.unit([it]), () => { const n = S.next(it); n ? go(n) : toast('This is the latest one'); }));
    v.root.append(v.stage, v.msg, v.line, v.top, v.bot); gestures(); v.sync = () => { v.pc.classList.toggle('late', S.sync !== 'ok'); num(); };
  }
  const bars = on => { if (!V) return; clearTimeout(V.bt); V.root.classList.toggle('bars', on); };
  const dir = () => S.me.prefs['d' + V.it.s] === 'rtl' ? -1 : 1;
  function num() { const v = V; if (!v?.doc?.n) return; const p = S.prog(v.it.id), end = v.cur >= v.sp?.length; v.num.textContent = (!v.vert && !end && v.sp[v.cur].length > 1 ? v.sp[v.cur].join('–') : v.page) + ' / ' + v.doc.n; v.pc.textContent = (S.sync === 'ok' ? '' : 'Waiting to sync · ') + (p?.d ? 'Finished' : R.itemPct(p) + ' read'); v.sl.value = v.page; v.sl.setAttribute('aria-valuetext', 'Page ' + v.page + ' of ' + v.doc.n); v.sl.style.setProperty('--f', (v.doc.n > 1 ? (v.page - 1) / (v.doc.n - 1) * 100 : 100) + '%'); v.sl.classList.toggle('rtl', dir() < 0); v.line.style.width = (end ? 100 : v.page / v.doc.n * 100) + '%'; }

  function options() {
    const v = V, old = v.root.querySelector('.rd-opt'); if (old) return old.remove(); const P = PREF(), seg = (label, now, list, f) => h('fieldset', { class: 'seg' }, h('legend', {}, label), h('div', {}, list.map(([k, t]) => h('button', { 'aria-pressed': String(k === now), onclick: () => { f(k); box.remove(); options(); } }, t))));
    const box = h('div', { class: 'rd-opt' }, seg('Page turn', dir() < 0 ? 'rtl' : 'ltr', [['ltr', 'Left to right'], ['rtl', 'Right to left']], k => { S.pref('d' + v.it.s, k); relayout(); }), seg('Layout', P.mode, [['auto', 'Auto'], ['single', 'Single'], ['double', 'Double'], ['vertical', 'Scroll']], k => { savePref({ mode: k }); relayout(); }), P.mode !== 'vertical' && seg('Fit', P.fit, [['page', 'Whole page'], ['width', 'Width']], k => { savePref({ fit: k }); relayout(); }), h('p', { class: 'hint' }, 'Tap the middle of the page to show or hide the controls. Page turn is saved for this series on all your devices.')); v.root.append(box);
  }

  /* ---- Spreads: page 1 alone, a wide page alone, an odd last page alone ---- */
  function layout() {
    const v = V, P = PREF(), r = v.root.getBoundingClientRect(); v.vert = P.mode === 'vertical'; const two = P.mode === 'double' || (P.mode === 'auto' && r.width > r.height * 1.05 && r.width >= 820 && v.base < 1); v.fitw = P.fit === 'width' && !v.vert; v.two = two; const sp = v.sp = [];
    for (let i = 1; i <= v.doc.n; i++) { if (two && i > 1 && i < v.doc.n && !(v.sizes[i - 1] > 1) && !(v.sizes[i] > 1)) { sp.push([i, i + 1]); i++; } else sp.push([i]); } v.root.classList.toggle('vert', v.vert); v.root.classList.toggle('fitw', v.fitw);
  }
  const at = p => Math.max(0, V.sp.findIndex(s => s.includes(p)));
  function clearSheets() { V.sheets.forEach(s => s.remove()); V.sheets.clear(); V.vio?.disconnect(); V.vio = null; V.stage.replaceChildren(); }
  function relayout() { const p = V.page, end = V.cur >= V.sp.length && !V.vert; V.pages.forEach(drop); V.pages.clear(); clearSheets(); layout(); reset(); if (end) turn(V.sp.length, false); else show(p); }
  function show(p) { if (V.vert) return vertical(p); V.goal = p; turn(at(p), false); }

  function turn(k, move = true) {
    const v = V; if (!v.sp || v.vert) return; if (k < 0) { v.drag = 0; place(true); return; } if (k > v.sp.length) { const n = S.next(v.it); if (n && R.state(S.prog(v.it.id)) === 'done') return go(n); v.drag = 0; place(true); return; }
    reset(); const from = v.cur; v.cur = k; v.drag = 0; for (const i of [k, k + 1, k - 1]) if (i >= 0 && i <= v.sp.length) sheet(i); for (const [i, el] of v.sheets) if (Math.abs(i - k) > 1 && i !== from) { el.remove(); v.sheets.delete(i); }
    place(move && !quiet.matches); if (k < v.sp.length) { v.page = v.sp[k].includes(v.goal) ? v.goal : v.sp[k][0]; v.goal = 0; paint(k); dwell(v.sp[k]); if (k >= v.sp.length / 2 - 1) prepare(); } else { finishCard(v.sheets.get(k)); note(true); bars(false); } num();
  }
  function place(anim) { const v = V, d = dir(); for (const [i, el] of v.sheets) { el.classList.toggle('mv', !!anim); el.style.transform = `translate3d(calc(${(i - v.cur) * d * 100}% + ${v.drag}px),0,0)`; el.inert = i !== v.cur; } }
  function sheet(i) {
    const v = V; if (v.sheets.has(i)) return; const el = h('div', { class: 'sheet' + (i === v.sp.length ? ' end' : '') }); if (i < v.sp.length) { const pan = h('div', { class: 'pan' + (dir() < 0 ? ' rev' : '') }); v.sp[i].forEach(p => pan.append(h('div', { class: 'pg', 'data-p': p }, h('i', { class: 'spin' })))); el.append(pan); } v.sheets.set(i, el); v.stage.append(el); box(i);
  }
  /* Page boxes are sized before drawing, so nothing jumps. */
  function box(i) { const v = V, el = v.sheets.get(i); if (!el || i >= v.sp.length) return; const r = v.stage.getBoundingClientRect(), a = v.sp[i].map(p => v.sizes[p - 1] || v.base), sum = a.reduce((x, y) => x + y, 0), H = v.fitw ? r.width / sum : Math.min(r.height, r.width / sum); v.sp[i].forEach((p, k) => { const e = el.querySelector(`[data-p="${p}"]`); e.style.width = H * a[k] + 'px'; e.style.height = H + 'px'; }); }
  async function paint(k) {
    const v = V, near = [k, k + 1, k - 1, k + 2].filter(i => v.sp[i]), keep = new Set(near.flatMap(i => v.sp[i])); for (const [p, x] of v.pages) if (!keep.has(p)) { drop(x); v.pages.delete(p); }
    for (const i of near) for (const p of v.sp[i]) { try { await draw(p, 1); } catch (e) { if (V !== v) return; if (e.name === 'RenderingCancelledException' || e.name === 'AbortError') continue; if (i === k) fail(e); return; } if (V !== v || v.cur !== k || v.vert) return; mount(p); }
  }
  function mount(p) { const v = V, x = v.pages.get(p), i = at(p), el = v.vert ? v.stage.querySelector(`[data-p="${p}"]`) : v.sheets.get(i)?.querySelector(`[data-p="${p}"]`); if (el && x?.cv && el.firstChild !== x.cv) el.replaceChildren(x.cv); }
  function draw(p, q) {
    const v = V; let x = v.pages.get(p); if (!x) v.pages.set(p, x = {}); if (x.q >= q && x.done) return x.done; x.task?.cancel(); x.q = q;
    return x.done = (async () => {
      const pg = await v.doc.pdf.getPage(p); if (V !== v || v.pages.get(p) !== x) throw new DOMException('', 'AbortError'); const b = pg.getViewport({ scale: 1 }), a = b.width / b.height;
      if (!v.sizes[p - 1]) { v.sizes[p - 1] = a; if (Math.abs(a - v.base) > .01) { if (v.two && a > 1 && v.sp[at(p)].length > 1) { queueMicrotask(() => V === v && relayout()); throw new DOMException('', 'AbortError'); } v.vert ? sizeV(p) : box(at(p)); } }
      const r = v.stage.getBoundingClientRect(), n = v.two && !(a > 1) ? 2 : 1, W = v.vert ? Math.min(r.width, 900) : v.fitw ? r.width / n : Math.min(r.height * a, r.width / n), dpr = Math.min(devicePixelRatio || 1, 2.5) * q; let sc = W * dpr / b.width; sc = Math.min(sc, Math.sqrt(6e6 / (b.width * b.height)));
      const vp = pg.getViewport({ scale: sc }), cv = document.createElement('canvas'); cv.width = Math.round(vp.width); cv.height = Math.round(vp.height); cv.setAttribute('role', 'img'); cv.setAttribute('aria-label', 'Page ' + p);
      x.task = pg.render({ canvasContext: cv.getContext('2d', { alpha: false }), viewport: vp }); await x.task.promise; x.task = null; const old = x.cv; x.cv = cv; if (old) setTimeout(() => { old.width = 0; }, 0); pg.cleanup(); return cv;
    })();
  }

  /* ---- Scroll layout ---- */
  function sizeV(p) { const e = V.stage.querySelector(`[data-p="${p}"]`); if (e) e.style.aspectRatio = V.sizes[p - 1] || V.base; }
  function vertical(p) {
    const v = V; if (!v.vio) {
      clearSheets(); const col = h('div', { class: 'col', style: { '--z': v.z } }); v.sizes.forEach((a, k) => col.append(h('div', { class: 'pg', 'data-p': k + 1, style: { aspectRatio: String(a || v.base) } }, h('i', { class: 'spin' })))); const end = h('div', { class: 'vend' }); col.append(end); v.stage.append(col); finishCard(end);
      v.vio = new IntersectionObserver(es => { for (const e of es) { const q = +e.target.dataset.p; if (e.isIntersecting) draw(q, 1).then(() => V === v && mount(q), x => { if (V === v && !/Cancel|Abort/.test(x.name)) fail(x); }); else { const x = v.pages.get(q); if (x) { drop(x); v.pages.delete(q); e.target.replaceChildren(h('i', { class: 'spin' })); } } } }, { root: v.stage, rootMargin: '120% 0px' }); col.querySelectorAll('.pg').forEach(e => v.vio.observe(e));
      v.stage.onscroll = () => { if (V !== v || !v.vert) return; v.act = Date.now(); const m = v.stage.getBoundingClientRect(), e = document.elementsFromPoint(m.left + m.width / 2, m.top + m.height / 2).find(x => x.dataset?.p); if (e && +e.dataset.p !== v.page) { v.page = +e.dataset.p; num(); dwell([v.page]); if (v.page >= v.doc.n / 2) prepare(); } if (v.stage.scrollTop + v.stage.clientHeight > v.stage.scrollHeight - 80) finishCard(end); };
    }
    v.page = p; const e = v.stage.querySelector(`[data-p="${p}"]`); v.stage.scrollTop = p === 1 ? 0 : e.offsetTop; num(); dwell([p]);
  }

  /* ---- Progress: a page counts only after it was drawn and looked at ---- */
  function dwell(pp) {
    const v = V; clearTimeout(v.dw); const need = 700, step = () => { if (V !== v) return; const on = v.vert ? v.page === pp[0] : v.sp[v.cur] === pp; if (!on) return; if (document.hidden || !pp.every(p => v.pages.get(p)?.cv)) { v.dw = setTimeout(step, 300); return; } pp.forEach(p => v.seen[p] = 1); note(false); num(); }; v.dw = setTimeout(step, need);
  }
  function note(now) { const v = V; if (!v?.doc?.n) return; const pages = Object.keys(v.seen).join(','); if (!pages && !v.secs) return; if (!pages && !S.prog(v.it.id)) return; v.seen = {}; const s = v.secs; v.secs = 0; const r = S.event(v.it.id, { p: v.page, n: v.doc.n, v: pages, s }, now); if (r.finished) finished(); }
  function tick() { if (V && !document.hidden && V.doc?.n && Date.now() - V.act < 60000) V.secs++; }
  function finished() { const v = V, it = v.it, vol = it.v && S.by.v[it.v]; S.flush(); if (vol && vol.kind === 'volume') { const t = S.T.v[it.v]; if (t.d === t.n) v.vol = vol; } }
  function prepare() { const n = S.next(V.it); if (n) warm(n); }
  /* Gets one likely file ready: the next chapter while reading, or the one behind Continue on the home page. */
  function warm(it) { if (ahead?.id === it.id || (V && V.it === it) || navigator.connection?.saveData) return; ahead?.close(); const d = ahead = new Doc(it, it.size > 15 * 1048576); d.ready.catch(() => { d.failed = true; }); }

  function finishCard(el) {
    const v = V, it = v.it, n = S.next(it), p = S.prog(it.id), done = !!p?.d, gap = n ? S.skipped(it, n) : [], vol = it.v && S.by.v[it.v], ser = S.by.s[it.s], g = vol && vol.kind !== 'group' ? ['v', vol.id, vol.title] : ['s', ser.id, ser.title], t = S.T[g[0]][g[1]], u = S.unit([it]);
    const fin = () => { if (!S.prog(it.id)?.d) { S.event(it.id, { k: 'done', n: v.doc.n, p: v.doc.n, by: 'finish' }, true); finished(); } };
    el.replaceChildren(h('div', { class: 'fin' }, v.vol && h('p', { class: 'gold' }, icon('badge'), v.vol.title + ' completed'), h('h2', {}, done ? it.label + ' finished' : 'End of ' + it.label),
      h('p', { class: 'mut' }, done ? '' : 'You viewed ' + R.covCount(p?.c, v.doc.n) + ' of ' + v.doc.n + ' pages.'), h('div', { class: 'fin-bar' }, MCUI.bar(t.d, t.n), h('span', {}, g[2] + ' · ' + t.d + ' of ' + t.n + ' · ' + R.pct(t.d, t.n))),
      gap.length > 0 && h('p', { class: 'note' }, (u === 'volume' ? 'Volume ' : 'Chapter ') + (gap.length > 4 ? gap[0] + ' to ' + gap[gap.length - 1] : gap.join(', ')) + ' not in your library.'),
      n ? h('button', { class: 'btn pri big', onclick: () => { fin(); go(n); } }, (done ? 'Read ' : 'Finish and read ') + n.label) : h('p', { class: 'note' }, ser.status === 'ongoing' ? 'You are at the latest chapter available.' : 'This is the last one in ' + ser.title + '.'),
      h('div', { class: 'row' }, !done && !n && h('button', { class: 'btn pri', onclick: () => { fin(); finishCard(el); } }, 'Finish'), h('button', { class: 'btn', onclick: () => { fin(); MCApp.leaveReader(); } }, done ? 'Close' : 'Finish and close'), h('button', { class: 'btn', onclick: () => show(1) }, 'Read again'))));
    if (v.vol && !v.cheered && S.me.prefs.cheer !== 'off') { v.cheered = 1; MCUI.confetti(v.root); }
  }
  const go = it => MCApp.read(it.id, true);

  /* ---- Zoom, touch, mouse, keyboard ---- */
  const cur = () => V.sheets.get(V.cur)?.querySelector('.pan');
  function reset() { V.z = 1; V.x = V.y = 0; const c = V.sheets.size && cur(); if (c) c.style.transform = ''; V.root.classList.remove('zoomed'); }
  function zoom(z, ox, oy) {
    const v = V; z = Math.max(1, Math.min(5, z)); if (v.vert) { v.z = Math.min(z, 2.5); const c = v.stage.querySelector('.col'), k = v.stage.scrollTop / v.stage.scrollHeight; c.style.setProperty('--z', v.z); v.stage.scrollTop = k * v.stage.scrollHeight; return; } const c = cur(); if (!c || z < 1.03) return reset(); const r = v.stage.getBoundingClientRect(), X = (ox ?? r.width / 2) - r.width / 2, Y = (oy ?? r.height / 2) - r.height / 2; v.x = X - (X - v.x) * z / v.z; v.y = Y - (Y - v.y) * z / v.z; v.z = z; v.root.classList.add('zoomed'); pan(); clearTimeout(v.zt); v.zt = setTimeout(() => { if (V !== v || v.z < 1.4 || !v.sp[v.cur]) return; v.sp[v.cur].forEach(p => draw(p, 2).then(() => V === v && mount(p), () => { })); }, 260);
  }
  function pan() { const v = V, c = cur(), r = v.stage.getBoundingClientRect(), mx = Math.max(0, (c.offsetWidth * v.z - r.width) / 2), my = Math.max(0, (c.offsetHeight * v.z - r.height) / 2); v.x = Math.max(-mx, Math.min(mx, v.x)); v.y = Math.max(-my, Math.min(my, v.y)); c.style.transform = `translate(${v.x}px,${v.y}px) scale(${v.z})`; }
  function tap(x, y) {
    const v = V, w = v.root.clientWidth, o = v.root.querySelector('.rd-opt'); if (o) return o.remove(); if (v.cur >= (v.sp?.length ?? 1e9) && !v.vert) return; if (v.vert || v.z > 1 || (x > w * .3 && x < w * .7)) return bars(!v.root.classList.contains('bars')); bars(false); turn(v.cur + (x > w / 2 ? 1 : -1) * dir());
  }
  function gestures() {
    const v = V, st = v.stage, P = new Map(); let g = null, last = 0, lt = null;
    st.addEventListener('pointerdown', e => { if (e.button || e.target.closest('button,a')) return; v.act = Date.now(); P.set(e.pointerId, e); if (P.size === 2 && !v.vert) { const [a, b] = [...P.values()]; v.drag = 0; place(false); g = { pinch: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY), z: v.z }; } else if (P.size === 1) g = { x: e.clientX, y: e.clientY, px: v.x, py: v.y, t: Date.now(), touch: e.pointerType !== 'mouse' }; });
    st.addEventListener('pointermove', e => {
      if (!P.has(e.pointerId) || !g) return; P.set(e.pointerId, e); if (g.pinch) { const [a, b] = [...P.values()]; if (!b) return; const r = st.getBoundingClientRect(); return zoom(g.z * Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) / g.pinch, (a.clientX + b.clientX) / 2 - r.left, (a.clientY + b.clientY) / 2 - r.top); }
      const dx = e.clientX - g.x, dy = e.clientY - g.y; if (!g.go && Math.hypot(dx, dy) > 8) { g.go = v.z > 1 ? 'pan' : !v.vert && Math.abs(dx) > Math.abs(dy) ? 'swipe' : 'no'; if (g.go !== 'no') try { st.setPointerCapture(e.pointerId); } catch { } } if (g.go === 'pan') { v.x = g.px + dx; v.y = g.py + dy; pan(); } else if (g.go === 'swipe') { const k = v.cur - Math.sign(dx) * dir(), stop = k < 0 || k > v.sp.length; v.drag = stop ? dx / 4 : dx; place(false); }
    });
    const up = e => {
      if (!P.delete(e.pointerId) || !g) return; if (g.pinch) { if (!P.size) g = null; return; } const G = g, dx = e.clientX - G.x; g = null; if (e.type === 'pointercancel') { v.drag = 0; if (!v.vert) place(true); return; }
      if (G.go === 'swipe') { const fast = Math.abs(dx) / (Date.now() - G.t) > .4, far = Math.abs(dx) > st.clientWidth * .22; if ((fast && Math.abs(dx) > 30) || far) turn(v.cur - Math.sign(dx) * dir()); else { v.drag = 0; place(true); } return; } if (G.go || Date.now() - G.t > 600) return;
      const x = e.clientX, y = e.clientY, w = v.root.clientWidth, mid = x > w * .3 && x < w * .7, now = Date.now(); if (v.vert || !(mid || v.z > 1)) return tap(x, y); if (now - last < 300) { clearTimeout(lt); last = 0; const r = st.getBoundingClientRect(); return v.z > 1 ? reset() : zoom(2.4, x - r.left, y - r.top); } last = now; lt = setTimeout(() => V === v && tap(x, y), 300); // the middle waits for a possible double tap; page turns do not
    };
    st.addEventListener('pointerup', up); st.addEventListener('pointercancel', up); st.addEventListener('contextmenu', e => e.preventDefault()); st.addEventListener('wheel', e => { v.act = Date.now(); if (e.ctrlKey) { e.preventDefault(); const r = st.getBoundingClientRect(); zoom(v.z * Math.exp(-e.deltaY / 200), e.clientX - r.left, e.clientY - r.top); } else if (v.z > 1 && !v.vert) { e.preventDefault(); v.x -= e.deltaX; v.y -= e.deltaY; pan(); } }, { passive: false });
    ['gesturestart', 'gesturechange'].forEach(n => v.root.addEventListener(n, e => e.preventDefault()));
  }
  addEventListener('keydown', e => {
    if (!V || document.querySelector('dialog[open]') || e.metaKey || e.ctrlKey || e.altKey) return; const v = V, k = e.key; v.act = Date.now(); if (e.target === v.sl && /Arrow|Home|End|Page/.test(k)) return; if (k === 'Escape') { const o = v.root.querySelector('.rd-opt'); return o ? o.remove() : v.z > 1 ? reset() : MCApp.leaveReader(); } if (!v.sp) return; if (k === '+' || k === '=') return zoom(v.z * 1.4); if (k === '-') return zoom(v.z / 1.4); if (k === '0') return reset(); if (k === 'm') return bars(!v.root.classList.contains('bars'));
    if (v.vert) return; const onBtn = e.target.closest?.('button'), d = dir(); let t = null; if (k === 'ArrowRight') t = v.cur + d; else if (k === 'ArrowLeft') t = v.cur - d; else if ((k === ' ' && !onBtn) || k === 'PageDown') t = v.cur + 1; else if (k === 'PageUp') t = v.cur - 1; else if (k === 'Home') t = 0; else if (k === 'End') t = v.sp.length - 1; if (t !== null) { e.preventDefault(); turn(t); }
  });
  addEventListener('pagehide', () => note(true)); document.addEventListener('visibilitychange', () => { if (document.hidden) note(true); }); addEventListener('mc-sync', () => V?.sync());
  window.MCReader = { open: openReader, warm, close: () => closeReader(), clear: () => { ahead?.close(); ahead = null; }, get view() { return V && { page: V.page, n: V.doc?.n, cur: V.cur, spreads: V.sp, z: V.z, canvases: V.pages.size, loaded: V.doc?.loaded, size: V.doc?.size, item: V.it, vert: V.vert }; } };
})();
