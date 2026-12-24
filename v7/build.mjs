/* Joins the source into dist/web (the site) and dist/backend/Code.gs (paste into Apps Script). No packages needed. */
import fs from 'node:fs'; import path from 'node:path'; import crypto from 'node:crypto';
const at = p => new URL(p, import.meta.url), rd = p => fs.readFileSync(at(p), 'utf8'), out = (p, s) => { fs.mkdirSync(path.dirname(at(p).pathname), { recursive: true }); fs.writeFileSync(at(p), s); };
fs.rmSync(at('dist'), { recursive: true, force: true }); fs.cpSync(at('web'), at('dist/web'), { recursive: true });
const js = ['js/rules.js', 'js/api.js', 'js/state.js', 'js/ui.js', 'js/reader.js', 'js/studio.js', 'js/app.js']; out('dist/web/js/rules.js', rd('shared/rules.js'));
const v = crypto.createHash('sha256').update(js.map(f => rd('dist/web/' + f)).join('') + rd('web/css/app.css') + rd('web/config.js')).digest('hex').slice(0, 8), tag = f => `<script src="${f}?v=${v}"></script>`;
const csp = x => `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'self' ${x}; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self' https://script.google.com https://script.googleusercontent.com; worker-src 'self' blob:; manifest-src 'self'; base-uri 'none'; form-action 'none'">`;
const page = (c, d, s) => rd('web/index.html').replace('<!--CSP-->', csp(c)).replace('<!--DEMO-->', d).replace('<!--SCRIPTS-->', s.map(tag).join('\n')).replace('__V__', v);
out('dist/web/index.html', page("'wasm-unsafe-eval'", '', ['config.js', ...js]));
out('dist/web/demo.html', page("'unsafe-eval'", '<b class="demo">Demo</b>', ['demo/gas.js', 'demo/fixtures.js', 'demo/demo.js', ...js]));
out('dist/web/demo/gas.js', rd('sim/gas.js')); out('dist/web/demo/fixtures.js', rd('sim/fixtures.js')); out('dist/web/demo/demo.js', rd('sim/demo.js')); out('dist/web/demo/main.js', rd('backend/main.js'));
if (fs.existsSync(at('backend/config.private.js'))) out('dist/backend/Code.gs', [rd('backend/config.private.js'), rd('shared/rules.js'), rd('backend/main.js')].join('\n')); out('dist/backend/appsscript.json', rd('backend/appsscript.json'));
console.log('Built ' + v);
