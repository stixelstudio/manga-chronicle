/* Talks to the private backend. Holds the two device passes (reading, host) and the short queue of unsent reading events. */
(function () {
  const url = (window.MC_CONFIG || {}).api || '', demo = window.MCDemo;
  const store = { get: (k, d) => { try { const v = localStorage.getItem('mc7.' + k); return v === null ? d : JSON.parse(v); } catch { return d; } }, set: (k, v) => { try { localStorage.setItem('mc7.' + k, JSON.stringify(v)); return true; } catch { return false; } }, del: k => { try { localStorage.removeItem('mc7.' + k); } catch { } } };
  if (demo) { const m = {}; store.get = (k, d) => k in m ? JSON.parse(m[k]) : d; store.set = (k, v) => { m[k] = JSON.stringify(v); return true; }; store.del = k => { delete m[k]; }; }
  class ApiError extends Error { constructor(c, m) { super(m); this.c = c; } }
  const HOST = new Set(['overview', 'issues', 'link', 'revoke', 'scan', 'add', 'sync', 'fixCovers', 'step', 'edit', 'cover', 'backup', 'backups', 'restore', 'migrate']);
  const OPEN = new Set(['status', 'newSalt', 'setup', 'login', 'unlock']);
  async function call(a, q = {}, o = {}) {
    const body = { a, ...q }; if (!OPEN.has(a)) body.t = o.token || store.get(HOST.has(a) ? 'host' : 'reader', '');
    let r;
    if (demo) r = await demo.call(body, o.signal);
    else {
      if (!url) throw new ApiError('config', 'This library is not connected yet.');
      for (let n = 0; ; n++) {
        try {
          const x = await fetch(url, { method: 'POST', body: JSON.stringify(body), credentials: 'omit', redirect: 'follow', referrerPolicy: 'no-referrer', signal: o.signal, keepalive: !!o.keepalive });
          r = JSON.parse(await x.text()); break; // Apps Script shows an HTML page when it is overloaded
        } catch (e) {
          if (e.name === 'AbortError') throw e;
          if (n >= (o.tries ?? 2) || navigator.onLine === false) throw new ApiError('net', 'Connection lost. Check your internet and retry.');
          await new Promise(s => setTimeout(s, 700 * 2 ** n));
        }
      }
    }
    if (r.ok) return r.d;
    if (r.e.c === 'signin') { store.del(HOST.has(a) ? 'host' : 'reader'); dispatchEvent(new CustomEvent('mc-signin', { detail: HOST.has(a) ? 'host' : 'reader' })); }
    throw new ApiError(r.e.c, r.e.m);
  }
  const b64 = u => btoa(String.fromCharCode(...u)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  /* The password itself never leaves the device. */
  async function passKey(pw, salt) {
    const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(pw), 'PBKDF2', false, ['deriveBits']);
    return b64(new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: new TextEncoder().encode(salt), iterations: 210000 }, k, 256)));
  }
  const device = () => { const u = navigator.userAgent, pad = /iPad/.test(u) || (/Macintosh/.test(u) && navigator.maxTouchPoints > 1); return (pad ? 'iPad' : /iPhone/.test(u) ? 'iPhone' : /Android/.test(u) ? 'Android' : /Mac/.test(u) ? 'Mac' : /Windows/.test(u) ? 'Windows' : 'Computer') + (matchMedia('(display-mode: standalone)').matches || navigator.standalone ? ' app' : ' browser'); };
  window.MCApi = { call, passKey, device, store, ApiError, demo: !!demo, ready: !!(demo || url) };
})();
