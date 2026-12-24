/* Demo: the real backend code, running in this page against a made-up Drive. Nothing is sent anywhere. */
(function () {
  let B, code; const wait = ms => new Promise(r => setTimeout(r, ms));
  globalThis.simThumb = f => { const c = document.createElement('canvas'), g = c.getContext('2d'); c.width = 320; c.height = 480; const t = MCDemo.title(f), hue = MCDemo.hue(f), k = [...f.name].reduce((a, x) => (a * 31 + x.charCodeAt(0)) >>> 0, 7); g.fillStyle = `hsl(${hue} 45% 30%)`; g.fillRect(0, 0, 320, 480); for (let i = 0; i < 5; i++) { g.fillStyle = `hsl(${hue + (k >>> i) % 40} 55% ${45 + i * 9}%)`; g.beginPath(); const x = (k >>> i * 3) % 320, y = 60 + (k >>> i * 2) % 260; if (i % 2) g.arc(x, y, 34 + (k >>> i) % 70, 0, 7); else { g.moveTo(x, y); g.lineTo(x + 150, y + 170); g.lineTo(x - 140, y + 210); } g.fill(); } g.fillStyle = '#fff'; g.font = '800 34px Jakarta,sans-serif'; const w = t.split(' '); w.forEach((s, i) => g.fillText(s, 22, 52 + i * 38, 276)); g.font = '700 22px Jakarta,sans-serif'; g.fillText(f.name.replace(/\.pdf$/, ''), 22, 452, 276); return Uint8Array.from(atob(c.toDataURL('image/jpeg', .8).split(',')[1]), x => x.charCodeAt(0)); };
  window.MCDemo = {
    title: f => (B.cfg.sources.find(s => f.id.startsWith(s.root.slice(0, 9))) || {}).title || '', hue: f => ({ moon: 262, tide: 200, pape: 140, robo: 28, long: 350, disc: 310 })[f.id.slice(5, 9)] ?? 262,
    call: async (q, sig) => { await wait(q.a === 'open' ? 260 : 60); if (sig?.aborted) throw new DOMException('', 'AbortError'); if (MCDemo.offline) throw new MCApi.ApiError('net', 'Connection lost. Check your internet and retry.'); return B.post(q); },
    ready: (async () => {
      if (document.readyState === 'loading') await new Promise(r => addEventListener('DOMContentLoaded', r));
      const src = (await Promise.all(['js/rules.js', 'demo/main.js'].map(u => fetch(u).then(r => r.text())))).join('\n'); const D = MCSim.makeDrive(), cfg = MCFixtures(D); B = MCSim.boot('var PRIVATE=' + JSON.stringify(cfg) + ';\n' + src, D, { quiet: true }); B.cfg = cfg; MCDemo.B = B;
      const salt = 's'.repeat(43), t = B.post({ a: 'setup', code: B.fn('setup'), key: await MCApi.passKey('demo1234', salt), salt, device: 'Demo host' }).d.token; let j = B.post({ a: 'sync', t }).d; while (j.state === 'running') j = B.post({ a: 'step', t }).d; code = B.post({ a: 'link', t }).d.code; MCDemo.code = code;
      if (!/empty/.test(location.search)) { const L = B.post({ a: 'boot', t }).d.lib, now = Date.now(), ev = []; L.items.slice(0, 7).forEach((i, k) => ev.push({ id: 'd' + k, i: i[0], k: 'done', n: 14, p: 14, g: 0, t: now - (9 - k) * 36e5, s: 420 })); ev.push({ id: 'd8', i: L.items[7][0], k: 'page', p: 6, n: 14, v: '1-6', g: 0, t: now - 6e5, s: 200 }); B.post({ a: 'events', t, events: ev }); B.post({ a: 'flag', t, list: 'fav', id: L.series[0].id, on: true }); }
      if (!/gate/.test(location.search)) MCApi.store.set('reader', B.post({ a: 'unlock', code }).d.token);
    })()
  };
})();
