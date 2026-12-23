// Capture howto.html frame by frame: render(t) at each frame time, screenshot.
const { chromium } = require('playwright');
const path = require('path'), fs = require('fs');
(async () => {
  const fps = Number(process.argv[2] || 30), only = process.argv[3];
  const out = path.join(__dirname, 'frames'); fs.mkdirSync(out, { recursive: true });
  const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 1920, height: 1080 } });
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto('file://' + path.join(__dirname, 'howto.html') + ''); await p.evaluate(() => document.fonts.ready);
  await p.waitForTimeout(500);
  const end = await p.evaluate(() => window.T_END);
  const times = only ? only.split(',').map(Number) : [...Array(Math.round(end * fps)).keys()].map(i => i / fps);
  const lo = +(process.env.LO || 0), hi = Math.min(times.length, +(process.env.HI || times.length));   // render a slice, so slices can run side by side
  for (let i = lo; i < hi; i++) {
    await p.evaluate(t => window.render(t), times[i]); await p.evaluate(() => window.pending());
    await p.screenshot({ path: path.join(out, (only ? 't' + times[i] : 'f' + String(i).padStart(4, '0')) + '.png') });
  }
  console.log('frames', times.length, 'errors', errs);
  await b.close();
})();
