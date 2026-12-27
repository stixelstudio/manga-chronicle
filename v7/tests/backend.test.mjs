import fs from 'node:fs'; import test from 'node:test'; import A from 'node:assert/strict';
await import('../sim/gas.js'); await import('../sim/fixtures.js');
const src = ['shared/rules.js', 'backend/main.js'].map(f => fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8')).join('\n');
(0, eval)(fs.readFileSync(new URL('../shared/rules.js', import.meta.url), 'utf8')); const Rr = globalThis.MCRules;
const KEY = 'k'.repeat(43), SALT = 's'.repeat(43);
export function world(cfg) {
  const D = MCSim.makeDrive(), P = cfg ? cfg(D) : MCFixtures(D), B = MCSim.boot(`var PRIVATE=${JSON.stringify(P)};\n` + src, D, { quiet: true });
  B.cfg = P; B.ok = q => { const r = B.post(q); if (!r.ok) throw Object.assign(Error(r.e.m), { c: r.e.c }); return r.d; }; B.no = (q, c) => { const r = B.post(q); A.equal(r.ok, false, 'should be refused: ' + q.a); if (c) A.equal(r.e.c, c); return r.e; };
  B.host = () => { const code = B.fn('setup'); return B.t = B.ok({ a: 'setup', code, key: KEY, salt: SALT }).token; };
  B.run = a => { let j = B.ok({ a, t: B.t }), n = 0; while (j.state === 'running') { j = B.ok({ a: 'step', t: B.t }); A.ok(++n < 500); } return j; };
  B.ready = () => { B.host(); B.run('sync'); const code = B.ok({ a: 'link', t: B.t }).code; B.code = code; return B.r = B.ok({ a: 'unlock', code }).token; };
  B.lib = () => { const L = B.ok({ a: 'boot', t: B.r || B.t }).lib; return { ...L, items: L.items.map(i => ({ id: i[0], s: i[1], v: i[2], label: i[3], sub: i[4], kind: i[5], ok: i[8], fresh: i[7] })) }; };
  let n = 0; B.ev = (i, o, t = B.r) => B.ok({ a: 'events', t, events: [{ id: 'e' + ++n, i, t: Date.now(), g: 0, k: 'page', ...o }] }); return B;
}
const inS = (L, t) => { const s = L.series.find(x => x.title === t); return L.items.filter(i => i.s === s.id); };

test('G1 access: roles, wrong codes, revoke, lockout', () => {
  const B = world(); B.no({ a: 'boot' }, 'signin'); B.no({ a: 'setup', code: 'AAAAAAAAAA', key: KEY, salt: SALT }, 'wrong'); B.ready();
  B.no({ a: 'setup', code: 'x', key: KEY, salt: SALT }, 'forbidden');
  for (const a of ['overview', 'sync', 'edit', 'backup', 'restore', 'link', 'revoke', 'scan', 'add', 'cover', 'migrate', 'issues', 'step', 'fixCovers', 'backups']) { B.no({ a, t: B.r }, 'forbidden'); B.no({ a }, 'signin'); }
  for (const a of ['open', 'media', 'covers', 'events', 'me', 'flag', 'prefs', 'oldLocal', 'seen']) B.no({ a }, 'signin');
  B.no({ a: 'open', t: B.r, id: 'guessedguessed' }, 'missing'); B.no('{"a":"__proto__"}'); B.no('not json');
  B.ok({ a: 'link', t: B.t }); B.no({ a: 'unlock', code: B.code }, 'wrong'); B.ok({ a: 'boot', t: B.r });
  B.ok({ a: 'revoke', all: 1, t: B.t }); B.no({ a: 'boot', t: B.r }, 'signin'); B.ok({ a: 'boot', t: B.t });
  for (let i = 0; i < 6; i++) B.post({ a: 'login', key: 'x' }); B.no({ a: 'login', key: KEY }, 'locked');
  B.fn('resetHostPassword'); B.no({ a: 'overview', t: B.t }, 'signin');
});
test('G1 privacy: no Drive id, folder id or token reaches the reader; parts need a session and a known item', () => {
  const B = world(); B.ready(); const L = B.lib(), i = L.items[0]; const o = B.ok({ a: 'open', t: B.r, id: i.id }), all = JSON.stringify([B.ok({ a: 'boot', t: B.r }), { ...o, parts: 0 }, B.ok({ a: 'overview', t: B.t }), B.ok({ a: 'issues', t: B.t })]);
  for (const id of B.D.F.keys()) A.ok(!all.includes(id), 'leaked ' + id); A.ok(!all.includes('SIM-OWNER-TOKEN'));
B.ok({ a: 'media', t: B.r, id: i.id, r: [[0, 10]] }); B.no({ a: 'media', id: i.id, r: [[0, 10]] }, 'signin'); B.no({ a: 'media', t: B.r, id: 'guessedguessed', r: [[0, 10]] }, 'missing'); B.no({ a: 'media', t: B.r, id: i.id, r: [[9e9, 9e9 + 5]] }, 'range'); B.no({ a: 'media', t: B.r, id: i.id, r: [] }, 'range');
});
test('media parts rebuild the original PDF exactly', () => {
  const big = MCSim.pdf('Big', 'x', 60, 10), pad = new Uint8Array(4_000_000).fill(37); const B = world(D => { const c = MCFixtures(D); D.pdf(c.sources[0].root, 'Chapter 99.pdf', { meta: { make: null, bytes: Uint8Array.from([...big, ...pad]) } }, 'bigbigbigbigbigbigbigbigbigbigbig1'); return c; }); B.ready();
  const it = B.lib().items.find(i => i.label === 'Chapter 99'), o = B.ok({ a: 'open', t: B.r, id: it.id }), buf = Buffer.alloc(o.size); for (const p of o.parts) Buffer.from(p.d, 'base64').copy(buf, p.a);
  for (let a = 1572864; a < o.size; a += 1e6) Buffer.from(B.ok({ a: 'media', t: B.r, id: it.id, r: [[a, Math.min(a + 1e6, o.size)]] })[0], 'base64').copy(buf, a);
  A.equal(Buffer.compare(buf, Buffer.from(B.D.F.get('bigbigbigbigbigbigbigbigbigbigbig1').bytes)), 0);
});
test('G3 source files are never written, moved or deleted; the token can only write its own files', () => {
  const B = world(); B.ready(); B.run('fixCovers'); B.ok({ a: 'backup', t: B.t }); const orig = new Set([...B.D.F.values()].filter(f => !f.mine).map(f => f.id));
  for (const [m, u] of B.D.log) if (m !== 'get') A.ok(m === 'post' || ![...orig].some(i => u.includes(i)), m + u); A.ok(!B.D.log.some(l => l[0] === 'delete'));
  const man = JSON.parse(fs.readFileSync(new URL('../backend/appsscript.json', import.meta.url))); A.ok(!man.oauthScopes.includes('https://www.googleapis.com/auth/drive'));
});
test('order: decimals stay text, volumes numeric, ONGOING last; gaps, empty folder, grouping folders', () => {
  const B = world(); B.ready(); const L = B.lib(); A.deepEqual(inS(L, 'Moon Courier').map(i => i.label.slice(8)), ['1', '2', '3', '4', '5', '6', '7', '8', '9', '9.1', '9.2', '9.10']);
  A.deepEqual(L.volumes.filter(v => v.s === L.series[1].id).map(v => v.title).slice(-2), ['Volume 6', 'ONGOING']); A.deepEqual(L.series.find(s => /Long/.test(s.title)).gaps, [4, 5, 8, 9]);
  A.equal(inS(L, 'Paper Garden')[1].sub, 'Rain Letter'); A.equal(L.volumes.find(v => v.title === 'Volume 1-10').kind, 'group'); const is = B.ok({ a: 'issues', t: B.t }); A.ok(is.some(x => x.k === 'empty' && /ONGOING/.test(x.m)));
});
test('G5 progress: percentages, coverage, merge, duplicate, reset generation, second device, isolated profile', () => {
  const B = world(); B.ready(); const L = B.lib(), [a, b] = inS(L, 'Moon Courier');
  let r = B.ev(a.id, { p: 9, n: 20, v: '1-9' }); A.equal(Rr.itemPct(r.items[a.id]), '45%'); r = B.ev(a.id, { p: 20, n: 20, v: '20' }); A.equal(r.items[a.id].d, undefined); A.equal(Rr.itemPct(r.items[a.id]), '50%'); A.equal(r.items[a.id].p, 20);
  const dev2 = B.ok({ a: 'unlock', code: B.code }).token; r = B.ev(a.id, { p: 12, n: 20, v: '10-19', t: Date.now() - 60000 }, dev2); A.equal(r.items[a.id].p, 20, 'older cursor loses'); A.ok(r.items[a.id].d, 'union of both devices completes'); A.deepEqual(r.won.map(x => x[0]), ['first']);
  const e = { id: 'same', i: b.id, k: 'done', t: Date.now(), g: 0, s: 30 }; r = B.ok({ a: 'events', t: B.r, events: [e, e] }); A.equal(r.dup, 1); const s1 = r.secs; r = B.ok({ a: 'events', t: B.r, events: [e] }); A.equal(r.secs, s1); A.equal(r.won.length, 0);
  r = B.ev(b.id, { k: 'reset' }); A.equal(r.items[b.id].g, 1); r = B.ev(b.id, { k: 'done', g: 0 }, dev2); A.equal(r.stale, 1); A.equal(r.items[b.id].d, undefined); r = B.ev(b.id, { p: 2, n: 9, v: '1-2', g: 1 }, dev2); A.equal(r.items[b.id].p, 2);
  const links = JSON.parse(B.S.P.get('LINKS')); links.push({ id: 'g', h: Buffer.from(MCSim.sha256(new TextEncoder().encode('GUESTGUEST'))).toString('base64url'), p: 'guest1', t: 1 }); B.S.P.set('LINKS', JSON.stringify(links)); const g = B.ok({ a: 'unlock', code: 'guest-guest' }).token;
  A.deepEqual(B.ok({ a: 'boot', t: g }).me.items, {}); B.ev(L.items[5].id, { k: 'done' }, g); A.equal(B.ok({ a: 'boot', t: B.r }).me.items[L.items[5].id], undefined);
});
test('rules: no false 100%, zero total, item-weighted totals', () => {
  A.equal(Rr.pct(3467, 3468), '99.9%'); A.equal(Rr.pct(99999, 100000), '99.9%'); A.equal(Rr.pct(6, 10), '60%'); A.equal(Rr.pct(0, 0), '—'); A.equal(Rr.pct(100, 101), '99%'); A.equal(Rr.pct(1, 3468), '<0.1%'); A.equal(Rr.pct(5, 5), '100%');
  A.equal(Rr.rank(9).name, 'New Reader'); A.equal(Rr.rank(3468).name, 'Chronicle Veteran'); A.equal(Rr.rank(3468).next, null); A.equal(Rr.union('1-3,9', '3-5'), '1-5,9');
});
test('G6 badges: volume, complete vs caught up, kept after new chapters, never twice', () => {
  const B = world(); B.ready(); let L = B.lib(), won = []; const all = t => inS(L, t).forEach(i => won.push(...B.ev(i.id, { k: 'done' }).won.map(x => x[0]))), s = t => L.series.find(x => x.title === t).id;
  all('Moon Courier'); A.ok(won.includes('vol1')); A.ok(won.includes('legend:' + s('Moon Courier'))); A.ok(!won.some(k => k.startsWith('caught')));
  all('Tide Runners'); A.ok(won.includes('caught:' + s('Tide Runners'))); A.ok(!won.includes('legend:' + s('Tide Runners')));
  all('Robo Neighbour Long Tales'); A.ok(won.includes('caught:' + s('Robo Neighbour Long Tales'))); A.equal(new Set(won).size, won.length, 'duplicates'); const n = won.length;
  B.D.pdf([...B.D.F.values()].find(f => f.name === 'ONGOING').id, 'Chapter 62.pdf', {}, 'newnewnewnewnewnewnewnewnewnew123'); const j = B.run('sync'); A.equal(j.result.added, 1); L = B.lib(); A.equal(inS(L, 'Tide Runners').at(-1).fresh, 1);
  const me = B.ok({ a: 'boot', t: B.r }).me, t = Rr.totals(L, me.items); A.equal(Rr.pct(t.s[s('Tide Runners')].d, t.s[s('Tide Runners')].n), '98.3%'); A.ok(me.earned['caught:' + s('Tide Runners')]);
  B.ev(inS(L, 'Tide Runners').at(-1).id, { k: 'done' }).won.forEach(x => won.push(x[0])); A.equal(won.length, n);
});
test('G7 sync: repeat is a no-op; lost access keeps catalogue and progress; rename keeps id', () => {
  const B = world(); B.ready(); const L = B.lib(), a = inS(L, 'Moon Courier')[0]; B.ev(a.id, { k: 'done' }); let j = B.run('sync'); A.deepEqual([j.result.added, j.result.changed, j.result.lost], [0, 0, 0]);
  B.D.deny.add(B.cfg.sources[0].root); j = B.run('sync'); A.equal(j.state, 'partial'); A.equal(j.result.lost, 12); let M = B.lib(); A.equal(M.items.length, L.items.length); B.no({ a: 'open', t: B.r, id: a.id }, 'missing'); A.ok(B.ok({ a: 'boot', t: B.r }).me.items[a.id].d); A.ok(B.ok({ a: 'issues', t: B.t }).some(x => x.k === 'access'));
  B.D.deny.clear(); [...B.D.F.values()].find(f => f.name === 'Chapter 3.pdf').name = 'Chapter 3 New Name.pdf'; j = B.run('sync'); A.equal(j.result.lost, 0); M = B.lib(); A.equal(M.items.length, L.items.length); A.ok(M.items.some(i => i.sub === 'New Name'));
});
test('G7 covers: reuse old cache, make missing, override survives sync, failures counted', () => {
  const B = world(); const s = [...B.D.F.values()].filter(f => f.source); B.D.add({ name: s[0].id + '.webp', parents: [B.cfg.coverCache], mimeType: 'image/webp', bytes: Uint8Array.from('RIFF0000WEBPVP8 ', c => c.charCodeAt(0)) }); s[1].nothumb = true; B.ready();
  const j = B.run('fixCovers'); A.equal(j.state, 'done'); A.equal(j.reused, 1); A.equal(j.failed, 1); const L = B.lib(), ser = L.series[0].id; const c = B.ok({ a: 'covers', t: B.r, ids: [ser, L.items[0].id, L.volumes[0].id] }); A.equal(Object.keys(c).length, 3); A.match(c[ser], /^data:image\/webp/); A.match(B.ok({ a: 'art', t: B.r, id: ser }).img, /^data:image\//); A.equal(B.ok({ a: 'art', t: B.r, id: '../../../drive/' }).img, ''); A.equal(B.ok({ a: 'art', t: B.r, id: 'aaaaaaaaaaaaaa' }).img, ''); B.no({ a: 'art', id: ser }, 'signin');
  const png = Buffer.from('89504e470d0a1a0a00', 'hex').toString('base64'); B.ok({ a: 'cover', t: B.t, id: ser, data: png }); B.run('sync'); A.match(B.ok({ a: 'covers', t: B.r, ids: [ser] })[ser], /^data:image\/png/); B.no({ a: 'cover', t: B.t, id: ser, data: Buffer.from('<svg onload=x>').toString('base64') }, 'value');
});
test('G8 add: folder preview then add; single PDF into a series; refuses other links and repeats', () => {
  const B = world(); B.ready(); const f = B.D.add({ name: 'New Story' }, 'n'.repeat(33)); for (const k of [1, 2, 4]) B.D.pdf(f, `Chapter ${k}.pdf`); B.D.pdf(f, 'Extra.pdf'); const link = 'https://drive.google.com/drive/folders/' + f + '?usp=sharing';
  const p = B.ok({ a: 'scan', t: B.t, link }); A.deepEqual([p.count, p.type, p.gaps, p.unclear], [4, 'chapters', [3], ['Extra.pdf']]); let j = B.ok({ a: 'add', t: B.t, link }); while (j.state === 'running') j = B.ok({ a: 'step', t: B.t }); A.equal(j.result.added, 4); A.equal(B.lib().series.length, 7); B.no({ a: 'scan', t: B.t, link }, 'dup');
  for (const l of ['https://evil.example/drive/folders/' + f, 'http://169.254.169.254/', 'javascript:1', '']) B.no({ a: 'scan', t: B.t, link: l }, 'link');
  const one = B.D.pdf('elsewhere', 'Solo Tale.pdf'), d = B.lib().series.find(s => s.title === 'Discover').id; j = B.ok({ a: 'add', t: B.t, link: `https://drive.google.com/file/d/${one}/view`, series: d }); while (j.state === 'running') j = B.ok({ a: 'step', t: B.t }); A.ok(B.lib().items.some(i => i.label === 'Solo Tale' && i.s === d)); j = B.run('sync'); A.equal(j.result.lost, 0);
});
test('host edit with undo, hide, backup, restore, damaged backup', () => {
  const B = world(); B.ready(); const L = B.lib(), s = L.series[0], i = L.items[0]; let r = B.ok({ a: 'edit', t: B.t, id: s.id, set: { title: 'My <b>Title' } }); A.equal(r.lib.series[0].title, 'My  b Title'); B.ok({ a: 'edit', t: B.t, id: s.id, set: r.was }); A.equal(B.lib().series[0].title, s.title);
  B.ev(i.id, { k: 'done' }); const b = B.ok({ a: 'backup', t: B.t }); B.ok({ a: 'edit', t: B.t, id: s.id, set: { hide: 1 } }); A.equal(B.lib().series.length, 5); B.ev(L.items.at(-1).id, { k: 'done' }); B.ev(i.id, { k: 'reset' });
  A.deepEqual(B.ok({ a: 'restore', t: B.t, id: b.id }).then.read, 1); B.ok({ a: 'restore', t: B.t, id: b.id, apply: 1 }); A.equal(B.lib().series.length, 6); A.ok(B.ok({ a: 'boot', t: B.r }).me.items[i.id].d); A.equal(B.ok({ a: 'backups', t: B.t }).length, 2);
  const f = B.D.F.get(b.id); f.bytes = new TextEncoder().encode(new TextDecoder().decode(f.bytes).replace('Moon', 'Noom')); B.no({ a: 'restore', t: B.t, id: b.id, apply: 1 }, 'damaged'); A.ok(!JSON.stringify([...B.S.P]).includes(KEY)); B.no({ a: 'restore', t: B.t, id: i.id }, 'missing');
});
test('G9 V6 progress: matched by file, page kept, no coverage invented, silent badges, never overwrites newer', () => {
  const B = world(); const s = [...B.D.F.values()].filter(f => f.source), prog = Object.fromEntries(s.slice(0, 11).map((f, k) => [f.id, k < 10 ? { done: true, page: 12, total: 12, t: 1000 + k } : { page: 5, far: 9, total: 14, t: 5000 }])); prog.unknownunknown1 = { page: 2 };
  B.D.add({ name: 'manga-chronicle-progress-v6.json', parents: [B.cfg.coverCache], mimeType: 'application/json', bytes: new TextEncoder().encode(JSON.stringify({ progress: prog })) }); B.ready();
  A.deepEqual(B.ok({ a: 'migrate', t: B.t }), { found: 11, done: 10, open: 1, unknown: 1 }); A.equal(B.ok({ a: 'migrate', t: B.t, apply: 1 }).added, 11); const me = B.ok({ a: 'boot', t: B.r }).me, o = Object.values(me.items).find(p => !p.d); A.deepEqual([o.p, o.n, o.c], [5, 14, undefined]); A.ok(me.earned.c10.seen); A.equal(B.ok({ a: 'migrate', t: B.t, apply: 1 }).added, 0);
  A.equal(B.ok({ a: 'oldLocal', t: B.r, progress: { [s[20].id]: { page: 3, t: 5 } } }).added, 1);
});
test('Drive busy: retried, then succeeds; hourly timer syncs and prepares covers alone', () => {
  const B = world(); let n = 0; B.D.fail = () => ++n % 3 === 0 ? 503 : 0; B.host(); B.fn('hourly'); A.equal(B.lib().items.length, [...B.D.F.values()].filter(f => f.source).length); B.D.fail = null; B.fn('hourly'); A.equal(B.ok({ a: 'overview', t: B.t }).items.cover, B.lib().items.length);
});
