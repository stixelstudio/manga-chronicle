/* Pages, navigation and sign-in. */
(function () {
  const { h, icon, bar, toast, dialog, confirmBox, act, ago } = MCUI, S = MCState, R = MCRules, { call, store } = MCApi;
  const main = document.getElementById('main'), title = t => { document.title = t ? t + ' · Manga Chronicle' : 'Manga Chronicle'; }, num = n => n.toLocaleString('en-GB');
  const many = (n, u) => num(n) + ' ' + (n === 1 ? u : u + 's'), host = () => !!store.get('host');

  /* ---- Pieces ---- */
  function cover(id, name, o = {}) { const el = h('div', { class: 'cv' + (o.cls ? ' ' + o.cls : ''), 'data-cover': id, style: { '--h': (S.by.s[o.s || id]?.k || 0) * 41 % 360 } }, h('span', { 'aria-hidden': 'true' }, name)); S.watchCover(el); return el; }
  const isNew = i => !!i.fresh && Date.now() - i.added < 14 * 864e5;
  function itemState(i) { const p = S.prog(i.id), st = R.state(p); return { st, text: !i.ok ? 'Not available' : st === 'done' ? 'Finished' : st === 'reading' ? (p.n ? `Page ${p.p || 1} of ${p.n}` : `Page ${p.p}`) : 'Not started', pct: R.itemPct(p), frac: R.itemFrac(p) }; }
  const full = i => i.kind === 'title' ? i.label : S.by.s[i.s].title + ', ' + i.label;
  function shelfCard(id, name, t, href, o = {}) { return paint(h('a', { class: 'card', href }, h('div', { class: 'cvw' }, cover(id, name, { s: o.s }), t.d > 0 && t.d < t.n && h('span', { class: 'pc' }, R.pct(t.d, t.n)), t.d > 0 && bar(t.d, t.n)), h('h3', {}, name), h('p', { class: 'meta' }, t.n ? `${num(t.d)} of ${num(t.n)}` : 'Not available'), o.note && h('p', { class: 'note' }, o.note), t.n > 0 && t.d === t.n && h('span', { class: 'tick', title: 'All read' }, icon('check'))), o.s || id); }
  function itemCard(i, o = {}) { const x = itemState(i); return paint(h('a', { class: 'card' + (i.ok ? '' : ' off'), href: i.ok ? '#/read/' + i.id : null, 'aria-label': full(i) + ', ' + x.text }, h('div', { class: 'cvw' }, cover(i.id, i.label, { s: i.s }), x.st === 'reading' && h('span', { class: 'pc' }, x.pct), x.st !== 'new' && bar(x.st === 'done' ? 1 : 0, 1, x.frac)), h('h3', {}, o.series && i.kind !== 'title' ? S.by.s[i.s].title : i.label), h('p', { class: 'meta' }, o.series && i.kind !== 'title' ? i.label : x.text), isNew(i) && h('span', { class: 'new' }, 'New'), x.st === 'done' && h('span', { class: 'tick', title: 'Finished' }, icon('check'))), i.s); }
  function row(i) { const x = itemState(i); return h('div', { class: 'item' + (i.ok ? '' : ' off') }, h('a', { href: i.ok ? '#/read/' + i.id : null, class: 'item-a' }, cover(i.id, i.label.replace(/\D+/, ''), { s: i.s, cls: 'sm' }), h('div', { class: 'item-t' }, h('h3', {}, i.label, isNew(i) && h('em', {}, 'New')), i.sub && h('p', {}, i.sub), h('div', { class: 'item-p' }, bar(x.st === 'done' ? 1 : 0, 1, x.frac), h('span', {}, x.st === 'new' || !i.ok ? x.text : x.st === 'done' ? 'Finished · 100%' : x.text + ' · ' + x.pct)))), x.st === 'done' && h('span', { class: 'ok' }, icon('check')), h('button', { class: 'rb', 'aria-label': 'Options for ' + i.label, onclick: () => itemMenu(i) }, icon('more'))); }
  function heart(id, name) { const on = () => !!S.me.fav[id], b = h('button', { class: 'btn ico', title: 'Favourite', 'aria-pressed': String(on()), onclick: act(null, async () => { await S.flag('fav', id); up(); }) }, icon('heart'), h('span', {}, 'Favourite')), up = () => b.setAttribute('aria-pressed', String(on())); return b; }
  function plan(id) { const on = () => !!S.me.plan[id], b = h('button', { class: 'btn ico', title: 'Plan to read', 'aria-pressed': String(on()), onclick: act(null, async () => { await S.flag('plan', id); up(); }) }, icon('bookmark'), h('span', {}, 'Plan to read')), up = () => b.setAttribute('aria-pressed', String(on())); return b; }
  function itemMenu(i) {
    const st = R.state(S.prog(i.id)), d = dialog(full(i), h('div', { class: 'menu' }, i.ok && h('a', { class: 'btn', href: '#/read/' + i.id, onclick: () => d.close() }, st === 'reading' ? 'Continue reading' : st === 'done' ? 'Read again' : 'Read'),
      st !== 'done' && h('button', { class: 'btn', onclick: () => { d.close(); S.event(i.id, { k: 'done', by: 'manual' }, true); render(true); toast(i.label + ' marked as finished', { act: ['Undo', () => { S.event(i.id, { k: 'reset' }, true); render(true); }] }); } }, 'Mark as finished'),
      st !== 'new' && h('button', { class: 'btn', onclick: async () => { d.close(); if (await confirmBox('Mark as not read?', 'This clears the saved page and progress for ' + full(i) + ' on all your devices. Badges you earned stay.', 'Mark as not read')) { S.event(i.id, { k: 'reset' }, true); render(true); } } }, 'Mark as not read'),
      h('button', { class: 'btn', onclick: act(null, async () => { const on = await S.flag('fav', i.id); d.close(); toast(on ? 'Added to favourites' : 'Removed from favourites'); }) }, S.me.fav[i.id] ? 'Remove from favourites' : 'Add to favourites'), host() && h('button', { class: 'btn', onclick: () => { d.close(); MCStudio.edit(i.id); } }, 'Edit details')));
  }
  const go = (it, label) => h('a', { class: 'btn pri big', href: '#/read/' + it.id }, icon('play'), label);
  /* The opening picture of a page: the cover fills the top and fades into the page. */
  const show = (cls, id, name, s, body, href) => sharpen(h('section', { class: 'show ' + cls }, h('div', { class: 'art', 'aria-hidden': 'true' }, cover(id, '', { s })), h(href ? 'a' : 'div', { class: 'show-c', href, tabindex: href ? '-1' : null, 'aria-hidden': 'true' }, cover(id, name, { s })), h('div', { class: 'show-t' }, body)), id);
  function sharpen(el, id) { S.art(id).then(async src => { if (!src || !el.isConnected) return; for (const c of el.querySelectorAll('.art .cv,.show-c .cv')) { const im = new Image(); im.alt = ''; im.className = 'hd'; im.src = src; await im.decode().catch(() => { }); c.append(im); c.classList.add('has'); } }); return el; }
  /* Colours: the page follows the comic it is about; each card keeps the colour of its own comic. */
  function paint(el, id) { el.dataset.tint = id; const v = S.hue(id); el.classList.toggle('tinted', !!v); if (v) { const p = MCUI.palette(v); for (const k in p) el.style.setProperty(k, p[k]); } return el; }
  function tint(id) { const r = document.documentElement; if (id && S.by.s[id]) { r.removeAttribute('style'); S.askHue(id); paint(r, id); } else { r.classList.remove('tinted'); r.removeAttribute('style'); delete r.dataset.tint; } sky(); }
  const sky = () => { document.querySelector('meta[name=theme-color]').content = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim(); };
  addEventListener('mc-hue', e => { document.querySelectorAll(`[data-tint="${e.detail}"]`).forEach(x => paint(x, e.detail)); sky(); });
  const empty = (t, p, ...b) => h('section', { class: 'empty' }, h('img', { src: 'assets/icon-512.png', alt: '', width: 72, height: 72 }), h('h2', {}, t), h('p', {}, p), h('div', { class: 'row' }, b));
  const contLabel = (it, u) => { const p = S.prog(it.id), st = R.state(p); return st === 'reading' ? 'Continue' : st === 'done' ? 'Read again' : (S.me.history.length ? 'Read ' : 'Start ') + it.label; };

  /* Where the reader stands: ten steps to the next level, and one book per series that lights up from the bottom as it is read. */
  function standing(tag, now) {
    const T = S.T, rk = R.rank(T.done), nx = rk.next, goal = nx ? nx.at - rk.from : 1, part = now ? itemState(now) : null, at = nx ? T.done - rk.from + (part && part.st === 'reading' ? Math.min(.99, part.frac) : 0) : 1, left = nx && nx.at - T.done;
    const steps = Array.from({ length: 10 }, (_, k) => h('i', { style: { '--f': Math.max(0, Math.min(1, at / goal * 10 - k)) * 100 + '%', '--k': k * 11 + '%' } }));
    const book = s => { const t = T.s[s.id], f = t.n ? t.d / t.n : 0; return paint(h('a', { class: 'book' + (f === 1 ? ' all' : ''), href: '#/s/' + s.id, 'aria-label': `${s.title}, ${num(t.d)} of ${num(t.n)} read` }, h('div', { class: 'book-c', style: { '--f': (t.d ? Math.max(4, f * 100) : 0) + '%' } }, cover(s.id, '')), h('small', {}, t.d && f < .01 ? '<1%' : Math.floor(f * 100) + '%')), s.id); };
    return h('section', { class: 'rank' }, h('div', { class: 'rank-a' }, h('div', { class: 'rank-n' }, h('span', { class: 'lvl', 'aria-hidden': 'true' }, rk.level), h('div', {}, h('small', {}, 'Level ' + rk.level), h(tag, {}, rk.name))),
      h('div', { class: 'steps', role: 'progressbar', 'aria-valuemin': 0, 'aria-valuemax': goal, 'aria-valuenow': Math.floor(at), 'aria-label': 'Progress to the next level' }, steps), h('p', {}, nx ? [`Finish ${num(left)} more to become `, h('b', {}, nx.name)] : 'You reached the top level.')),
      h('div', { class: 'rank-b' }, h('div', { class: 'books' }, S.lib.series.map(book)), h('p', { class: 'rank-t' }, h('span', {}, h('b', {}, num(T.all.d)), ` of ${num(T.all.n)} read`), tag === 'h2' && h('a', { href: '#/journey' }, 'My Journey'))));
  }

  /* ---- Home ---- */
  function Home() {
    title(''); if (!S.lib.items.length) return [empty('Your library is empty', 'Open Host Studio and choose Sync Now to bring in your manga.', h('a', { class: 'btn pri', href: '#/studio' }, 'Open Host Studio'))];
    const c = S.current(), T = S.T, out = [];
    clearTimeout(App.warmT); if (c && S.server) App.warmT = setTimeout(() => { if (!MCReader.view) MCReader.warm(c); }, 1200);
    if (c) { const x = itemState(c), s = S.by.s[c.s], v = c.v && S.by.v[c.v].kind === 'volume' ? S.by.v[c.v].title + ' · ' : '';
      out.push(show('hero', c.id, c.label, c.s, [h('h1', {}, h('a', { href: '#/s/' + s.id }, c.kind === 'title' ? c.label : s.title)), h('p', { class: 'lead' }, c.kind === 'title' ? s.title : v + c.label + (c.sub ? ': ' + c.sub : '')), h('div', { class: 'hero-p' }, bar(0, 1, x.frac), h('span', {}, x.st === 'reading' ? x.text + ' · ' + x.pct + ' read' : 'Up next')), h('div', { class: 'row' }, go(c, x.st === 'reading' ? 'Continue reading' : 'Read ' + c.label), heart(s.id, s.title))], '#/read/' + c.id)); }
    else out.push(h('section', { class: 'start' }, h('h1', {}, T.done ? 'What would you like to read next?' : 'Pick something to start'), h('p', { class: 'lead' }, T.done ? 'Everything you opened is finished.' : 'Your place is saved automatically on every device.')));
    out.push(h('section', {}, h('div', { class: 'sec' }, h('h2', {}, 'Your library'), h('a', { href: '#/library' }, 'See all')), h('div', { class: 'strip', tabindex: '0', role: 'group', 'aria-label': 'Your library' }, S.lib.series.map(seriesCard))), standing('h2', c));
    const fresh = S.lib.items.filter(i => i.ok).sort((a, b) => b.added - a.added || b.k - a.k).slice(0, 12); out.push(h('section', {}, h('div', { class: 'sec' }, h('h2', {}, 'Latest additions')), h('div', { class: 'strip', tabindex: '0', role: 'group', 'aria-label': 'Latest additions' }, fresh.map(i => itemCard(i, { series: true }))))); return out;
  }
  function seriesCard(s) { return shelfCard(s.id, s.title, S.T.s[s.id], '#/s/' + s.id); }

  /* ---- Library and search ---- */
  const F = { q: '', f: 'All', view: store.get('lview', 'grid') }, FS = ['All', 'Reading', 'Completed', 'Ongoing', 'Not started', 'Missing'];
  function Library() {
    title('Library'); const box = h('div', {}), draw = () => box.replaceChildren(...results().flat().filter(Boolean)), inp = h('input', { type: 'search', placeholder: 'Series, chapter or title', 'aria-label': 'Search the library', value: F.q, oninput: e => { F.q = e.target.value; clearTimeout(inp.t); inp.t = setTimeout(draw, 120); } }); if (F.focus) { F.focus = 0; setTimeout(() => inp.focus(), 30); }
    const chips = h('div', { class: 'chips', role: 'group', 'aria-label': 'Filter' }, FS.map(f => h('button', { 'aria-pressed': String(F.f === f), onclick: e => { F.f = f; chips.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b === e.currentTarget))); draw(); } }, f))), vw = h('button', { class: 'rb', 'aria-label': F.view === 'grid' ? 'Show as list' : 'Show as covers', onclick: () => { F.view = F.view === 'grid' ? 'list' : 'grid'; store.set('lview', F.view); render(true); } }, icon(F.view === 'grid' ? 'list' : 'grid'));
    draw(); return [h('div', { class: 'head' }, h('h1', {}, 'Library'), vw), h('label', { class: 'search' }, icon('search'), inp), chips, box];
  }
  function find(q) {
    const w = q.toLowerCase().replace(/\bch(?:ap(?:ter)?)?\.?\s*(?=\d)/g, 'chapter ').replace(/\bvol(?:ume)?\.?\s*(?=\d)/g, 'volume ').split(/\s+/).filter(Boolean), hit = [];
    for (const i of S.lib.items) { const hay = (S.by.s[i.s].title + ' ' + i.label + ' ' + i.sub + ' ' + (i.v ? S.by.v[i.v].title : '')).toLowerCase(), lab = (i.label + ' ' + i.sub).toLowerCase(); let sc = 0; if (!w.every(t => hay.includes(t))) continue; w.forEach(t => { if (/^[\d.]+$/.test(t)) { if ((' ' + lab + ' ').includes(' ' + t + ' ')) sc += 5; } else if (lab.includes(t)) sc++; }); if (w.some(t => /\d/.test(t)) ? sc >= 5 : sc) hit.push([sc, i]); if (hit.length > 1500) break; } return hit.sort((a, b) => b[0] - a[0] || a[1].k - b[1].k).slice(0, 60).map(x => x[1]);
  }
  function results() {
    const q = F.q.trim(); if (q) { const ql = q.toLowerCase(), ss = S.lib.series.filter(s => s.title.toLowerCase().includes(ql)), vs = S.lib.volumes.filter(v => (S.by.s[v.s].title + ' ' + v.title).toLowerCase().includes(ql)).slice(0, 12), is = find(q); if (!ss.length && !vs.length && !is.length) return [empty('Nothing found for “' + q + '”', 'Try a series name, or a number such as “chapter 12”.')]; return [ss.length > 0 && h('div', { class: 'grid' }, ss.map(seriesCard)), is.length > 0 && h('section', {}, h('div', { class: 'sec' }, h('h2', {}, 'Chapters and titles')), h('div', { class: 'items' }, is.map(i => { const r = row(i); r.querySelector('h3').prepend(i.kind === 'title' ? '' : S.by.s[i.s].title + ' · '); return r; }))), vs.length > 0 && !ss.length && h('section', {}, h('div', { class: 'sec' }, h('h2', {}, 'Volumes')), h('div', { class: 'grid' }, vs.map(volCard)))]; }
    const l = S.lib.series.filter(s => { const t = S.T.s[s.id]; return { All: 1, Reading: (t.d || t.r) && t.d < t.n, Completed: t.n && t.d === t.n, Ongoing: s.status === 'ongoing', 'Not started': !t.d && !t.r, Missing: s.gaps.length || S.kids.s[s.id].some(i => !i.ok) }[F.f]; });
    if (!l.length) return [empty('Nothing here yet', F.f === 'Completed' ? 'Series you finish will appear here.' : F.f === 'Missing' ? 'No gaps were found in your library.' : 'No series match this filter.')];
    if (F.view === 'list') return [h('div', { class: 'items' }, l.map(s => { const t = S.T.s[s.id]; return h('div', { class: 'item' }, h('a', { class: 'item-a', href: '#/s/' + s.id }, cover(s.id, s.title, { cls: 'sm' }), h('div', { class: 'item-t' }, h('h3', {}, s.title), h('p', {}, line(s)), h('div', { class: 'item-p' }, bar(t.d, t.n), h('span', {}, `${num(t.d)} of ${num(t.n)} · ${R.pct(t.d, t.n)}`))))); }))]; return [h('div', { class: 'grid' }, l.map(seriesCard))];
  }
  const line = s => { const k = S.kids.s[s.id].filter(i => i.ok), v = S.kids.sv[s.id].filter(v => v.kind === 'volume').length; return [v && many(v, 'volume'), many(k.length, S.unit(k)), s.status === 'ongoing' ? 'Ongoing' : s.status === 'complete' ? 'Complete' : ''].filter(Boolean).join(' · '); };
  const volCard = v => shelfCard(v.id, v.title === 'ONGOING' ? 'Ongoing' : v.title, S.T.v[v.id], '#/v/' + v.id, { s: v.s, note: v.kind === 'ongoing' ? 'Chapters not in a volume yet' : '' });

  /* ---- Series and volume ---- */
  function headOf(id, name, sub, t, list, extra) { const c = S.resumeFor(list), s = S.by.s[id] ? id : S.by.v[id].s; return show('top', id, name, s, [h('h1', {}, name), h('p', { class: 'lead' }, sub), extra, h('div', { class: 'hero-p' }, bar(t.d, t.n), h('span', {}, `${num(t.d)} of ${num(t.n)} read · ${R.pct(t.d, t.n)}`)), h('div', { class: 'row' }, c && go(c, contLabel(c)), heart(id, name), plan(id), host() && h('button', { class: 'btn ico', title: 'Edit', onclick: () => MCStudio.edit(id) }, icon('edit'), h('span', {}, 'Edit')))]); }
  function Series(id) {
    const s = S.by.s[id]; if (!s) return missing(); title(s.title); const kids = S.kids.s[id], vols = S.kids.sv[id], u = S.unit(kids), t = S.T.s[id], off = kids.filter(i => !i.ok).length;
    const gap = s.gaps.length > 0 && h('p', { class: 'warn' }, icon('gap'), h('span', {}, (u === 'volume' ? 'Volumes ' : 'Chapters ') + short(s.gaps) + ' are not in your library.' + (t.n && t.d === t.n ? ' You have read everything available.' : ''))), offl = off > 0 && h('p', { class: 'warn' }, icon('gap'), h('span', {}, many(off, u) + ' not available in Google Drive right now. Your progress is kept.'));
    const top = headOf(id, s.title, [s.author, line(s)].filter(Boolean).join(' · '), t, kids, [gap, offl]); if (!vols.length) return [back('#/library', 'Library'), top, h('div', { class: 'grid' }, kids.map(i => itemCard(i)))];
    const key = 'tab' + id, box = h('div', {}), tabs = h('div', { class: 'tabs', role: 'tablist' }), set = k => { store.set(key, k); tabs.replaceChildren(...[['v', vols.some(v => v.kind === 'group') ? 'Groups' : 'Volumes'], ['c', 'All ' + (u === 'item' ? 'items' : u + 's')]].map(([x, n]) => h('button', { role: 'tab', 'aria-selected': String(x === k), onclick: () => set(x) }, n))); box.replaceChildren(k === 'v' ? h('div', { class: 'grid' }, vols.map(volCard)) : flat(kids, u)); }; set(store.get(key, vols.some(v => v.kind === 'group') ? 'c' : 'v')); return [back('#/library', 'Library'), top, tabs, box];
  }
  function flat(kids, u) { const list = h('div', { class: u === 'volume' ? 'grid' : 'items' }), put = q => { const l = q ? kids.filter(i => (i.label + ' ' + i.sub).toLowerCase().includes(q)) : kids, ex = l.filter(i => i.label.split(' ')[1] === q); list.replaceChildren(...(ex.length ? ex.concat(l.filter(i => !ex.includes(i))) : l).map(i => u === 'volume' ? itemCard(i) : row(i))); if (!l.length) list.append(h('p', { class: 'mut' }, 'Not in this series.')); }; put(''); let t; return h('div', {}, kids.length > 20 && h('label', { class: 'search sm' }, icon('search'), h('input', { type: 'search', inputmode: 'text', placeholder: 'Go to ' + u + ' number', 'aria-label': 'Find a ' + u, oninput: e => { clearTimeout(t); const q = e.target.value.trim().toLowerCase(); t = setTimeout(() => put(q), 150); } })), list); }
  function Volume(id) { const v = S.by.v[id]; if (!v) return missing(); const s = S.by.s[v.s], k = S.kids.v[id], n = v.title === 'ONGOING' ? 'Ongoing' : v.title; title(s.title + ', ' + n); return [back('#/s/' + s.id, s.title), headOf(id, n, s.title + ' · ' + many(k.length, S.unit(k)), S.T.v[id], k), S.unit(k) === 'volume' ? h('div', { class: 'grid' }, k.map(i => itemCard(i))) : h('div', { class: 'items' }, k.map(row))]; }
  const back = (href, t) => h('a', { class: 'crumb', href, 'aria-label': 'Back to ' + t }, icon('back'), h('span', {}, t)), short = a => a.length > 8 ? a.slice(0, 8).join(', ') + ' and ' + (a.length - 8) + ' more' : a.length > 1 ? a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1] : String(a[0]);
  const missing = () => [empty('This page is not in your library', 'It may have been hidden or renamed.', h('a', { class: 'btn pri', href: '#/library' }, 'Open library'))];

  /* ---- My List ---- */
  const L = { t: 'Favourites' };
  function List() {
    title('My List'); const box = h('div', {}), tabs = h('div', { class: 'chips', role: 'group', 'aria-label': 'Lists' });
    const cardOf = id => S.by.s[id] ? seriesCard(S.by.s[id]) : S.by.v[id] ? volCard(S.by.v[id]) : S.by.i[id] ? itemCard(S.by.i[id], { series: true }) : null, keys = m => Object.keys(m).sort((a, b) => m[b] - m[a]).map(cardOf).filter(Boolean), ser = f => S.lib.series.filter(s => f(S.T.s[s.id])).map(seriesCard);
    const sets = { Favourites: () => keys(S.me.fav), Reading: () => ser(t => (t.d || t.r) && t.d < t.n), 'Plan to read': () => keys(S.me.plan), Finished: () => ser(t => t.n && t.d === t.n).concat(S.lib.items.filter(i => (i.kind === 'title') && R.state(S.prog(i.id)) === 'done').map(i => itemCard(i, { series: true }))) }, hint = { Favourites: 'Tap Favourite on any series, volume or chapter to keep it here.', Reading: 'Series you start will appear here.', 'Plan to read': 'Tap Plan to read on a series to save it for later.', Finished: 'Series and titles you finish will appear here.' };
    const set = k => { L.t = k; tabs.replaceChildren(...Object.keys(sets).map(x => h('button', { 'aria-pressed': String(x === k), onclick: () => set(x) }, x))); const c = sets[k](); box.replaceChildren(c.length ? h('div', { class: 'grid' }, c) : empty('Nothing in ' + k + ' yet', hint[k], h('a', { class: 'btn', href: '#/library' }, 'Browse library'))); }; set(L.t); return [h('div', { class: 'head' }, h('h1', {}, 'My List')), tabs, box];
  }

  /* ---- My Journey ---- */
  function badgeName(k) { const [c, s] = k.split(':'), b = R.badge(c), ser = s && S.by.s[s]; return { title: c === 'fan' && ser?.fan ? ser.fan : b?.title || 'Badge', sub: s ? (ser ? ser.title : 'A past series') : '', how: b?.how || '' }; }
  function Journey() {
    title('My Journey'); const T = S.T, E = S.me.earned, got = Object.keys(E).sort((a, b) => E[b].t - E[a].t), g = R.BADGES.filter(b => !b.scoped && !E[b.code]), hrs = S.me.secs / 3600, vols = R.fullVolumes(S.lib, S.me.items, T), sd = S.lib.series.filter(s => T.s[s.id].n && T.s[s.id].d === T.s[s.id].n).length;
    const B = (k, on) => { const n = on ? badgeName(k) : { title: k.title, sub: '', how: k.how }; return h('li', { class: 'bdg' + (on ? '' : ' lock') }, h('span', { class: 'medal' }, icon(on ? 'badge' : 'lock')), h('b', {}, n.title), h('span', {}, on ? n.sub || n.how : n.how), h('small', {}, on ? ago(E[k].t) : k.at ? `${num(T.done)} of ${num(k.at)}` : 'Not earned yet')); };
    const more = h('ul', { class: 'bdgs' }, got.slice(0, 5).map(k => B(k, true))), all = h('button', { class: 'btn', onclick: () => { more.replaceChildren(...got.map(k => B(k, true)), ...g.map(b => B(b, false)), ...R.BADGES.filter(b => b.scoped && !got.some(k => k.startsWith(b.code + ':'))).map(b => B(b, false))); all.remove(); } }, 'See all badges');
    const hist = h('div', { class: 'items' }), hset = f => { const l = S.me.history.filter(x => S.by.i[x[0]] && (!f || x[3])).slice(0, 40); hist.replaceChildren(...l.map(([i, t, p, d]) => { const it = S.by.i[i]; return h('div', { class: 'item' }, h('a', { class: 'item-a', href: it.ok ? '#/read/' + i : null }, cover(i, it.label, { s: it.s, cls: 'sm' }), h('div', { class: 'item-t' }, h('h3', {}, full(it)), h('p', {}, (d ? 'Finished' : p ? 'Page ' + p : 'Opened') + ' · ' + (t > 1e12 ? ago(t) : 'earlier'))))); })); if (!l.length) hist.append(h('p', { class: 'mut' }, 'Your reading history will appear here.')); }; hset(false);
    const hf = h('div', { class: 'chips' }, [['All', false], ['Finished', true]].map(([n, f]) => h('button', { 'aria-pressed': String(!f), onclick: e => { hf.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b === e.currentTarget))); hset(f); } }, n)));
    const th = store.get('theme', 'auto'), pick = (lab, now, list, f) => h('fieldset', { class: 'seg' }, h('legend', {}, lab), h('div', {}, list.map(([k, n]) => h('button', { 'aria-pressed': String(k === now), onclick: () => { f(k); render(true); } }, n))));
    return [standing('h1', S.current()),
      h('dl', { class: 'facts' }, [[R.pct(T.all.d, T.all.n), 'of the library'], [num(vols), 'full volumes'], [num(sd), 'series read'], [hrs ? (hrs < 1 ? Math.max(1, Math.round(hrs * 60)) + ' min' : Math.floor(hrs) + ' h') : '—', 'reading time']].map(([a, b]) => h('div', {}, h('dd', {}, a), h('dt', {}, b)))),
      h('section', {}, h('div', { class: 'sec' }, h('h2', {}, 'Badges')), got.length === 0 && h('p', { class: 'mut' }, 'Finish your first chapter to earn your first badge.'), more, all), h('section', {}, h('div', { class: 'sec' }, h('h2', {}, 'History'), hf), hist),
      h('section', { class: 'sets' }, h('div', { class: 'sec' }, h('h2', {}, 'Settings')), pick('Theme', th, [['auto', 'Auto'], ['light', 'Light'], ['dark', 'Dark']], k => { store.set('theme', k); theme(); }), pick('Celebrations', S.me.prefs.cheer === 'off' ? 'off' : 'on', [['on', 'On'], ['off', 'Off']], k => S.pref('cheer', k)),
        h('div', { class: 'row' }, h('button', { class: 'btn', onclick: act(null, async () => { MCReader.clear(); store.del('lib'); store.del('me'); await S.boot(); toast('Temporary data cleared'); }) }, 'Clear temporary data'), h('button', { class: 'btn', onclick: act(null, async () => { if (!await confirmBox('Sign out of this device?', 'You will need your password to open the library here again. Your progress stays saved.', 'Sign out')) return; await S.flush(); await call('logout').catch(() => { }); S.clear(); location.hash = '#/'; start(); }) }, 'Sign out'), h('a', { class: 'btn', href: '#/studio' }, icon('gear'), 'Host Studio')), h('p', { class: 'hint' }, 'Manga pages are streamed and never saved on this device.'))];
  }

  /* ---- Sign-in ---- */
  function Gate(msg) {
    title('Open your library'); return MCStudio.signIn(main, code => code ? unlock(code) : enter(), msg);
  }
  async function unlock(code) { const d = await call('unlock', { code, device: MCApi.device() }); store.set('reader', d.token); document.body.classList.remove('gate'); await enter(); }

  /* ---- Router ---- */
  let from = null, lastHash = '';
  const App = window.MCApp = {
    read: (id, swap) => { if (swap) { history.replaceState(null, '', '#/read/' + id); render(); } else location.hash = '#/read/' + id; },
    leaveReader: () => { if (from !== null) { from = null; history.back(); } else { const v = MCReader.view, i = v && v.item; history.replaceState(null, '', i ? (i.v && S.by.v[i.v].kind !== 'group' ? '#/v/' + i.v : '#/s/' + i.s) : '#/'); render(); } }, cover, full, num, many, render: () => render(true), enter, badgeName
  };
  const TOP = { '': 'home', library: 'library', s: 'library', v: 'library', list: 'list', journey: 'journey', studio: 'studio' }, pos = {};
  function render(stay) {
    const hs = location.hash.replace(/^#\/?/, ''), [p, a] = hs.split('/'); if (p === 'studio') { MCReader.close(); document.body.classList.remove('gate'); nav('studio'); if (!stay) scrollTo(0, 0); lastHash = hs; title('Host Studio'); tint(); return MCStudio.show(main); } if (!store.get('reader')) return Gate(); if (!S.lib) return;
    if (p === 'read') { const it = S.by.i[a]; if (!it) { location.replace('#/library'); return; } if (!MCReader.view && !main.childElementCount) { lastHash = ''; } if (MCReader.view?.item !== it) { if (!MCReader.view && lastHash) { pos[lastHash] = scrollY; from = lastHash; } title(full(it)); tint(it.s); MCReader.open(it); } return; }
    const was = !!MCReader.view; if (was) MCReader.close(); if (stay && hs === lastHash && MCUI.keep) return; const y = stay ? scrollY : was || pos[hs] !== undefined && App.pop ? pos[hs] || 0 : 0; if (!stay && !was && lastHash) pos[lastHash] = App.leftAt || 0; App.pop = false; tint(p === '' ? S.current()?.s : p === 's' ? a : p === 'v' ? S.by.v[a]?.s : null);
    const v = ({ '': Home, library: Library, s: Series, v: Volume, list: List, journey: Journey }[p] || missing)(a); main.replaceChildren(...v.flat().filter(Boolean)); lastHash = hs; nav(TOP[p] || ''); scrollTo(0, y); if (!stay && !was) main.focus({ preventScroll: true });
  }
  const nav = k => document.querySelectorAll('nav a').forEach(a => a.dataset.k === k ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'));
  addEventListener('scroll', () => { if (!MCReader.view) App.leftAt = scrollY; }, { passive: true }); addEventListener('popstate', () => { App.pop = true; }); history.scrollRestoration = 'manual';
  document.addEventListener('click', e => { if (e.target.closest('a[href^="#"]')) setTimeout(() => { App.pop = false; }); }, true);
  addEventListener('hashchange', () => { const k = secret(); if (k) return start(k); render(); });
  const typing = () => main.contains(document.activeElement) && /INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName);
  addEventListener('mc-change', () => { if (!MCReader.view && !typing() && !/^#\/studio/.test(location.hash) && !document.querySelector('dialog[open]')) render(true); });
  addEventListener('mc-sync', () => { const el = document.getElementById('sync'); el.hidden = S.sync === 'ok'; el.textContent = S.sync === 'wait' ? 'Offline. Progress will sync later.' : S.sync === 'error' ? 'Progress is waiting to sync.' : ''; });
  addEventListener('mc-signin', e => { if (e.detail === 'reader') { MCReader.close(); Gate(S.lib ? 'Enter your password again.' : ''); } else if (/^#\/studio/.test(location.hash)) MCStudio.show(main); });
  addEventListener('mc-won', e => { const ks = e.detail, n = badgeName(ks[0]); if (S.me.prefs.cheer !== 'off') toast('Badge earned: ' + n.title + (n.sub ? ' (' + n.sub + ')' : '') + (ks.length > 1 ? ' and ' + (ks.length - 1) + ' more' : ''), { gold: true, icon: 'badge' }); call('seen', { keys: ks }).then(d => { S.me.rev = d.rev; }, () => { }); });
  const dark = matchMedia('(prefers-color-scheme: dark)'); function theme() { const t = store.get('theme', 'auto'), d = t === 'dark' || (t === 'auto' && dark.matches); document.documentElement.dataset.theme = d ? 'dark' : 'light'; const b = document.getElementById('mode'); b.replaceChildren(icon(d ? 'sun' : 'moon')); b.setAttribute('aria-label', d ? 'Use light mode' : 'Use dark mode'); sky(); } dark.addEventListener('change', theme); theme();
  document.querySelector('.skip').addEventListener('click', e => { e.preventDefault(); main.focus(); });
  document.getElementById('mode').addEventListener('click', () => { store.set('theme', document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'); theme(); if (location.hash === '#/journey') render(true); });
  document.getElementById('find').addEventListener('click', () => { F.focus = 1; if (location.hash === '#/library') render(true); else location.hash = '#/library'; });

  /* The private code sits after # so it is never sent to a web server, and is removed from the address at once. */
  function secret() { const m = location.hash.match(/^#k=([\w-]{8,40})$/); if (!m) return ''; history.replaceState(null, '', location.pathname + location.search + '#/'); return m[1]; }
  function oldProgress() { if (store.get('old') || MCApi.demo) return; let p; try { p = JSON.parse(localStorage.getItem('mc4progress') || 'null'); } catch { } if (!p || !Object.keys(p).length) return store.set('old', 1); call('oldLocal', { progress: p }).then(d => { store.set('old', 1); if (d.added) { S.pull(); toast(many(d.added, 'saved place') + ' brought over from the old app'); } }, () => { }); }
  async function enter() {
    const had = S.lib || S.restore(); if (had) render(); else main.replaceChildren(h('div', { class: 'skel' }, h('i'), h('div', {}, Array.from({ length: 8 }, () => h('b')))));
    try { await S.boot(); if (!had) render(); if (S.lib.items.length) oldProgress(); S.flush(); } catch (e) { if (e.c === 'signin') return; if (!had) main.replaceChildren(empty(e.c === 'net' ? 'No connection' : 'The library did not open', e.c ? e.message : 'Try again.', h('button', { class: 'btn pri', onclick: enter }, 'Retry'))); else { S.sync = 'wait'; dispatchEvent(new Event('mc-sync')); } if (!e.c) console.error(e); }
  }
  async function start(given) {
    const k = given || secret(); if (!MCApi.ready) return main.replaceChildren(empty('Not connected yet', 'The private backend has not been connected to this address.')); if (/^#\/studio/.test(location.hash)) { if (store.get('reader')) enter(); return render(); }
    if (k) { try { main.replaceChildren(h('div', { class: 'wait' }, h('i', { class: 'spin' }), 'Opening your library')); return await unlock(k); } catch (e) { if (!store.get('reader')) return Gate(e.message); toast(e.message); } } if (store.get('reader')) { document.body.classList.remove('gate'); return enter(); } Gate();
  }
  if ('serviceWorker' in navigator && !MCApi.demo && isSecureContext) navigator.serviceWorker.getRegistration().then(r => { if (r && new URL('./', location).href === r.scope) navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }); }).catch(() => { });
  (window.MCDemo ? MCDemo.ready : Promise.resolve()).then(() => start());
})();
