const { chromium } = require('playwright'); const path = require('path');
(async () => { const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 1920, height: 1080 } });
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto('file://' + path.join(__dirname, 'howto.html'));
  console.log(errs); console.log(await p.evaluate(() => [T_END, BEATS.map(b => (b.kind + ':' + (b.head || b.id || b.step)).replace(/<br>/g, ' ') + '@' + b.s.toFixed(1) + '-' + b.e.toFixed(1)).join('\n')].join('\n')));
  await b.close(); })();
