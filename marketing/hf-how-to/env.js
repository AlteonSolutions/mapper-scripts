// Opens the real mapper as an HF cloud-deck client would see it, with every outside call that
// could touch production answered locally: Power Automate and the maps service never see a request.
const { chromium } = require('playwright'); const path = require('path'), fs = require('fs');
const REPO = process.env.REPO || path.join(__dirname, '..', '..');   // or another checkout, to record a branch before it merges
const ALLOW = ['fonts.googleapis.com', 'fonts.gstatic.com', 'cdnjs.cloudflare.com', 'storage.googleapis.com', 'assets.cdn.filesafe.space'];
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.xlsx': 'application/octet-stream', '.pptx': 'application/octet-stream', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png' };
// a stand-in for the donor map, the size of a real one, because the download panel shows its size
let _mh; const MAPHTML = () => _mh || (_mh = Buffer.from('<!doctype html><title>Interactive Donor Map</title>' + ' '.repeat(14234919)).toString('base64'));
function tinyPng() { return fs.readFileSync(path.join(__dirname, 'assets', 'mapstub.b64'), 'utf8').trim(); }
async function open(opts = {}) {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: opts.viewport || { width: 1440, height: 900 }, deviceScaleFactor: opts.dsf || 1.5, acceptDownloads: true });
  const p = await ctx.newPage(); const log = [];
  p.on('pageerror', e => log.push('pageerror ' + e.message));
  await p.route('**/*', async route => {
    const u = new URL(route.request().url());
    if (u.hostname === 'getdatabasey.com') {
      if (u.pathname === '/heyfundraiser') {
        let h = fs.readFileSync(path.join(REPO, 'test-live-embed-local.html'), 'utf8');
        h = h.replace('</style>', '#localTestBanner{display:none!important}</style>');
        return route.fulfill({ status: 200, contentType: 'text/html', body: h });
      }
      const f = path.join(REPO, u.pathname);
      if (fs.existsSync(f) && fs.statSync(f).isFile()) return route.fulfill({ status: 200, contentType: TYPES[path.extname(f)] || 'application/octet-stream', body: fs.readFileSync(f) });
      log.push('blocked ' + u.href); return route.abort();
    }
    if (u.hostname === 'alteonsolutions.github.io') {
      const f = path.join(REPO, u.pathname.replace(/^\/mapper-scripts/, ''));
      if (fs.existsSync(f)) return route.fulfill({ status: 200, contentType: TYPES[path.extname(f)] || 'application/octet-stream', body: fs.readFileSync(f) });
      log.push('missing ' + u.href); return route.abort();
    }
    if (u.hostname.endsWith('powerplatform.com')) { log.push('stubbed PA ' + route.request().method()); return route.fulfill({ status: 202, body: '{}' }); }
    if (u.pathname.endsWith('/api/generate')) {
      log.push('stubbed maps'); await new Promise(r => setTimeout(r, +(process.env.MAPS_MS || 2000))); const png = tinyPng();
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ success: true, files: { all: png, major: png, regional: png, local: png, interactive: MAPHTML() }, center: { city: 'Denver', state: 'CO' } }) });
    }
    if (ALLOW.includes(u.hostname)) return route.continue();
    log.push('blocked ' + u.href); return route.abort();
  });
  await p.goto('https://getdatabasey.com/heyfundraiser?clouddeck=1', { waitUntil: 'load' });
  return { b, ctx, p, log };
}
module.exports = { open };
