/* Manga Chronicle ONE backend. Google Apps Script web app, runs as the library owner.
   Source PDFs are only ever read. The script can write only to files it created itself (drive.file scope). */
var VERSION = '7.1.0', API = 'https://www.googleapis.com/', FOLDER = 'application/vnd.google-apps.folder';
var READER_DAYS = 180, HOST_HOURS = 12, MAX_CHUNK = 3 * 1024 * 1024, NS = 'Manga Chronicle ONE v7';

/* ================= Entry points ================= */
function doGet() { return out({ ok: true, d: { app: 'Manga Chronicle ONE', version: VERSION } }); }
function doPost(e) {
  try {
    var q = JSON.parse(e.postData.contents), r = ROUTES[q.a];
    if (!r) throw err('unknown', 'Unknown request.');
    var ses = null;
    if (r[0]) { ses = session(q.t); if (r[0] === 2 && ses.r !== 'host') throw err('forbidden', 'Enter the host password to do this.'); }
    return out({ ok: true, d: r[1](q, ses) });
  } catch (x) {
    if (!x.c) console.error(x.stack || x);
    return out({ ok: false, e: { c: x.c || 'server', m: x.c ? x.message : 'Something went wrong on the server. Try again.' } });
  }
}
function out(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
function err(c, m) { var x = new Error(m); x.c = c; return x; }

/* Run once from the editor. Shows a one-time code used to choose the host password in the app. */
function setup() {
  drive('drive/v3/about?fields=user(emailAddress)');
  folder();
  ScriptApp.getProjectTriggers().forEach(function (t) { ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('hourly').timeBased().everyHours(1).create();
  return newHostCode();
}
/* Run from the editor if the host password is forgotten. */
function resetHostPassword() { props().deleteProperty('HOST'); dropSessions(function (s) { return s.r === 'host'; }); return newHostCode(); }
function newHostCode() {
  var c = code(10); props().setProperty('SETUP', hash(c)); props().deleteProperty('RL');
  console.log('One-time setup code: ' + c.replace(/(.{5})/, '$1-') + '\nEnter it in Manga Chronicle, then choose your password.');
  return c;
}
/* Hourly timer: finishes waiting jobs and checks the library once a day. */
function hourly() {
  var end = Date.now() + 240000, j = job();
  if (!j || j.state !== 'running') {
    var last = Number(props().getProperty('LASTSYNC') || 0);
    if (Date.now() - last > 23 * 3600000) j = startSync(null); else if (coversTodo() > 0) j = startCovers(false); else return;
  }
  while (j && j.state === 'running' && Date.now() < end) j = stepJob();
}

/* ================= Small helpers ================= */
function props() { return PropertiesService.getScriptProperties(); }
function b64url(bytes) { return Utilities.base64EncodeWebSafe(bytes).replace(/=+$/, ''); }
function hash(s) { return b64url(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(s), Utilities.Charset.UTF_8)); }
function hmac(s) { var k = props().getProperty('KEY'); if (!k) { k = random(); props().setProperty('KEY', k); } return b64url(Utilities.computeHmacSha256Signature(String(s), k)); }
function random() { return hash([Utilities.getUuid(), Utilities.getUuid(), Utilities.getUuid(), Date.now()].join('|')); }
function code(n) { var A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789', s = '', b = []; while (s.length < n) { if (!b.length) b = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, Utilities.getUuid() + Utilities.getUuid(), Utilities.Charset.UTF_8); s += A[(b.pop() + 256) % 32]; } return s; }
function same(a, b) { if (!a || !b || a.length !== b.length) return false; var d = 0; for (var i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; }
function sid(src) { return hash('mc7:' + src).slice(0, 14); } // same file, same id, on every deployment
function locked(fn) { var l = LockService.getScriptLock(); if (!l.tryLock(25000)) throw err('busy', 'The library is busy. Try again in a moment.'); try { return fn(); } finally { l.releaseLock(); } }
function text(s, n) { return String(s === undefined || s === null ? '' : s).replace(/[\u0000-\u001f<>]/g, ' ').trim().slice(0, n || 200); }

/* ================= Google Drive ================= */
function reqOf(path, o) {
  o = o || {}; var h = { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() }; for (var k in (o.headers || {})) h[k] = o.headers[k];
  var r = { url: /^https:/.test(path) ? path : API + path, method: o.method || 'get', headers: h, muteHttpExceptions: true };
  if (o.payload !== undefined) { r.payload = o.payload; r.contentType = o.type || 'application/json'; }
  return r;
}
function many(reqs) {
  var res = new Array(reqs.length), todo = reqs.map(function (_, i) { return i; });
  for (var n = 0; todo.length; n++) {
    var got = UrlFetchApp.fetchAll(todo.map(function (i) { return reqs[i]; })), again = [];
    got.forEach(function (r, k) { var c = r.getResponseCode(); res[todo[k]] = r; if (n < 3 && (c === 429 || c >= 500 || (c === 403 && /rateLimit/i.test(r.getContentText())))) again.push(todo[k]); });
    todo = again; if (todo.length) Utilities.sleep(600 * Math.pow(2, n));
  }
  return res;
}
function check(r) {
  var c = r.getResponseCode(); if (c < 300) return r;
  if (c === 404) throw err('missing', 'This file is not available in Google Drive.');
  if (c === 403) throw err('denied', 'Google Drive does not allow access to this file.');
  if (c === 401) throw err('source', 'The Google Drive connection needs to be renewed by the host.');
  if (c === 429 || c >= 500) throw err('busy', 'Google Drive is busy. Try again in a minute.');
  throw err('drive', 'Google Drive returned an error (' + c + ').');
}
function drive(path, o) { return check(many([reqOf(path, o)])[0]); }
function driveJson(path, o) { return JSON.parse(drive(path, o).getContentText()); }
function listPath(q, fields, page, size) { return 'drive/v3/files?supportsAllDrives=true&includeItemsFromAllDrives=true&pageSize=' + (size || 1000) + '&fields=' + encodeURIComponent('nextPageToken,files(' + fields + ')') + '&q=' + encodeURIComponent(q) + (page ? '&pageToken=' + encodeURIComponent(page) : ''); }
function listAll(q, fields) { var a = [], p; do { var d = driveJson(listPath(q, fields, p)); a = a.concat(d.files || []); p = d.nextPageToken; } while (p); return a; }

/* Private folder for this app's own files: inside the existing Cover Cache, or My Drive if Google refuses that. */
function folder() {
  var id = props().getProperty('FOLDER'); if (id) return id;
  var mk = function (parent) { return many([reqOf('drive/v3/files?fields=id', { method: 'post', payload: JSON.stringify({ name: NS, mimeType: FOLDER, parents: parent ? [parent] : undefined }) })])[0]; };
  var old = listAll("name = '" + NS + "' and mimeType = '" + FOLDER + "' and 'me' in owners and trashed = false", 'id')[0];
  if (old) id = old.id; else { var r = mk(PRIVATE.coverCache); if (r.getResponseCode() >= 300) r = mk(null); id = JSON.parse(check(r).getContentText()).id; }
  props().setProperty('FOLDER', id); return id;
}
function upload(name, mime, bytes) {
  var b = 'mc7' + Utilities.getUuid(), head = '--' + b + '\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n' + JSON.stringify({ name: name, mimeType: mime, parents: [folder()] }) + '\r\n--' + b + '\r\nContent-Type: ' + mime + '\r\n\r\n';
  return reqOf('upload/drive/v3/files?uploadType=multipart&fields=id', { method: 'post', type: 'multipart/related; boundary=' + b, payload: Utilities.newBlob(head).getBytes().concat(bytes, Utilities.newBlob('\r\n--' + b + '--').getBytes()) });
}
/* JSON documents: library (private), public library, covers, progress per profile, job */
var MEM = {};
function fileId(name) {
  var k = 'F:' + name, id = props().getProperty(k); if (id) return id;
  var f = listAll("name = '" + name + "' and '" + folder() + "' in parents and trashed = false", 'id')[0];
  if (f) props().setProperty(k, f.id); return f ? f.id : null;
}
function read(name, dflt) { if (MEM[name]) return MEM[name]; var id = fileId(name); return (MEM[name] = id ? JSON.parse(drive('drive/v3/files/' + id + '?alt=media').getContentText('UTF-8')) : dflt); }
function write(name, o) {
  MEM[name] = o; var id = fileId(name), s = JSON.stringify(o);
  if (id) drive('upload/drive/v3/files/' + id + '?uploadType=media&fields=id', { method: 'patch', payload: s });
  else props().setProperty('F:' + name, JSON.parse(check(many([upload(name, 'application/json', Utilities.newBlob(s).getBytes())])[0]).getContentText()).id);
}

/* ================= Access ================= */
function guard(fn) { // wrong codes slow down, then pause sign-in for everyone who is not already signed in
  var rl = JSON.parse(props().getProperty('RL') || '{"n":0,"u":0}');
  if (Date.now() < rl.u) throw err('locked', 'Too many wrong tries. Wait ' + Math.ceil((rl.u - Date.now()) / 60000) + ' minutes.');
  var ok = fn(); if (ok) { props().deleteProperty('RL'); return ok; }
  rl.n++; if (rl.n >= 6) { rl.u = Date.now() + Math.min(60, 10 * Math.pow(2, rl.n - 6)) * 60000; }
  props().setProperty('RL', JSON.stringify(rl)); Utilities.sleep(500);
  throw err('wrong', 'That code or password is not correct.');
}
function open_(role, profile, device, linkId) {
  prune(); var t = random() + random().slice(0, 10), x = Date.now() + (role === 'host' ? HOST_HOURS * 3600000 : READER_DAYS * 86400000);
  props().setProperty('S:' + hash(t), JSON.stringify({ r: role, p: profile, x: x, c: Date.now(), n: text(device, 40), l: linkId || '' }));
  return { token: t, role: role, until: x };
}
/* The host is also the reader, so one password sets up both on a new device. */
function hostIn(q) { var r = open_('host', 'owner', q.device); if (!q.reading) r.reader = open_('reader', 'owner', q.device).token; return r; }
function session(t) {
  var k = 'S:' + hash(t || ''), v = t && props().getProperty(k); if (!v) throw err('signin', 'Open your private link or enter your code.');
  var s = JSON.parse(v); if (s.x < Date.now()) { props().deleteProperty(k); throw err('signin', s.r === 'host' ? 'Host access ended. Enter the password again.' : 'This device needs your private code again.'); }
  s.k = k; return s;
}
function eachSession(fn) { var a = props().getProperties(); for (var k in a) if (k.indexOf('S:') === 0) fn(k, JSON.parse(a[k])); }
function dropSessions(test) { var n = 0; eachSession(function (k, s) { if (test(s, k)) { props().deleteProperty(k); n++; } }); return n; }
function prune() { dropSessions(function (s) { return s.x < Date.now(); }); }
function links() { return JSON.parse(props().getProperty('LINKS') || '[]'); }
function norm(c) { return String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, ''); }

/* ================= Library ================= */
function blankLib() { return { v: 7, rev: 0, sources: PRIVATE.sources.map(function (s) { return { root: s.root, title: s.title, type: s.type, status: s.status, author: s.author, fan: s.fan, state: 'new' }; }), series: {}, volumes: {}, items: {} }; }
function lib() { return read('library.json', null) || blankLib(); }
function saveLib(L) {
  L.rev++; L.t = Date.now(); write('library.json', L); write('public.json', publicLib(L));
  CacheService.getScriptCache().put('rev', String(L.rev), 21600);
}
/* What the reader's browser receives. No Drive ids, folder names or owner details. */
function publicLib(L) {
  var S = [], V = [], I = [], bySeries = {};
  Object.keys(L.items).forEach(function (id) { var i = L.items[id]; if (!i.hide) (bySeries[i.s] = bySeries[i.s] || []).push(id); });
  Object.keys(L.series).filter(function (id) { return !L.series[id].hide && bySeries[id]; })
    .sort(function (a, b) { return (L.series[a].ord || 0) - (L.series[b].ord || 0) || MCRules.natural(L.series[a].title, L.series[b].title); })
    .forEach(function (id) {
      var s = L.series[id], ids = bySeries[id].sort(function (a, b) { return order(L, L.items[a], L.items[b]); }), seen = {};
      S.push({ id: id, title: s.title2 || s.title, type: s.type, status: s.status, author: s.author || '', fan: s.fan || '', gaps: s.type === 'titles' ? [] : MCRules.gaps(ids.map(function (x) { return L.items[x].num; })) });
      ids.forEach(function (x) {
        var i = L.items[x];
        if (i.v && !seen[i.v]) { seen[i.v] = 1; V.push({ id: i.v, s: id, title: L.volumes[i.v].title2 || L.volumes[i.v].title, kind: L.volumes[i.v].kind }); }
        I.push([x, id, i.v || '', i.title2 || i.label, i.sub || '', i.kind, i.added || 0, i.fresh ? 1 : 0, i.ok ? 1 : 0]);
      });
    });
  return { rev: L.rev, t: L.t, series: S, volumes: V, items: I };
}
function order(L, a, b) {
  var x = a.v ? L.volumes[a.v] : null, y = b.v ? L.volumes[b.v] : null, k = function (v) { return !v ? 0 : v.kind === 'ongoing' ? 1 : 0; };
  return k(x) - k(y) || (x && y ? MCRules.natural(x.title, y.title) : 0) || (a.num && b.num ? 0 : a.num ? -1 : b.num ? 1 : 0) || MCRules.natural(a.num || a.label, b.num || b.label) || MCRules.natural(a.name, b.name);
}
function expand(P) { return { rev: P.rev, t: P.t, series: P.series, volumes: P.volumes, items: P.items.map(function (a) { return { id: a[0], s: a[1], v: a[2], label: a[3], sub: a[4], kind: a[5], ok: a[8] }; }) }; }
function pub() { return read('public.json', { rev: 0, series: [], volumes: [], items: [] }); }

/* ================= Reading progress ================= */
function pfile(p) { return 'progress-' + p + '.json'; }
function progress(p) { return read(pfile(p), null) || { v: 7, rev: 0, items: {}, fav: {}, plan: {}, history: [], earned: {}, seen: [], secs: 0, prefs: {} }; }
function award(P, quiet) {
  var fresh = [];
  MCRules.deserved(expand(pub()), P.items).forEach(function (b) {
    var k = b.code + (b.scope ? ':' + b.scope : ''); if (P.earned[k]) return;
    P.earned[k] = { t: Date.now(), d: b.d, n: b.n, seen: quiet ? 1 : 0 }; fresh.push(k);
  });
  return fresh;
}
function applyEvents(P, events) {
  var known = {}, now = Date.now(), touched = {}, dup = 0, stale = 0, exists = {}; P.seen.forEach(function (x) { known[x] = 1; });
  pub().items.forEach(function (i) { exists[i[0]] = 1; });
  events.slice(0, 300).forEach(function (e) {
    var id = text(e.id, 40); if (!id || !exists[e.i]) return; touched[e.i] = 1;
    if (known[id]) { dup++; return; } known[id] = 1; P.seen.push(id);
    var clean = { k: String(e.k), i: e.i, p: Math.floor(Number(e.p)) || 0, n: Math.floor(Number(e.n)) || 0, v: /^[\d,-]{0,4000}$/.test(e.v || '') ? e.v : '', t: Number(e.t), g: Number(e.g) || 0, by: e.by === 'manual' ? 'manual' : 'finish' };
    var r = MCRules.merge(P.items[e.i], clean, now); if (r.stale) { stale++; return; }
    P.items[e.i] = r.p;
    if (e.s > 0) P.secs += Math.min(Number(e.s), 900);
    if (r.reset) return;
    var h = P.history[0], at = Math.min(Number(e.t) || now, now);
    if (r.finished || !h || h[0] !== e.i) P.history.unshift([e.i, at, r.p.p || 0, r.finished ? 1 : 0]); else { h[1] = at; h[2] = r.p.p || h[2]; }
  });
  P.seen = P.seen.slice(-600); P.history = P.history.slice(0, 400);
  return { touched: Object.keys(touched), dup: dup, stale: stale };
}
function shared(P) { return { rev: P.rev, items: P.items, fav: P.fav, plan: P.plan, history: P.history.slice(0, 120), earned: P.earned, secs: P.secs, prefs: P.prefs }; }
function change(ses, fn) { return locked(function () { var P = progress(ses.p), r = fn(P); P.rev++; write(pfile(ses.p), P); return r; }); }

/* ================= Media ================= */
function source(id) {
  var c = CacheService.getScriptCache(), v = c.get('src:' + id); if (v) return JSON.parse(v);
  var i = lib().items[id]; if (!i || i.hide) throw err('missing', 'This chapter is not in the library.');
  if (!i.ok) throw err('missing', 'This chapter is not available in Google Drive right now.');
  v = { src: i.src, n: i.bytes }; c.put('src:' + id, JSON.stringify(v), 21600); return v;
}
/* A media pass is tied to one signed-in device and one file, and expires. The browser never learns the Drive id. */
function pass(ses, src, size) { var x = Date.now() + 6 * 3600000, body = [scramble(src, ses.k + x), size, x].join('.'); return body + '.' + hmac(body + ses.k); }
function unpass(ses, p) { var a = String(p).split('.'); if (a.length !== 4 || !same(a[3], hmac(a.slice(0, 3).join('.') + ses.k)) || Number(a[2]) < Date.now()) throw err('expired', 'Open the chapter again.'); return { src: scramble(a[0], ses.k + a[2], true), n: Number(a[1]) }; }
function scramble(s, salt, back) {
  var A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_', key = hmac('m1' + salt) + hmac('m2' + salt) + hmac('m3' + salt), o = '';
  for (var i = 0; i < s.length; i++) { var a = A.indexOf(s[i]), k = A.indexOf(key[i % key.length]); if (a < 0) throw err('expired', 'Open the chapter again.'); o += A[(back ? a - k + 64 : a + k) % 64]; }
  return o;
}
function rangeReq(src, a, b) { return reqOf('drive/v3/files/' + encodeURIComponent(src) + '?alt=media&supportsAllDrives=true', { headers: { Range: 'bytes=' + a + '-' + b } }); }
function part(r) { check(r); return Utilities.base64Encode(r.getContent()); }

/* ================= Covers ================= */
function covers() { return read('covers.json', { items: {}, over: {}, fail: {}, legacy: 0 }); }
function coverTarget(L, C, id) { // series or volume -> its own override, else its first item
  if (C.over[id]) return { file: C.over[id] };
  var first = L.items[id] ? id : null;
  if (!first) { var P = pub(); for (var k = 0; k < P.items.length; k++) if (P.items[k][8] && (P.items[k][1] === id || P.items[k][2] === id)) { first = P.items[k][0]; break; } }
  if (!first || L.items[first].hide) return null;
  return C.over[first] ? { file: C.over[first] } : C.items[first] ? { file: C.items[first] } : { src: L.items[first].src };
}
function coverData(ids) {
  var c = CacheService.getScriptCache(), hit = c.getAll(ids.map(function (i) { return 'cv:' + i; })), T = {}, put = {}, res = {};
  ids.forEach(function (i) { var h = hit['cv:' + i]; T[i] = h ? JSON.parse(h) : undefined; });
  if (ids.some(function (i) { return T[i] === undefined; })) { var L = lib(), C = covers(); ids.forEach(function (i) { if (T[i] === undefined) { T[i] = coverTarget(L, C, i); if (T[i]) put['cv:' + i] = JSON.stringify(T[i]); } }); if (Object.keys(put).length) c.putAll(put, 3600); }
  var f = ids.filter(function (i) { return T[i]; }), meta = f.filter(function (i) { return T[i].src; });
  many(meta.map(function (i) { return reqOf('drive/v3/files/' + encodeURIComponent(T[i].src) + '?fields=thumbnailLink&supportsAllDrives=true'); })).forEach(function (r, k) { T[meta[k]].url = r.getResponseCode() < 300 ? thumbUrl(JSON.parse(r.getContentText()).thumbnailLink) : ''; });
  f = f.filter(function (i) { return T[i].file || T[i].url; });
  many(f.map(function (i) { return T[i].file ? reqOf('drive/v3/files/' + T[i].file + '?alt=media') : reqOf(T[i].url); })).forEach(function (r, k) { var m = imageType(r); if (m) res[f[k]] = 'data:' + m + ';base64,' + Utilities.base64Encode(r.getContent()); });
  return res;
}
function thumbUrl(u) { return u && /^https:\/\/[\w.-]+\.(googleusercontent|google)\.com\//.test(u) ? u.replace(/=s\d+$/, '=s480') : ''; }
function imageType(r) { return r.getResponseCode() < 300 ? sniff(r.getContent()) : ''; }
function sniff(b) { var u = function (i) { return (b[i] + 256) % 256; }; return u(0) === 255 && u(1) === 216 ? 'image/jpeg' : u(0) === 137 && u(1) === 80 && u(2) === 78 ? 'image/png' : u(0) === 82 && u(1) === 73 && u(8) === 87 && u(9) === 69 ? 'image/webp' : ''; }
function forgetCovers(ids) { CacheService.getScriptCache().removeAll(ids.map(function (i) { return 'cv:' + i; })); }
function coversTodo() { var C = covers(), I = lib().items, n = 0; for (var id in I) if (I[id].ok && !I[id].hide && !C.items[id] && !C.over[id] && !(C.fail[id] >= 3)) n++; return n; }

/* ================= Jobs. Each step is short; the Studio page or the hourly timer keeps them moving ================= */
function job() { return JSON.parse(props().getProperty('JOB') || 'null'); }
function setJob(j) { j.at = Date.now(); props().setProperty('JOB', JSON.stringify(j)); return j; }
function startSync(only) {
  var L = lib(), src = L.sources.filter(function (s) { return !only || s.root === only; });
  write('sync.json', { queue: src.map(function (s) { return { f: s.root, r: s.root, path: [], top: 1, file: s.file ? 1 : 0 }; }), found: [], empty: [], bad: {}, only: only || '' });
  return setJob({ id: Utilities.getUuid(), type: 'sync', state: 'running', done: 0, total: src.length, note: 'Reading folders', t: Date.now() });
}
function startCovers(retry) {
  var C = covers(); if (retry) { C.fail = {}; write('covers.json', C); }
  return setJob({ id: Utilities.getUuid(), type: 'covers', state: 'running', done: 0, total: coversTodo(), failed: 0, note: 'Preparing covers', t: Date.now() });
}
function stepJob() {
  return locked(function () {
    var j = job(); if (!j || j.state !== 'running') return j;
    try { return setJob(j.type === 'sync' ? stepSync(j) : stepCovers(j)); }
    catch (x) { j.tries = (j.tries || 0) + 1; j.note = x.c ? x.message : 'Unexpected problem. Trying again.'; if (!x.c) console.error(x.stack || x); if (j.tries >= 4) j.state = 'failed'; return setJob(j); }
  });
}
function stepSync(j) {
  var W = read('sync.json', null), end = Date.now() + 18000; if (!W) { j.state = 'failed'; j.note = 'The sync list was lost. Start again.'; return j; }
  var F = 'id,name,mimeType,size,createdTime,md5Checksum';
  while (W.queue.length && Date.now() < end) {
    var batch = W.queue.splice(0, 12);
    // A folder that cannot be opened lists as empty, so the top folder itself is checked first.
    var heads = batch.filter(function (b) { return b.top && !b.page; });
    many(heads.map(function (b) { return reqOf('drive/v3/files/' + encodeURIComponent(b.f) + '?supportsAllDrives=true&fields=' + F + ',trashed'); })).forEach(function (r, k) {
      var c = r.getResponseCode(), d = c < 300 ? JSON.parse(r.getContentText()) : null;
      if (!d || d.trashed) W.bad[heads[k].r] = c === 401 ? 'connection' : 'access';
      else if (heads[k].file) W.found.push(pack(d, heads[k]));
    });
    batch = batch.filter(function (b) { return !W.bad[b.r] && !b.file; });
    many(batch.map(function (b) { return reqOf(listPath("'" + b.f + "' in parents and trashed = false", F, b.page)); })).forEach(function (r, k) {
      var b = batch[k]; if (r.getResponseCode() >= 300) { W.bad[b.r] = 'access'; return; }
      var d = JSON.parse(r.getContentText()), n = 0;
      (d.files || []).forEach(function (f) {
        if (f.mimeType === FOLDER) { if (b.path.length < 5) { W.queue.push({ f: f.id, r: b.r, path: b.path.concat([f.name]) }); j.total++; } n++; }
        else if (f.mimeType === 'application/pdf' || /\.pdf$/i.test(f.name)) { W.found.push(pack(f, b)); n++; }
      });
      if (d.nextPageToken) { b.page = d.nextPageToken; W.queue.push(b); } else { j.done++; if (!n && !b.page) W.empty.push([b.r, b.path.join(' / ')]); }
    });
  }
  j.note = W.found.length + ' files found';
  if (W.queue.length) { write('sync.json', W); return j; }
  var r = mergeSync(W); j.state = 'done'; j.done = j.total; j.result = r;
  j.note = r.total + ' available. ' + r.added + ' added, ' + r.changed + ' updated, ' + r.lost + ' unavailable.' + (r.blocked.length ? ' No access: ' + r.blocked.join(', ') + '.' : '');
  if (r.blocked.length) j.state = 'partial';
  props().setProperty('LASTSYNC', String(Date.now())); return j;
}
function pack(f, b) { return [f.id, f.name, Number(f.size) || 0, f.createdTime || '', f.md5Checksum || '', b.r, b.f, b.path]; }
function mergeSync(W) {
  var L = lib(), first = L.rev === 0, now = Date.now(), have = {}, r = { added: 0, changed: 0, lost: 0, total: 0, blocked: [] }, S = {}, stale = [];
  L.sources.forEach(function (s, k) {
    S[s.root] = s; var id = s.series || sid(s.root);
    if (!L.series[id]) L.series[id] = { title: s.title, type: s.type, status: s.status || 'unverified', author: s.author || '', fan: s.fan || '', ord: k + 1 };
    if (W.only && W.only !== s.root) return;
    s.state = W.bad[s.root] || 'ok'; s.checked = now; if (W.bad[s.root]) r.blocked.push(s.title);
  });
  W.found.forEach(function (f) {
    var s = S[f[5]]; if (!s || W.bad[f[5]]) return;
    var id = sid(f[0]), o = L.items[id], ser = s.series || sid(s.root), type = L.series[ser].type, n = MCRules.parseName(f[1], type), v = '';
    if (have[id]) return; have[id] = 1;
    if (f[7].length && !s.file) { v = sid(f[6]); L.volumes[v] = L.volumes[v] || {}; L.volumes[v].title = f[7].join(' / '); L.volumes[v].s = ser; L.volumes[v].kind = type === 'volumes' ? 'group' : /\d/.test(f[7].join(' ')) ? 'volume' : 'ongoing'; }
    if (!o) { r.added++; o = L.items[id] = { src: f[0], added: first ? Date.parse(f[3]) || now : now, fresh: first ? 0 : 1 }; }
    else if (o.name !== f[1] || o.md5 !== f[4] || o.v !== v || !o.ok) { r.changed++; stale.push(id); }
    o.name = f[1]; o.bytes = f[2]; o.md5 = f[4]; o.r = f[5]; o.f = f[6]; o.s = ser; o.v = v; o.label = n.label; o.num = n.num; o.sub = n.sub; o.kind = n.kind; o.ok = 1;
  });
  for (var id in L.items) {
    var i = L.items[id], scope = !W.only || W.only === i.r;
    if (scope && (W.bad[i.r] || !have[id]) && i.ok) { i.ok = 0; r.lost++; stale.push(id); } // kept in the catalogue, never deleted
    if (i.fresh && now - i.added > 14 * 86400000) i.fresh = 0;
    if (i.ok && !i.hide) r.total++;
  }
  L.empty = (L.empty || []).filter(function (e) { return W.only && e[0] !== W.only; }).concat(W.empty.map(function (e) { return [e[0], e[1] || 'Main folder']; }));
  if (stale.length) { CacheService.getScriptCache().removeAll(stale.map(function (x) { return 'src:' + x; })); forgetCovers(stale); }
  saveLib(L); return r;
}
function stepCovers(j) {
  var L = lib(), C = covers(), end = Date.now() + 18000, day = new Date().toISOString().slice(0, 10), used = JSON.parse(props().getProperty('CDAY') || '{}'); if (used.d !== day) used = { d: day, n: 0 };
  if (!C.legacy && PRIVATE.coverCache) { // reuse the covers already made by V5 and V6: named <file id>.webp or .jpg
    var by = {}; listAll("'" + PRIVATE.coverCache + "' in parents and mimeType contains 'image/' and trashed = false", 'id,name').forEach(function (f) { by[f.name.replace(/\.\w+$/, '')] = f.id; });
    for (var x in L.items) if (by[L.items[x].src] && !C.items[x]) C.items[x] = by[L.items[x].src];
    C.legacy = Date.now(); MEM['covers.json'] = C; j.total = coversTodo(); j.reused = Object.keys(C.items).length;
  }
  var todo = Object.keys(L.items).filter(function (i) { return L.items[i].ok && !L.items[i].hide && !C.items[i] && !C.over[i] && !(C.fail[i] >= 3); }), done = [];
  while (todo.length && Date.now() < end && used.n < 2500) {
    var f = L.items[todo[0]].f, set = todo.filter(function (i) { return L.items[i].f === f; }).slice(0, 15); todo = todo.filter(function (i) { return set.indexOf(i) < 0; });
    var meta = many(set.map(function (i) { return reqOf('drive/v3/files/' + encodeURIComponent(L.items[i].src) + '?supportsAllDrives=true&fields=thumbnailLink'); })).map(function (r) { return r.getResponseCode() < 300 ? thumbUrl(JSON.parse(r.getContentText()).thumbnailLink) : ''; });
    var ok = set.filter(function (_, k) { return meta[k]; }), img = many(ok.map(function (i) { return reqOf(meta[set.indexOf(i)]); })), good = [];
    ok.forEach(function (i, k) { var m = imageType(img[k]); if (m) good.push([i, m, img[k].getContent()]); });
    var up = many(good.map(function (g) { return upload(L.items[g[0]].src + '.jpg', g[1], g[2]); }));
    good.forEach(function (g, k) { if (up[k].getResponseCode() < 300) { C.items[g[0]] = JSON.parse(up[k].getContentText()).id; delete C.fail[g[0]]; done.push(g[0]); j.done++; } });
    set.forEach(function (i) { if (!C.items[i]) { C.fail[i] = (C.fail[i] || 0) + 1; if (C.fail[i] >= 3) { j.failed++; j.done++; } } });
    used.n += set.length;
  }
  write('covers.json', C); if (done.length) forgetCovers(done); props().setProperty('CDAY', JSON.stringify(used));
  j.note = (j.reused ? j.reused + ' existing covers reused. ' : '') + j.done + ' of ' + j.total + ' prepared' + (j.failed ? ', ' + j.failed + ' without a picture' : '');
  if (!coversTodo()) j.state = 'done'; else if (used.n >= 2500) { j.state = 'paused'; j.note += '. Daily limit reached, continues tomorrow.'; }
  return j;
}

/* ================= Host tools ================= */
function parseLink(u) {
  var m = String(u || '').trim().match(/^https:\/\/(?:drive|docs)\.google\.com\/(?:drive\/(?:u\/\d+\/)?folders\/|file\/(?:u\/\d+\/)?d\/|open\?id=)([\w-]{15,80})/);
  if (!m) throw err('link', 'Paste a Google Drive folder or PDF link.'); return m[1];
}
function scanLink(q) {
  var id = parseLink(q.link), L = lib(), r = many([reqOf('drive/v3/files/' + id + '?supportsAllDrives=true&fields=id,name,mimeType,size,trashed')])[0];
  if (r.getResponseCode() >= 300) throw err('denied', 'Your Google account cannot open this link. Ask its owner for access first.');
  var f = JSON.parse(r.getContentText()); if (f.trashed) throw err('missing', 'This item is in the Drive bin.');
  if (L.sources.some(function (s) { return s.root === id; })) throw err('dup', 'This is already in your library. Use Sync Now to update it.');
  var names = [], folders = [], ids = [], more = false;
  if (f.mimeType === FOLDER) {
    var level = [id], depth = 0;
    while (level.length && depth < 4) {
      var next = []; many(level.slice(0, 40).map(function (x) { return reqOf(listPath("'" + x + "' in parents and trashed = false", 'id,name,mimeType')); })).forEach(function (r2) {
        var d = JSON.parse(check(r2).getContentText()); if (d.nextPageToken) more = true;
        d.files.forEach(function (x) { if (x.mimeType === FOLDER) { next.push(x.id); folders.push(x.name); } else if (x.mimeType === 'application/pdf') { names.push(x.name); ids.push(x.id); } });
      }); if (level.length > 40) more = true; level = next; depth++;
    }
  } else if (f.mimeType === 'application/pdf') { names = [f.name]; ids = [id]; } else throw err('type', 'Only PDF files and folders with PDFs can be added.');
  if (!names.length) throw err('empty', 'No PDF was found there.');
  var p = names.map(function (n) { return MCRules.parseName(n); }), cnt = function (k) { return p.filter(function (x) { return x.kind === k; }).length; };
  var type = cnt('chapter') * 2 > p.length ? 'chapters' : cnt('volume') * 2 > p.length ? 'volumes' : 'titles', seen = {}, dupL = [];
  if (type !== 'titles') p.forEach(function (x) { if (seen[x.label]) dupL.push(x.label); seen[x.label] = 1; });
  return { id: id, file: f.mimeType !== FOLDER, title: f.name.replace(/\.pdf$/i, ''), type: type, count: names.length, more: more, folders: folders.length, sample: names.sort(MCRules.natural).slice(0, 5),
    known: ids.filter(function (x) { return L.items[sid(x)]; }).length, unclear: type === 'titles' ? [] : names.filter(function (n) { return MCRules.parseName(n).kind === 'special'; }).slice(0, 20), dup: dupL.slice(0, 20), gaps: type === 'titles' ? [] : MCRules.gaps(p.map(function (x) { return x.num; })).slice(0, 60) };
}
function issues() {
  var L = lib(), P = pub(), a = [], md5 = {}, name = function (i) { return L.series[i.s].title + ' · ' + i.label; };
  L.sources.forEach(function (s) { if (s.state && s.state !== 'ok' && s.state !== 'new') a.push({ k: 'access', t: s.title, m: 'The folder cannot be opened. Ask its owner to share it with you again.' }); });
  P.series.forEach(function (s) { if (s.gaps.length) a.push({ k: 'gap', id: s.id, t: s.title, m: 'Numbers not found: ' + s.gaps.slice(0, 40).join(', ') + (s.gaps.length > 40 ? ' and ' + (s.gaps.length - 40) + ' more' : '') }); });
  var lbl = {}; for (var id in L.items) { var i = L.items[id]; if (i.hide) continue;
    if (!i.ok) a.push({ k: 'lost', id: id, t: name(i), m: 'Not in Drive at the last check. Your progress is kept.' });
    else { if (i.md5) (md5[i.md5] = md5[i.md5] || []).push(i); if (i.kind !== 'title') (lbl[i.s + i.label] = lbl[i.s + i.label] || []).push(i); if (i.kind === 'special') a.push({ k: 'name', id: id, t: name(i), m: 'The number could not be read from the file name.' }); } }
  for (var m in md5) if (md5[m].length > 1) a.push({ k: 'dup', t: name(md5[m][0]), m: 'Same file as ' + md5[m].slice(1).map(name).join(', ') });
  for (var l in lbl) if (lbl[l].length > 1) a.push({ k: 'dup', t: name(lbl[l][0]), m: lbl[l].length + ' files have this number' });
  (L.empty || []).forEach(function (e) { a.push({ k: 'empty', t: (L.sources.filter(function (s) { return s.root === e[0]; })[0] || {}).title || '', m: 'Empty folder: ' + e[1] }); });
  return a.slice(0, 300);
}
function overview() {
  var L = lib(), C = covers(), n = { ok: 0, off: 0, hidden: 0, cover: 0 }; for (var id in L.items) { var i = L.items[id]; if (i.hide) n.hidden++; else if (i.ok) { n.ok++; if (C.items[id] || C.over[id]) n.cover++; } else n.off++; }
  var b = JSON.parse(props().getProperty('BACKUP') || 'null');
  return { series: Object.keys(L.series).length, volumes: Object.keys(L.volumes).length, items: n, sync: Number(props().getProperty('LASTSYNC') || 0), job: job(), issues: L.rev ? issues().length : 0, backup: b, migrated: props().getProperty('MIGRATED') || '',
    sources: L.sources.map(function (s) { return { title: s.title, state: s.state, checked: s.checked || 0 }; }), hidden: hiddenList(L), links: links().map(function (l) { return { id: l.id, t: l.t, last: l.last || 0 }; }), devices: devices() };
}
function hiddenList(L) { var o = []; ['series', 'items'].forEach(function (k) { for (var id in L[k]) if (L[k][id].hide) o.push({ id: id, title: k === 'series' ? L[k][id].title2 || L[k][id].title : L.series[L[k][id].s].title + ' · ' + (L[k][id].title2 || L[k][id].label) }); }); return o.slice(0, 200); }
function devices() { var o = []; eachSession(function (k, s) { if (s.x > Date.now()) o.push({ id: k.slice(2, 12), role: s.r, name: s.n, since: s.c }); }); return o.sort(function (a, b) { return b.since - a.since; }); }
function edit(q) {
  return locked(function () {
    var L = lib(), o = L.series[q.id] || L.volumes[q.id] || L.items[q.id], was = {}; if (!o) throw err('missing', 'That entry was not found.');
    if (q.set.title !== undefined) { was.title = o.title2 || ''; var t = text(q.set.title, 120); if (t) o.title2 = t; else delete o.title2; }
    if (q.set.hide !== undefined) { was.hide = !!o.hide; o.hide = q.set.hide ? 1 : 0; CacheService.getScriptCache().remove('src:' + q.id); }
    if (q.set.status !== undefined && L.series[q.id]) { if (['complete', 'ongoing', 'unverified'].indexOf(q.set.status) < 0) throw err('value', 'Unknown status.'); was.status = o.status; o.status = q.set.status; }
    if (q.set.move && L.series[q.id]) {
      var ids = Object.keys(L.series).sort(function (a, b) { return (L.series[a].ord || 0) - (L.series[b].ord || 0); }), k = ids.indexOf(q.id), n = k + (q.set.move > 0 ? 1 : -1);
      if (ids[n]) { ids.splice(k, 1); ids.splice(n, 0, q.id); } ids.forEach(function (x, i) { L.series[x].ord = i + 1; }); was.move = -q.set.move;
    }
    saveLib(L); return { was: was, lib: pub() };
  });
}
/* ---- Backups: catalogue, covers map, progress, badges and favourites. Never passwords, sessions or PDFs ---- */
function makeBackup() {
  var d = { library: lib(), covers: covers(), progress: progress('owner') }, s = JSON.stringify(d), name = 'backup-' + new Date().toISOString().replace(/[:.]/g, '-') + '.json';
  var body = JSON.stringify({ v: 7, t: Date.now(), sha: hash(s), items: Object.keys(d.library.items).length, read: count(d.progress), data: s });
  var id = JSON.parse(check(many([upload(name, 'application/json', Utilities.newBlob(body).getBytes())])[0]).getContentText()).id;
  openBackup(id); var r = { id: id, t: Date.now(), name: name }; props().setProperty('BACKUP', JSON.stringify(r)); return r;
}
function count(P) { var n = 0; for (var k in P.items) if (P.items[k].d) n++; return n; }
function openBackup(id) {
  var ok = listAll("'" + folder() + "' in parents and name contains 'backup-' and trashed = false", 'id').some(function (f) { return f.id === id; }); if (!ok) throw err('missing', 'That backup was not found.');
  var b = JSON.parse(drive('drive/v3/files/' + id + '?alt=media').getContentText('UTF-8')); if (hash(b.data) !== b.sha) throw err('damaged', 'This backup is damaged and was not used.');
  return { t: b.t, items: b.items, read: b.read, data: JSON.parse(b.data) };
}
/* ---- V6 progress, matched by Drive file id. Old records hold a last page, not which pages were seen, so no coverage is invented ---- */
function oldProgress(raw) {
  var L = lib(), o = { match: {}, done: 0, open: 0, unknown: 0 };
  for (var src in raw) { var p = raw[src], id = /^[\w-]{10,80}$/.test(src) ? sid(src) : ''; if (!p || typeof p !== 'object' || !(p.page > 0 || p.done)) continue; if (!L.items[id]) { o.unknown++; continue; } if (p.done) o.done++; else o.open++; o.match[id] = p; }
  return o;
}
function mergeOld(P, o) {
  var n = 0; for (var id in o.match) { var p = o.match[id], c = P.items[id]; if (c && (c.p || c.d || c.g)) continue; var t = Math.min(Number(p.t) || 1, Date.now());
    P.items[id] = { p: Math.floor(p.page) || 0, n: Math.floor(p.total) || 0, t: t, g: 0, by: 'v6' }; if (p.done) P.items[id].d = t; P.history.push([id, t, P.items[id].p, p.done ? 1 : 0]); n++; }
  P.history.sort(function (a, b) { return b[1] - a[1]; }); award(P, true); return n;
}
function v6File() { var f = PRIVATE.coverCache && listAll("'" + PRIVATE.coverCache + "' in parents and name = 'manga-chronicle-progress-v6.json' and trashed = false", 'id')[0]; return f ? JSON.parse(drive('drive/v3/files/' + f.id + '?alt=media').getContentText('UTF-8')).progress || {} : {}; }

/* ================= Routes: [0 public | 1 reader | 2 host, handler] ================= */
var ROUTES = {
  status: [0, function () {
    var h = JSON.parse(props().getProperty('HOST') || 'null'); return { version: VERSION, setup: !h, salt: h ? h.salt : '' };
  }],
  newSalt: [0, function () { return { salt: random() }; }],
  setup: [0, function (q) {
    if (props().getProperty('HOST')) throw err('forbidden', 'A host password is already set.');
    if (!/^[\w-]{43}$/.test(q.key || '') || !/^[\w-]{43}$/.test(q.salt || '')) throw err('value', 'Choose a password with at least 8 characters.');
    guard(function () { return same(hash(norm(q.code)), props().getProperty('SETUP')); });
    props().setProperty('HOST', JSON.stringify({ salt: q.salt, h: hash(q.key) })); props().deleteProperty('SETUP'); return hostIn(q);
  }],
  login: [0, function (q) { var h = JSON.parse(props().getProperty('HOST') || 'null'); guard(function () { return h && same(hash(q.key || ''), h.h); }); return hostIn(q); }],
  unlock: [0, function (q) {
    var c = norm(q.code), all = links(), l = guard(function () { var h = hash(c); return all.filter(function (x) { return same(x.h, h); })[0]; });
    l.last = Date.now(); props().setProperty('LINKS', JSON.stringify(all)); return open_('reader', l.p, q.device, l.id);
  }],
  logout: [1, function (q, s) { props().deleteProperty(s.k); return {}; }],

  boot: [1, function (q, s) {
    var P = progress(s.p), L = pub();
    if (s.r === 'reader' && s.x - Date.now() < READER_DAYS * 43200000) { s.x = Date.now() + READER_DAYS * 86400000; var k = s.k; props().setProperty(k, JSON.stringify({ r: s.r, p: s.p, x: s.x, c: s.c, n: s.n, l: s.l })); }
    return { version: VERSION, role: s.r, lib: q.rev === L.rev && q.rev ? null : L, me: shared(P) };
  }],
  me: [1, function (q, s) { var P = progress(s.p); return P.rev === q.rev ? { same: true } : { me: shared(P) }; }],
  covers: [1, function (q) { return coverData((q.ids || []).filter(function (x) { return /^[\w-]{14}$/.test(x); }).slice(0, 20)); }],
  open: [1, function (q, s) { // first and last part together, so most chapters need one trip before page one
    var f = source(q.id), n = f.n, a = Math.min(n, 1572864), req = [rangeReq(f.src, 0, a - 1)], tail = n > a ? Math.max(a, Math.floor((n - 196608) / 65536) * 65536) : 0; if (tail) req.push(rangeReq(f.src, tail, n - 1));
    var r = many(req); if (r[0].getResponseCode() === 404 || r[0].getResponseCode() === 403) CacheService.getScriptCache().remove('src:' + q.id);
    var head = part(r[0]); if (Utilities.newBlob(Utilities.base64Decode(head.slice(0, 1364))).getDataAsString('ISO-8859-1').indexOf('%PDF') < 0) throw err('pdf', 'This file is not a readable PDF.');
    return { pass: pass(s, f.src, n), size: n, parts: [{ a: 0, d: head }].concat(tail ? [{ a: tail, d: part(r[1]) }] : []) };
  }],
  media: [1, function (q, s) { // several parts of one file in one trip
    var f = unpass(s, q.pass), sum = 0, r = (q.r || []).slice(0, 40).map(function (x) { var a = Math.floor(x[0]), b = Math.min(Math.floor(x[1]), f.n); if (!(a >= 0 && b > a)) throw err('range', 'Invalid part.'); sum += b - a; return [a, b]; });
    if (!r.length || sum > MAX_CHUNK) throw err('range', 'Invalid part.'); return many(r.map(function (x) { return rangeReq(f.src, x[0], x[1] - 1); })).map(part);
  }],

  events: [1, function (q, s) {
    return change(s, function (P) { var r = applyEvents(P, q.events || []), w = award(P), o = {}; r.touched.forEach(function (i) { o[i] = P.items[i] || {}; }); return { rev: P.rev + 1, items: o, won: w.map(function (k) { return [k, P.earned[k]]; }), secs: P.secs, dup: r.dup, stale: r.stale }; });
  }],
  flag: [1, function (q, s) { var k = q.list === 'plan' ? 'plan' : 'fav'; if (!/^[\w-]{14}$/.test(q.id || '')) throw err('value', 'Unknown entry.'); return change(s, function (P) { if (q.on) P[k][q.id] = Date.now(); else delete P[k][q.id]; return { rev: P.rev + 1 }; }); }],
  seen: [1, function (q, s) { return change(s, function (P) { (q.keys || []).forEach(function (k) { if (P.earned[k]) P.earned[k].seen = 1; }); return { rev: P.rev + 1 }; }); }],
  prefs: [1, function (q, s) { return change(s, function (P) { var o = {}; for (var k in q.prefs) if (/^[\w-]{1,24}$/.test(k)) o[k] = text(q.prefs[k], 40); P.prefs = o; return { rev: P.rev + 1 }; }); }],
  oldLocal: [1, function (q, s) { if (JSON.stringify(q.progress || {}).length > 900000) throw err('value', 'Too much data.'); var o = oldProgress(q.progress || {}); if (!Object.keys(o.match).length) return { added: 0 }; return change(s, function (P) { return { added: mergeOld(P, o) }; }); }],

  overview: [2, overview],
  issues: [2, issues],
  link: [2, function () { // a new link replaces the old one; devices already signed in stay signed in until removed
    var c = code(16), l = { id: random().slice(0, 8), h: hash(c), p: 'owner', t: Date.now() }; props().setProperty('LINKS', JSON.stringify([l])); return { code: c.match(/.{4}/g).join('-') };
  }],
  revoke: [2, function (q, s) { if (q.all) { props().deleteProperty('LINKS'); return { removed: dropSessions(function (x, k) { return k !== s.k; }) }; } return { removed: dropSessions(function (x, k) { return k.slice(2, 12) === q.id && k !== s.k; }) }; }],
  scan: [2, scanLink],
  add: [2, function (q) {
    var p = scanLink(q); return locked(function () {
      var L = lib(), s = { root: p.id, title: text(q.title, 120) || p.title, type: ['chapters', 'volumes', 'titles'].indexOf(q.type) < 0 ? p.type : q.type, status: 'unverified', state: 'new', file: p.file ? 1 : 0 };
      if (q.series) { if (!L.series[q.series]) throw err('missing', 'That series was not found.'); s.series = q.series; }
      L.sources.push(s); write('library.json', L); return startSync(p.id);
    });
  }],
  sync: [2, function () { return locked(function () { var j = job(); return j && j.state === 'running' && j.type === 'sync' && Date.now() - j.at < 600000 ? j : startSync(null); }); }],
  fixCovers: [2, function () { return locked(function () { var j = job(); if (j && j.state === 'running') { if (j.type === 'covers') return j; if (Date.now() - j.at < 600000) throw err('busy', 'Sync is still running. Covers can start after it.'); } return startCovers(true); }); }],
  step: [2, function () { return stepJob(); }],
  edit: [2, edit],
  cover: [2, function (q) {
    return locked(function () {
      var L = lib(), C = covers(); if (!L.series[q.id] && !L.volumes[q.id] && !L.items[q.id]) throw err('missing', 'That entry was not found.');
      if (!q.data) delete C.over[q.id]; else { if (q.data.length > 2800000) throw err('value', 'Choose a picture under 2 MB.'); var b = Utilities.base64Decode(q.data), m = sniff(b); if (!m) throw err('value', 'Choose a JPG, PNG or WebP picture.'); C.over[q.id] = JSON.parse(check(many([upload('cover-' + q.id + '-' + Date.now(), m, b)])[0]).getContentText()).id; }
      write('covers.json', C); forgetCovers([q.id].concat(L.items[q.id] ? [L.items[q.id].s, L.items[q.id].v || 'x'] : [])); return {};
    });
  }],
  backup: [2, function () { return locked(makeBackup); }],
  backups: [2, function () { return listAll("'" + folder() + "' in parents and name contains 'backup-' and trashed = false", 'id,name,size,createdTime').sort(function (a, b) { return a.createdTime < b.createdTime ? 1 : -1; }).slice(0, 30); }],
  restore: [2, function (q) {
    return locked(function () {
      var b = openBackup(q.id), now = { items: Object.keys(lib().items).length, read: count(progress('owner')) }; if (!q.apply) return { t: b.t, then: { items: b.items, read: b.read }, now: now };
      makeBackup(); var L = b.data.library; L.rev = Math.max(L.rev, lib().rev); saveLib(L); write('covers.json', b.data.covers); var P = b.data.progress; P.rev = progress('owner').rev + 1; write(pfile('owner'), P);
      CacheService.getScriptCache().removeAll(Object.keys(L.items).reduce(function (a, i) { a.push('src:' + i, 'cv:' + i); return a; }, [])); return { restored: true };
    });
  }],
  migrate: [2, function (q, s) {
    var o = oldProgress(v6File()), n = Object.keys(o.match).length; if (!q.apply) return { found: n, done: o.done, open: o.open, unknown: o.unknown };
    var r = n ? change(s, function (P) { return mergeOld(P, o); }) : 0; props().setProperty('MIGRATED', String(Date.now())); return { added: r };
  }]
};
