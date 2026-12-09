// The whole pipeline in a real browser, maps included.
//
// browsertest.js proved the deck and the workbooks build in a browser. This
// adds the part that leaves it: a cross-origin POST to the map service,
// carrying a token, which means a CORS preflight the browser itself has to be
// satisfied by. None of that can be exercised from Node, because Node does not
// enforce the same-origin policy - it will happily make a request a browser
// would refuse to.
//
// The page is served from localhost:8077 and the service listens on
// 127.0.0.1:8095. Different port, so genuinely cross-origin.
//
//   node test/alford/browsermaps.js <data.xlsx>
const fs = require('fs');
const { chromium } = require('playwright');

const DATA = process.argv[2];
// Overridable so the page can be served from the real production origin.
// The point of this test is the browser's same-origin policy, and that turns
// on the Origin header the page sends - so a run that serves the page from
// localhost is testing a different origin than production will use.
const PAGE = process.env.PAGE_URL || 'http://localhost:8077/test-alford-pipeline.html';
// Extra Chromium flags, for pointing a real hostname at a local server. Given
// as JSON, because the flag that does that - --host-resolver-rules=MAP a b -
// has spaces inside one argument and splitting on them hands Chromium two
// bare words it reads as pages to open.
const EXTRA = (function () {
  const raw = (process.env.CHROME_ARGS || '').trim();
  if (!raw) return [];
  if (raw[0] === '[') return JSON.parse(raw);
  return raw.split(' ').filter(Boolean);
})();
// MAPS_URL=none leaves mapsapi out of the link entirely, so the page has to
// find the endpoint in mapper.js's own constant - which is the configuration
// path a real run uses.
const MAPS = process.env.MAPS_URL === 'none' ? '' : (process.env.MAPS_URL || 'http://127.0.0.1:8095');
const TOKEN = process.env.MAPS_TOKEN || '';
const OUT = '/tmp/claude-0/-home-user-mapper-scripts/549be815-f0b1-5478-80b6-56e8fe15cd37/scratchpad/';
if (!DATA) { console.error('usage: browsermaps.js <data.xlsx>'); process.exit(2); }

(async () => {
  const browser = await chromium.launch({ args: ['--no-sandbox'].concat(EXTRA) });
  const page = await browser.newPage();

  // Everything the browser objects to shows up here and nowhere else. A CORS
  // refusal in particular is a console message and a failed request; the
  // fetch() that caused it just rejects with "Failed to fetch".
  const problems = [];
  page.on('console', m => {
    const t = m.text();
    if (m.type() === 'error' || /CORS|Access-Control|blocked/i.test(t)) problems.push('console: ' + t);
    console.log('[console.' + m.type() + '] ' + t);
  });
  page.on('pageerror', e => { problems.push('pageerror: ' + e.message); console.log('[pageerror] ' + e.message); });
  page.on('requestfailed', r => {
    const f = r.failure();
    problems.push('requestfailed: ' + r.url() + ' - ' + (f && f.errorText));
    console.log('[requestfailed] ' + r.url() + ' - ' + (f && f.errorText));
  });

  // Watch the preflight and the real POST specifically.
  const seen = [];
  page.on('request', r => {
    if (r.url().indexOf('/api/generate') >= 0) seen.push({ phase: 'request', method: r.method() });
  });
  page.on('response', async r => {
    if (r.url().indexOf('/api/generate') < 0) return;
    const h = r.headers();
    seen.push({ phase: 'response', method: r.request().method(), status: r.status(),
                acao: h['access-control-allow-origin'] || null,
                acah: h['access-control-allow-headers'] || null,
                enc: h['content-encoding'] || null });
  });

  const q = new URLSearchParams({
    client: 'Pulmonary Fibrosis Foundation - Development',
    contact: 'Mary Petersen', email: 'mary@heyfundraiser.com',
    fy: 'July', threshold: '10000', board: '18', now: '2026-10-01T12:00:00',
  });
  if (MAPS) q.set('mapsapi', MAPS);
  if (TOKEN) q.set('mapstoken', TOKEN);

  console.log('page   : %s', PAGE);
  console.log('service: %s  (cross-origin)\n', MAPS);
  await page.goto(PAGE + '?' + q, { waitUntil: 'load' });
  await page.setInputFiles('#file', DATA);

  const t0 = Date.now();
  try {
    await page.waitForFunction(() => window.__alfordResult !== undefined, null, { timeout: 15 * 60 * 1000 });
  } catch (e) {
    console.log('\nTIMED OUT waiting for a result');
  }

  console.log('\n--- page log ---');
  console.log(await page.evaluate(() => document.getElementById('log').innerText));

  const res = await page.evaluate(() => window.__alfordResult || null);
  console.log('\n--- result ---');
  console.log(JSON.stringify(res, null, 2));

  console.log('\n--- what the browser did with /api/generate ---');
  seen.forEach(s => console.log('   %j', s));
  const preflight = seen.find(s => s.method === 'OPTIONS' && s.phase === 'response');
  const post = seen.find(s => s.method === 'POST' && s.phase === 'response');
  console.log('   preflight  : %s', preflight
    ? 'OPTIONS ' + preflight.status + ', allow-origin ' + preflight.acao
    : '(none seen - the browser may have had it cached)');
  console.log('   actual POST: %s', post
    ? 'POST ' + post.status + ', allow-origin ' + post.acao + ', encoding ' + post.enc
    : '(none)');

  // Pull the files out the way the page itself hands them over.
  if (res && !res.error) {
    const names = await page.evaluate(() => Object.keys(window.__files || {}));
    for (const name of names) {
      const [dl] = await Promise.all([
        page.waitForEvent('download'),
        page.evaluate(n => window.__download(n), name)
      ]);
      const to = OUT + 'bm_' + name;
      await dl.saveAs(to);
      console.log('   saved bm_%s (%s bytes)', name, fs.statSync(to).size.toLocaleString());
    }
  }

  console.log('\n--- verdict ---');
  const ok = res && !res.error && res.maps && res.maps.files
             && ['all', 'major', 'regional', 'local'].every(k => res.maps.files.indexOf(k) >= 0);
  console.log('   maps came back through the browser : %s', ok ? 'YES' : 'NO');
  if (res && res.mapError) console.log('   map error: %s', res.mapError);
  console.log('   images placed in the deck          : %s', res && res.log ? res.log.images : '?');
  console.log('   slides removed                     : %s', res && res.log ? res.log.deleted : '?');
  console.log('   elapsed                            : %ds', Math.round((Date.now() - t0) / 1000));
  if (problems.length) {
    console.log('\n   browser complained %d time(s):', problems.length);
    problems.slice(0, 8).forEach(p => console.log('      ' + p));
  } else {
    console.log('   browser raised nothing');
  }

  await browser.close();
  process.exit(ok ? 0 : 1);
})();
