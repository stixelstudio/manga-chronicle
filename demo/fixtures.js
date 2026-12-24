/* Made-up library for the demo and the tests. No real titles, no real pages. */
(function (root) {
  root.MCFixtures = function (D) {
    const id = n => ('demo-' + n + '-xxxxxxxxxxxxxxxxxxxxxxxx').slice(0, 33), cache = D.add({ name: 'Cover cache' }, id('cache'));
    const S = [['Moon Courier', 'moon', 'chapters', 'complete', 262, 'Night Courier'], ['Tide Runners', 'tide', 'chapters', 'ongoing', 200, 'Ocean Explorer'], ['Paper Garden', 'paper', 'chapters', 'complete', 140, 'Garden Keeper'], ['Robo Neighbour', 'robo', 'volumes', 'unverified', 28, 'Time Traveller'], ['Robo Neighbour Long Tales', 'long', 'volumes', 'unverified', 350, ''], ['Discover', 'disc', 'titles', 'unverified', 310, '']];
    const src = S.map(([title, k, type, status, hue, fan]) => ({ title, root: D.add({ name: title }, id(k)), type, status, author: 'Demo studio', fan, hue }));
    const vol = (r, n) => D.add({ name: n, parents: [r] }, id(r.slice(5, 9) + n.replace(/\W/g, ''))), P = (r, f, name, sub, o) => D.pdf(f, name, { title: src.find(s => s.root === r).title, sub, hue: src.find(s => s.root === r).hue + (o?.dh || 0), ...o }, (id(r.slice(5, 9)).slice(0, 10) + sub.replace(/\W/g, '') + 'yyyyyyyyyyyyyyyyyyyyyyyyyyyyy').slice(0, 33));
    let [a, b, c, d, e, f] = src.map(s => s.root);
    [[1, [1, 2, 3, 4]], [2, [5, 6, 7]], [10, [8, 9, '9.1', '9.2', '9.10']]].forEach(([v, ch]) => { const x = vol(a, 'Volume ' + v); ch.forEach(n => P(a, x, `Chapter ${n}.pdf`, 'Chapter ' + n, { pages: n === 2 ? 9 : 14, wide: n === 1 ? 6 : 0, dh: v * 3 })); });
    let n = 1; for (let v = 1; v <= 6; v++) { const x = vol(b, 'Volume ' + v); for (let k = 0; k < 9; k++, n++) P(b, x, `Chapter ${n}.pdf`, 'Chapter ' + n, { dh: v * 4 }); } const on = vol(b, 'ONGOING'); for (let k = 0; k < 7; k++, n++) P(b, on, `Chapter ${n}.pdf`, 'Chapter ' + n);
    const pg = vol(c, 'Volume 1'); ['First Seed', 'Rain Letter', 'The Paper Bee'].forEach((t, k) => P(c, pg, `Vol. 1 Ch. ${k + 1} ${t}.pdf`, 'Chapter ' + (k + 1), { pages: 5 })); vol(c, '!ONGOING');
    [['Volume 1-10', 1], ['Volume 11-20', 11]].forEach(([g, s]) => { const x = vol(d, g); for (let k = s; k < s + 10; k++) P(d, x, `Volume ${k}.pdf`, 'Volume ' + k); });
    [1, 2, 3, 6, 7, 10].forEach(k => P(e, e, `Volume ${k}.pdf`, 'Volume ' + k));
    ['Clockwork Tea', 'Last Bus Home', 'Small Thunder', 'Wall-E? No.', 'Zero & One'].forEach((t, k) => P(f, f, t + '.pdf', t, { dh: k * 47 }));
    return { coverCache: cache, sources: src.map(({ hue, ...s }) => s) };
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
