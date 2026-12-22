const { chromium } = require('playwright'); const path = require('path');
(async () => { const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 1920, height: 1080 } });
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto('file://' + path.join(__dirname, 'reel.html') + '?style=3&layout=grid'); await p.evaluate(() => document.fonts.ready); await p.waitForTimeout(400);
  for (const id of ['D', 'E', 'M']) {
    await p.evaluate(id => { render(SC[id][0] + 6.2); }, id);
    await p.evaluate(() => window.pending()); await p.waitForTimeout(100);
    await (await p.$('#' + id + '_win')).screenshot({ path: path.join(__dirname, 'assets', 'thumb_' + id + '.png') }); }
  console.log('errors', errs); await b.close(); })();
