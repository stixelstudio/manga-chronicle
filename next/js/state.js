/* Library and reading state. The server is the record; this keeps a copy so the page opens at once. */
(function () {
  const { store, call } = MCApi, R = MCRules, S = window.MCState = { lib: null, me: null, sync: 'ok', by: { s: {}, v: {}, i: {} }, kids: { s: {}, v: {} }, T: null };
  const uid = () => crypto.randomUUID ? crypto.randomUUID() : Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join('');
  const emit = n => dispatchEvent(new CustomEvent('mc-' + n));

  S.setLib = raw => {
    const items = raw.items.map(a => ({ id: a[0], s: a[1], v: a[2], label: a[3], sub: a[4], kind: a[5], added: a[6], fresh: a[7], ok: a[8], size: a[9] || 0 })), by = { s: {}, v: {}, i: {} }, kids = { s: {}, v: {}, sv: {} };
    raw.series.forEach((s, k) => { by.s[s.id] = s; s.k = k; kids.s[s.id] = []; kids.sv[s.id] = []; }); raw.volumes.forEach(v => { by.v[v.id] = v; kids.v[v.id] = []; kids.sv[v.s].push(v); });
    items.forEach((i, k) => { i.k = k; by.i[i.id] = i; kids.s[i.s].push(i); if (i.v) kids.v[i.v].push(i); });
    S.lib = { rev: raw.rev, t: raw.t, series: raw.series, volumes: raw.volumes, items }; S.by = by; S.kids = kids; store.set('lib', raw); S.count();
  };
  S.count = () => { if (S.lib && S.me) S.T = R.totals(S.lib, S.me.items); };
  S.setMe = me => { S.me = me; const q = queue(); q.forEach(apply); S.count(); saveMe(); };
  let sm; const saveMe = () => { clearTimeout(sm); sm = setTimeout(() => store.set('me', S.me), 800); };
  S.restore = () => { const l = store.get('lib'), m = store.get('me'); if (l && m) { S.me = m; S.setLib(l); return true; } return false; };
  S.boot = async () => { const d = await call('boot', { rev: S.lib ? S.lib.rev : 0 }); S.server = d.version; S.setOnline(); S.me = S.me || d.me; if (d.lib) S.setLib(d.lib); S.setMe(d.me); emit('change'); };
  S.pull = async () => { if (!S.me || !S.lib) return; const d = await call('me', { rev: S.me.rev }, { tries: 0 }); if (d.me) { S.setMe(d.me); emit('change'); } };
  S.clear = () => { ['lib', 'me', 'q', 'reader', 'host'].forEach(store.del); S.lib = S.me = S.T = null; };

  S.prog = id => S.me.items[id];
  const recId = i => S.me.items[i] || {};
  /* ---- Events: applied here at once, sent in small groups, safe to send twice ---- */
  let mem = null; const queue = () => mem || (mem = store.get('q', []));
  function apply(e) {
    const r = R.merge(S.me.items[e.i], e, Date.now()); if (r.stale) return r; S.me.items[e.i] = r.p; if (r.reset) return r;
    const h = S.me.history, at = Math.min(e.t, Date.now()); if (r.finished || !h[0] || h[0][0] !== e.i) h.unshift([e.i, at, r.p.p || 0, r.finished ? 1 : 0]); else { h[0][1] = at; h[0][2] = r.p.p || h[0][2]; }
    return r;
  }
  S.event = (i, o, now) => {
    const q = queue(), g = recId(i).g || 0, e = { id: uid(), i, g, t: Date.now(), k: 'page', ...o }, last = q[q.length - 1];
    if (e.k === 'page' && last && last.k === 'page' && last.i === i && last.g === g && !last.sent && (!last.n || last.n === e.n)) { last.v = R.union(last.v, e.v || ''); last.s = (last.s || 0) + (e.s || 0); last.t = e.t; if (e.p) last.p = e.p; if (e.n) last.n = e.n; } else q.push(e);
    const r = apply(e); S.count(); store.set('q', q); saveMe(); clearTimeout(S.timer); S.timer = setTimeout(S.flush, now ? 0 : 5000); return r;
  };
  let busy = null;
  S.flush = o => busy || (busy = (async () => {
    clearTimeout(S.timer); const q = queue(); if (!q.length || !store.get('reader')) return;
    const batch = q.slice(0, 200); batch.forEach(e => e.sent = 1);
    try {
      const d = await call('events', { events: batch.map(({ sent, ...e }) => e) }, { keepalive: o && o.leaving, tries: 1 });
      q.splice(0, batch.length); store.set('q', q); S.sync = 'ok';
      for (const i in d.items) if (!q.some(e => e.i === i)) S.me.items[i] = d.items[i];
      S.me.rev = d.rev; S.me.secs = d.secs; d.won.forEach(([k, v]) => { S.me.earned[k] = v; }); S.count(); saveMe();
      if (d.won.length) dispatchEvent(new CustomEvent('mc-won', { detail: d.won.map(x => x[0]) }));
    } catch (e) { S.sync = e.c === 'net' ? 'wait' : 'error'; if (e.c !== 'signin') S.timer = setTimeout(S.flush, 20000); }
    emit('sync');
  })().finally(() => { busy = null; if (S.sync === 'ok' && queue().length) S.timer = setTimeout(S.flush, 1500); }));
  S.pending = () => queue().length;
  S.flag = async (list, id) => { const m = S.me[list], on = !m[id]; if (on) m[id] = Date.now(); else delete m[id]; saveMe(); try { S.me.rev = (await call('flag', { list, id, on })).rev; } catch (e) { if (on) delete m[id]; else m[id] = Date.now(); throw e; } return on; };
  S.pref = (k, v) => { S.me.prefs[k] = v; saveMe(); call('prefs', { prefs: S.me.prefs }).then(d => { S.me.rev = d.rev; }, () => { }); };

  /* ---- Questions the pages ask ---- */
  S.next = (it, dir = 1) => { const l = S.kids.s[it.s]; for (let k = l.indexOf(it) + dir; l[k]; k += dir) if (l[k].ok) return l[k]; return null; };
  /* Whole numbers skipped between two neighbours, for an honest "not in the library" note. */
  S.skipped = (a, b) => { const n = x => { const m = x.label.match(/^(?:Chapter|Volume) (\d+)/); return m ? +m[1] : null; }, x = n(a), y = n(b), o = []; if (x === null || y === null) return o; for (let k = x + 1; k < y; k++) o.push(k); return o; };
  S.resumeFor = list => { const ok = list.filter(i => i.ok), open = ok.filter(i => R.state(S.prog(i.id)) === 'reading').sort((a, b) => S.prog(b.id).t - S.prog(a.id).t)[0]; if (open) return open; const last = ok.filter(i => R.state(S.prog(i.id)) === 'done').sort((a, b) => S.prog(b.id).d - S.prog(a.id).d || b.k - a.k)[0]; if (!last) return ok[0]; return ok.slice(ok.indexOf(last) + 1).find(i => R.state(S.prog(i.id)) !== 'done') || ok.find(i => R.state(S.prog(i.id)) !== 'done') || ok[0]; };
  S.current = () => { for (const [i] of S.me.history) { const it = S.by.i[i]; if (!it) continue; const st = R.state(S.prog(i)); if (st === 'reading' && it.ok) return it; if (st === 'done') { const n = S.next(it); if (n && R.state(S.prog(n.id)) !== 'done') return n; } } return null; };
  S.unit = list => { const k = {}; list.forEach(i => k[i.kind] = 1); const n = Object.keys(k); return n.length === 1 && n[0] !== 'special' ? n[0] : k.chapter ? 'chapter' : 'item'; };

  document.addEventListener('visibilitychange', () => { if (document.hidden) S.flush({ leaving: true }); else S.pull().catch(() => { }); });
  addEventListener('online', () => S.flush());
  setInterval(() => { if (!document.hidden && store.get('reader')) S.pull().catch(() => { }); }, 90000);

  /* ---- Covers: asked for only when near the screen, kept in memory only ---- */
  const mem2 = new Map(), want = new Map(); let ct = null, going = 0;
  S.dropCover = id => { mem2.delete(id); arts.delete(id); };
  const arts = new Map(); let online; const up = new Promise(r => { online = r; }); S.setOnline = () => online();
  /* The large picture for the top of a page. Older servers do not have it; the normal cover stays. */
  S.art = async id => { await up; if (S.server < '7.2.0' || navigator.connection?.saveData) return ''; if (!arts.has(id)) { arts.set(id, call('art', { id }).then(d => d.img, () => { arts.delete(id); return ''; })); if (arts.size > 6) arts.delete(arts.keys().next().value); } return arts.get(id); };
  /* The main colour of each series, taken from its cover and remembered. */
  const hues = store.get('hues', {}); let mine = {}; const deal = () => { const l = S.lib ? S.lib.series : [], c = MCUI.share(l.map(s => hues[s.id])), was = mine; mine = {}; l.forEach((s, k) => { mine[s.id] = c[k]; }); return l.map(s => s.id).filter(i => String(was[i]) !== String(mine[i])); }; S.hue = id => { if (!(id in mine)) deal(); return mine[id]; }; S.askHue = id => { if (!(id in hues)) ask(id, src => { if (!src) return; const im = new Image(); im.onload = () => learn(id, im); im.src = src; }); };
  function learn(id, im) { if (!S.by?.s[id]) return; let v = null; try { v = MCUI.hueOf(im); } catch { } if (JSON.stringify(hues[id]) === JSON.stringify(v)) return; hues[id] = v; store.set('hues', hues); deal().forEach(i => dispatchEvent(new CustomEvent('mc-hue', { detail: i }))); }
  function ask(id, f) { if (mem2.has(id)) return f(mem2.get(id)); if (!want.has(id)) want.set(id, []); want.get(id).push(f); if (!ct) ct = setTimeout(pump, 40); }
  function pump() { ct = null; while (going < 3 && want.size) { const ids = [...want.keys()].slice(0, 12), els = ids.map(i => want.get(i)); ids.forEach(i => want.delete(i)); going++; call('covers', { ids }).then(d => ids.forEach((id, k) => { mem2.set(id, d[id] || ''); els[k].forEach(f => f(d[id] || '')); }), () => ids.forEach((_, k) => els[k].forEach(f => f('')))).finally(() => { going--; while (mem2.size > 500) mem2.delete(mem2.keys().next().value); pump(); }); } }
  const io = new IntersectionObserver(es => es.forEach(e => { if (!e.isIntersecting) return; io.unobserve(e.target); const id = e.target.dataset.cover, put = src => { if (!src) return; const im = new Image(); im.alt = ''; im.decoding = 'async'; im.onload = () => { e.target.append(im); learn(id, im); requestAnimationFrame(() => e.target.classList.add('has')); }; im.src = src; }; ask(id, put); }), { rootMargin: '300px' });
  S.watchCover = el => io.observe(el);
})();
