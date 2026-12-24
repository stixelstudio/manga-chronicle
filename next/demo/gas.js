/* Simulated Apps Script services and a simulated Google Drive. Used by the automated tests and by the demo page. No real Google account is involved. */
(function (root) {
  const te = new TextEncoder(), signed = u => Array.from(u, b => b > 127 ? b - 256 : b), uns = b => Uint8Array.from(b, x => x & 255);
  const bin = u => { let s = ''; for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode.apply(null, u.subarray(i, i + 8192)); return s; };
  const b64 = u => btoa(bin(u));
  function sha256(msg) { // compact FIPS 180-4
    const K = sha256.K || (sha256.K = (() => { const k = []; for (let c = 2; k.length < 64; c++) { let p = 1; for (let i = 2; i * i <= c; i++) if (c % i === 0) { p = 0; break; } if (p) k.push((Math.cbrt(c) % 1) * 2 ** 32 | 0); } return k; })());
    let H = [2, 3, 5, 7, 11, 13, 17, 19].map(c => (Math.sqrt(c) % 1) * 2 ** 32 | 0); const l = msg.length, m = new Uint8Array(((l + 72) >> 6) << 6); m.set(msg); m[l] = 128; const dv = new DataView(m.buffer); dv.setUint32(m.length - 4, l * 8); dv.setUint32(m.length - 8, Math.floor(l / 2 ** 29));
    const r = (x, n) => x >>> n | x << 32 - n, w = new Int32Array(64);
    for (let o = 0; o < m.length; o += 64) { for (let i = 0; i < 64; i++) w[i] = i < 16 ? dv.getInt32(o + i * 4) : (r(w[i - 2], 17) ^ r(w[i - 2], 19) ^ w[i - 2] >>> 10) + w[i - 7] + (r(w[i - 15], 7) ^ r(w[i - 15], 18) ^ w[i - 15] >>> 3) + w[i - 16] | 0;
      let [a, b, c, d, e, f, g, h] = H; for (let i = 0; i < 64; i++) { const t = h + (r(e, 6) ^ r(e, 11) ^ r(e, 25)) + (e & f ^ ~e & g) + K[i] + w[i] | 0, u = (r(a, 2) ^ r(a, 13) ^ r(a, 22)) + (a & b ^ a & c ^ b & c) | 0; h = g; g = f; f = e; e = d + t | 0; d = c; c = b; b = a; a = t + u | 0; } H = [a, b, c, d, e, f, g, h].map((x, i) => x + H[i] | 0); }
    const o = new Uint8Array(32); H.forEach((x, i) => new DataView(o.buffer).setInt32(i * 4, x)); return o;
  }
  const cat = (...a) => { const o = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let p = 0; for (const x of a) { o.set(x, p); p += x.length; } return o; };
  const hmac = (m, k) => { k = te.encode(k); if (k.length > 64) k = sha256(k); const i = new Uint8Array(64).fill(54), o = new Uint8Array(64).fill(92); k.forEach((b, x) => { i[x] ^= b; o[x] ^= b; }); return sha256(cat(o, sha256(cat(i, te.encode(m))))); };

  function pdf(title, sub, n, hue, wide) { // small, real PDF with drawn panels
    const objs = [], esc = s => s.replace(/[()\\]/g, '\\$&').replace(/[^\x20-\x7e]/g, '-'), rnd = i => ((Math.sin(i * 12.9898 + hue) * 43758.5453) % 1 + 1) % 1;
    const c = (l, s) => { const h = (hue % 360) / 60, a = s * Math.min(l, 1 - l), f = k => { const x = (k + h * 2) % 12; return (l - a * Math.max(-1, Math.min(x - 3, 9 - x, 1))).toFixed(3); }; return [f(0), f(8), f(4)].join(' '); };
    objs[1] = '<</Type/Catalog/Pages 2 0 R>>'; objs[3] = '<</Type/Font/Subtype/Type1/BaseFont/Helvetica-Bold>>'; const kids = [];
    for (let i = 1; i <= n; i++) {
      const W = i === wide ? 800 : 400, H = 600; let s = i === 1 ? `${c(.32, .55)} rg 0 0 ${W} ${H} re f ${c(.62, .6)} rg 40 210 320 300 re f ${c(.82, .5)} rg 90 250 m 200 470 l 310 250 l f 1 1 1 rg BT /F 30 Tf 40 130 Td (${esc(title.slice(0, 20))}) Tj ET BT /F 16 Tf 40 100 Td (${esc(sub)}) Tj ET BT /F 11 Tf 40 50 Td (DEMO PAGE - NOT A REAL MANGA) Tj ET` : `1 1 1 rg 0 0 ${W} ${H} re f `;
      if (i > 1) { let y = 575; const rows = 2 + Math.floor(rnd(i) * 2), h = 520 / rows; for (let q = 0; q < rows; q++) { const cut = 25 + (W - 50) * (.35 + rnd(i * 7 + q) * .3); for (const [x0, x1, l] of [[25, cut - 6, .72], [cut + 6, W - 25, .86]]) s += `${c(l + rnd(i + q) * .06, .3)} rg 0.1 0.1 0.14 RG 2 w ${x0.toFixed(1)} ${(y - h + 10).toFixed(1)} ${(x1 - x0).toFixed(1)} ${(h - 10).toFixed(1)} re B `; y -= h; } s += `0.1 0.1 0.14 rg BT /F 15 Tf 45 540 Td (Demo page ${i} of ${n}) Tj ET BT /F 10 Tf ${W / 2 - 5} 14 Td (${i}) Tj ET`; }
      const p = objs.length, st = p + 1; kids.push(p + ' 0 R'); objs[p] = `<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${W} ${H}]/Resources<</Font<</F 3 0 R>>>>/Contents ${st} 0 R>>`; objs[st] = `<</Length ${s.length}>>stream\n${s}\nendstream`;
    }
    objs[2] = `<</Type/Pages/Count ${n}/Kids[${kids.join(' ')}]>>`; let o = '%PDF-1.4\n'; const at = []; for (let i = 1; i < objs.length; i++) { at[i] = o.length; o += `${i} 0 obj\n${objs[i]}\nendobj\n`; }
    const x = o.length; o += `xref\n0 ${objs.length}\n0000000000 65535 f \n` + at.slice(1).map(a => String(a).padStart(10, '0') + ' 00000 n \n').join('') + `trailer<</Size ${objs.length}/Root 1 0 R>>\nstartxref\n${x}\n%%EOF`; return te.encode(o);
  }

  function makeDrive() {
    const F = new Map(), log = []; let seq = 0; const D = { F, log, fail: null, deny: new Set() };
    const FOLDER = 'application/vnd.google-apps.folder';
    D.add = (f, id) => { id = id || 'sim' + String(++seq).padStart(6, '0') + 'xxxxxxxxxxxxxxxx'; F.set(id, { id, createdTime: '2026-01-01T00:00:00Z', mimeType: FOLDER, ...f }); return id; };
    D.pdf = (parent, name, o = {}, id) => D.add({ name, parents: [parent], mimeType: 'application/pdf', source: true, make: () => pdf(o.title || name.replace(/\.pdf$/, ''), o.sub || name.replace(/\.pdf$/, ''), o.pages || 12, o.hue || 260, o.wide), ...o.meta }, id);
    const bytes = f => f.bytes || (f.bytes = f.make ? f.make() : new Uint8Array());
    D.bytes = bytes;
    const jpg = Uint8Array.from(atob('/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA='), c => c.charCodeAt(0));
    const png = root.simThumb; // the demo page draws thumbnails with a canvas-free SVG-like PNG when provided
    const view = f => ({ id: f.id, name: f.name, mimeType: f.mimeType, createdTime: f.createdTime, trashed: false, size: f.mimeType === FOLDER ? undefined : String(bytes(f).length), md5Checksum: f.mimeType === FOLDER ? undefined : f.md5 || b64(sha256(bytes(f))).slice(0, 20), thumbnailLink: f.source && !f.nothumb ? 'https://lh3.googleusercontent.com/sim/' + f.id + '=s220' : undefined });
    const R = (code, body) => ({ code, body: body instanceof Uint8Array ? body : te.encode(typeof body === 'string' ? body : JSON.stringify(body)) });
    D.handle = q => {
      const u = new URL(q.url), m = (q.method || 'get').toLowerCase(), raw = q.payload === undefined ? null : typeof q.payload === 'string' ? te.encode(q.payload) : uns(q.payload); log.push([m, u.pathname + u.search, q.headers.Range || '']);
      if (D.fail) { const r = D.fail(q); if (r) return R(r, '{}'); }
      if (u.hostname === 'lh3.googleusercontent.com') { const id = u.pathname.split('/').pop().split('=')[0]; return R(200, png ? png(F.get(id)) : jpg); }
      const p = u.pathname; if (p.endsWith('/about')) return R(200, { user: {} });
      const id = (p.match(/files\/([^/]+)$/) || [])[1];
      if (m === 'post') {
        let meta, body = new Uint8Array(); if (u.searchParams.get('uploadType') === 'multipart') { const s = bin(raw), b = '--' + q.contentType.split('boundary=')[1], a = s.split(b); meta = JSON.parse(a[1].split('\r\n\r\n').slice(1).join('\r\n\r\n')); const k = a[2].indexOf('\r\n\r\n') + 4; body = Uint8Array.from(a[2].slice(k, -2), c => c.charCodeAt(0)); } else meta = JSON.parse(bin(raw));
        if (meta.parents && D.deny.has('w:' + meta.parents[0])) return R(403, '{}'); return R(200, { id: D.add({ ...meta, bytes: body, mine: true, createdTime: new Date().toISOString() }) });
      }
      if (id) {
        const f = F.get(decodeURIComponent(id)); if (!f || D.deny.has(f.id) || (f.parents || []).some(x => D.deny.has(x))) return R(404, '{}');
        if (m === 'patch') { if (!f.mine) return R(403, '{}'); f.bytes = raw; return R(200, { id: f.id }); } if (m === 'delete') throw Error('delete attempted');
        if (u.searchParams.get('alt') === 'media') { const all = bytes(f), g = (q.headers.Range || '').match(/bytes=(\d+)-(\d+)/); return g ? R(206, all.slice(+g[1], +g[2] + 1)) : R(200, all); }
        return R(200, view(f));
      }
      const s = u.searchParams.get('q'), par = (s.match(/'([^']+)' in parents/) || [])[1], nm = (s.match(/name = '([^']+)'/) || [])[1], has = (s.match(/name contains '([^']+)'/) || [])[1], mt = (s.match(/mimeType = '([^']+)'/) || [])[1], mc = (s.match(/mimeType contains '([^']+)'/) || [])[1];
      let l = [...F.values()].filter(f => (!par || (f.parents || []).includes(par)) && (!nm || f.name === nm) && (!has || f.name.startsWith(has)) && (!mt || f.mimeType === mt) && (!mc || f.mimeType.startsWith(mc)) && !(par && D.deny.has(par)));
      const at = Number(u.searchParams.get('pageToken') || 0), n = Number(u.searchParams.get('pageSize')); return R(200, { files: l.slice(at, at + n).map(view), nextPageToken: l.length > at + n ? String(at + n) : undefined });
    };
    return D;
  }

  function services(D, o = {}) {
    const P = new Map(), C = new Map(), trig = [];
    const store = { getProperty: k => P.has(k) ? P.get(k) : null, setProperty: (k, v) => { if (String(v).length > 9216) throw Error('Property too large: ' + k); P.set(k, String(v)); }, deleteProperty: k => P.delete(k), getProperties: () => Object.fromEntries(P) };
    const cget = k => { const v = C.get(k); return v && v[1] > Date.now() ? v[0] : null; };
    const resp = r => ({ getResponseCode: () => r.code, getContentText: () => new TextDecoder().decode(r.body), getContent: () => signed(r.body) });
    const blob = u => ({ getBytes: () => signed(u), getDataAsString: () => bin(u) });
    return { P, C, env: {
      PropertiesService: { getScriptProperties: () => store },
      CacheService: { getScriptCache: () => ({ get: cget, put: (k, v, s) => { if (String(v).length > 102400) throw Error('Cache value too large'); C.set(k, [String(v), Date.now() + s * 1000]); }, getAll: ks => { const r = {}; ks.forEach(k => { const v = cget(k); if (v !== null) r[k] = v; }); return r; }, putAll: (m, s) => { for (const k in m) C.set(k, [String(m[k]), Date.now() + s * 1000]); }, remove: k => C.delete(k), removeAll: ks => ks.forEach(k => C.delete(k)) }) },
      LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock() { } }) },
      ScriptApp: { getOAuthToken: () => 'SIM-OWNER-TOKEN', getProjectTriggers: () => trig, deleteTrigger() { trig.length = 0; }, newTrigger: f => ({ timeBased: () => ({ everyHours: () => ({ create: () => trig.push(f) }) }) }) },
      ContentService: { MimeType: { JSON: 'json' }, createTextOutput: s => ({ s, setMimeType() { return this; } }) },
      UrlFetchApp: { fetchAll: a => { D.calls = (D.calls || 0) + a.length; return a.map(q => resp(D.handle(q))); } },
      Utilities: { DigestAlgorithm: { SHA_256: 1 }, Charset: { UTF_8: 1 }, getUuid: () => crypto.randomUUID(), sleep() { }, base64Encode: b => b64(uns(b)), base64EncodeWebSafe: b => b64(uns(b)).replace(/\+/g, '-').replace(/\//g, '_'), base64Decode: s => signed(Uint8Array.from(atob(s), c => c.charCodeAt(0))), computeDigest: (_, s) => signed(sha256(te.encode(s))), computeHmacSha256Signature: (s, k) => signed(hmac(s, k)), newBlob: x => blob(typeof x === 'string' ? te.encode(x) : uns(x)) },
      console: o.quiet ? { log() { }, error: (...a) => console.error(...a) } : console
    } };
  }
  /* Runs the real backend source. Every call starts with fresh globals, exactly like Apps Script. */
  function boot(source, D, o) {
    const S = services(D, o), names = Object.keys(S.env), make = new Function(...names, source + '\n;return {doPost,setup,hourly,resetHostPassword,PRIVATE};'), run = () => make(...names.map(n => S.env[n]));
    return { S, D, fn: n => run()[n](), post: q => JSON.parse(run().doPost({ postData: { contents: typeof q === 'string' ? q : JSON.stringify(q) } }).s) };
  }
  root.MCSim = { makeDrive, boot, pdf, sha256 };
})(typeof globalThis !== 'undefined' ? globalThis : window);
