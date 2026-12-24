/* Reading rules shared by the backend, the web app and the tests. One source of truth for percentages, ranks and badges. */
var MCRules = (function () {
  /* ---- Names. Labels stay strings: "315.10" is not the number 315.1 ---- */
  function parseName(name, type) {
    var base = String(name).replace(/\.pdf$/i, '').trim(), m;
    if (type !== 'titles') {
      if ((m = base.match(/^(?:vol(?:ume)?\.?\s*[\d.]+\s+)?ch(?:apter)?\.?\s*(\d+(?:\.\d+)*)\s*[-–:]?\s*(.*)$/i))) return { label: 'Chapter ' + m[1], num: m[1], sub: m[2] || '', kind: 'chapter' };
      if ((m = base.match(/^vol(?:ume)?\.?\s*(\d+(?:\.\d+)*)\s*[-–:]?\s*(.*)$/i))) return { label: 'Volume ' + m[1], num: m[1], sub: m[2] || '', kind: 'volume' };
    }
    return { label: base === 'Ranma 12' ? 'Ranma ½' : base, num: '', sub: '', kind: type === 'titles' ? 'title' : 'special' };
  }
  function segs(s) { return (String(s).toLowerCase().match(/\d+|[^\d]+/g) || []).map(function (x) { return /^\d/.test(x) ? Number(x) : x; }); }
  function natural(a, b) {
    var x = segs(a), y = segs(b);
    for (var i = 0; i < Math.max(x.length, y.length); i++) {
      if (x[i] === undefined) return -1; if (y[i] === undefined) return 1;
      if (x[i] === y[i]) continue;
      if (typeof x[i] === typeof y[i]) return x[i] < y[i] ? -1 : 1;
      return typeof x[i] === 'number' ? -1 : 1;
    }
    return 0;
  }
  /* Whole numbers absent between the first and last label. Reported as "not found", never as proof of what was published. */
  function gaps(nums) {
    var have = {}, max = 0, out = [];
    nums.forEach(function (n) { var k = parseInt(n, 10); if (k) { have[k] = 1; max = Math.max(max, k); } });
    for (var i = 1; i < max; i++) if (!have[i]) out.push(i);
    return out;
  }

  /* ---- Page coverage kept as ranges: "1-4,9" ---- */
  function parseCov(s, n) {
    var set = {};
    String(s || '').split(',').forEach(function (r) {
      var m = r.match(/^(\d+)(?:-(\d+))?$/); if (!m) return;
      var a = Number(m[1]), b = Math.min(Number(m[2] || m[1]), n || 5000);
      for (var i = Math.max(1, a); i <= b; i++) set[i] = 1;
    });
    return set;
  }
  function fmtCov(set) {
    var k = Object.keys(set).map(Number).sort(function (a, b) { return a - b; }), out = [], i = 0;
    while (i < k.length) { var j = i; while (k[j + 1] === k[j] + 1) j++; out.push(i === j ? '' + k[i] : k[i] + '-' + k[j]); i = j + 1; }
    return out.join(',');
  }
  function union(a, b, n) { var s = parseCov(a, n), t = parseCov(b, n); for (var k in t) s[k] = 1; return fmtCov(s); }
  function covCount(s, n) { return Object.keys(parseCov(s, n)).length; }

  /* ---- Percentages. Rounded down, so 100% only ever means complete ---- */
  function pct(done, total) {
    if (!total) return '—';
    if (done >= total) return '100%';
    var v = Math.floor(1000 * done / total) / 10;
    return (v === 0 && done > 0 ? '<0.1' : String(v)) + '%';
  }
  function state(p) { return p && p.d ? 'done' : p && (p.p > 0 || p.c) ? 'reading' : 'new'; }
  function itemFrac(p) { return !p ? 0 : p.d ? 1 : p.n ? Math.min(0.99, covCount(p.c, p.n) / p.n) : 0; }
  function itemPct(p) { return !p ? '0%' : p.d ? '100%' : p.n ? Math.min(99, Math.floor(100 * covCount(p.c, p.n) / p.n)) + '%' : p.p ? 'Page ' + p.p : '0%'; }

  /* Completed available items / available items, at every level. Partly read items do not inflate the number. */
  function totals(lib, prog) {
    var t = { all: { d: 0, n: 0, r: 0 }, s: {}, v: {}, done: 0 };
    lib.series.forEach(function (s) { t.s[s.id] = { d: 0, n: 0, r: 0 }; });
    lib.volumes.forEach(function (v) { t.v[v.id] = { d: 0, n: 0, r: 0 }; });
    lib.items.forEach(function (i) {
      var st = state(prog[i.id]), done = st === 'done';
      if (done) t.done++;
      if (!i.ok) return;
      [t.all, t.s[i.s], i.v && t.v[i.v]].forEach(function (x) { if (x) { x.n++; if (done) x.d++; else if (st === 'reading') x.r++; } });
    });
    return t;
  }

  var RANKS = [[0, 'New Reader'], [10, 'Casual Reader'], [50, 'Bookworm'], [100, 'Dedicated Reader'], [250, 'Manga Explorer'], [500, 'Manga Enthusiast'], [1000, 'Manga Master'], [2000, 'Manga Elite'], [3468, 'Chronicle Veteran']];
  function rank(n) {
    var i = 0; while (RANKS[i + 1] && n >= RANKS[i + 1][0]) i++;
    var nx = RANKS[i + 1];
    return { level: i + 1, name: RANKS[i][1], from: RANKS[i][0], next: nx ? { at: nx[0], name: nx[1] } : null };
  }

  var BADGES = [
    ['first', 'First Chapter', 'Finish your first chapter', 1], ['c10', 'Bookworm', 'Finish 10 chapters or volumes', 10], ['c50', 'Dedicated Reader', 'Finish 50', 50],
    ['c100', 'Century Reader', 'Finish 100', 100], ['c500', 'Manga Marathon', 'Finish 500', 500], ['c1000', 'Manga Master', 'Finish 1,000', 1000], ['c2000', 'Manga Elite', 'Finish 2,000', 2000],
    ['vol1', 'Volume Master', 'Finish a full volume'], ['vol10', 'Volume Collector', 'Finish 10 full volumes'],
    ['half', 'Halfway Hero', 'Reach half of a series', 0, 1], ['caught', 'Caught Up', 'Read everything available in a series', 0, 1], ['legend', 'Series Legend', 'Finish a complete series with nothing missing', 0, 1],
    ['fan', 'Series Reader', 'Finish 10 in one series', 0, 1],
    ['libcaught', 'Library Caught Up', 'Read everything available in the library'], ['chronicle', 'Chronicle Legend', 'Finish a library that is complete, with nothing missing']
  ].map(function (b) { return { code: b[0], title: b[1], how: b[2], at: b[3] || 0, scoped: !!b[4] }; });
  function badge(code) { return BADGES.filter(function (b) { return b.code === code; })[0]; }

  /* A real volume: all its available items finished, nothing unavailable. Grouping folders and ONGOING do not count; a single-PDF volume does. */
  function fullVolumes(lib, prog, t) {
    var bad = {}, n = 0;
    lib.items.forEach(function (i) { if (!i.ok && i.v) bad[i.v] = 1; if (i.ok && i.kind === 'volume' && state(prog[i.id]) === 'done') n++; });
    lib.volumes.forEach(function (v) { var x = t.v[v.id]; if (v.kind === 'volume' && x.n && x.d === x.n && !bad[v.id]) n++; });
    return n;
  }
  /* Returns every badge the current state deserves; the caller keeps only new ones, so nothing is ever awarded twice. */
  function deserved(lib, prog) {
    var t = totals(lib, prog), out = [], bad = {}, vols = fullVolumes(lib, prog, t);
    function add(code, scope, d, n) { out.push({ code: code, scope: scope || '', d: d, n: n }); }
    BADGES.forEach(function (b) { if (b.at && t.done >= b.at) add(b.code, '', t.done, b.at); });
    if (vols >= 1) add('vol1', '', vols, 1); if (vols >= 10) add('vol10', '', vols, 10);
    lib.items.forEach(function (i) { if (!i.ok) bad[i.s] = 1; });
    var whole = lib.series.length > 0;
    lib.series.forEach(function (s) {
      var x = t.s[s.id], clean = s.status === 'complete' && !(s.gaps || []).length && !bad[s.id];
      if (!clean) whole = false;
      if (!x.n) return;
      if (x.d >= 10) add('fan', s.id, x.d, x.n);
      if (x.d * 2 >= x.n) add('half', s.id, x.d, x.n);
      if (x.d === x.n) add(clean ? 'legend' : 'caught', s.id, x.d, x.n);
    });
    if (t.all.n && t.all.d === t.all.n) add(whole ? 'chronicle' : 'libcaught', '', t.all.d, t.all.n);
    return out;
  }

  /* ---- One reading event merged into one record. Safe to repeat and safe out of order ---- */
  function merge(old, e, now) {
    var p = {}, k; for (k in (old || {})) p[k] = old[k];
    p.g = p.g || 0;
    if ((e.g || 0) < p.g) return { p: p, stale: true };
    var t = Math.min(Number(e.t) || now, now + 60000);
    if (e.k === 'reset') return { p: { g: p.g + 1, t: t, p: 0, n: p.n || 0 }, reset: true };
    if (e.n > 0 && e.n <= 5000) { if (p.n && p.n !== e.n) p.c = ''; p.n = e.n; }
    if (e.v) p.c = union(p.c, e.v, p.n);
    if (e.p > 0 && t >= (p.t || 0)) { p.p = p.n ? Math.min(e.p, p.n) : e.p; p.t = t; }
    if (!p.t) p.t = t;
    var was = !!p.d;
    if (e.k === 'done' || (p.n && covCount(p.c, p.n) >= p.n)) { if (!p.d) { p.d = t; p.by = e.k === 'done' ? (e.by || 'finish') : 'pages'; } }
    return { p: p, finished: !was && !!p.d };
  }
  return { parseName: parseName, natural: natural, gaps: gaps, union: union, covCount: covCount, pct: pct, state: state, itemPct: itemPct, itemFrac: itemFrac, totals: totals, rank: rank, RANKS: RANKS, BADGES: BADGES, badge: badge, fullVolumes: fullVolumes, deserved: deserved, merge: merge };
})();
