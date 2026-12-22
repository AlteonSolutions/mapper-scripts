// Drive the real Interactive Donor Map: zoom from the metro area into the densest
// cluster, then switch the heat map from donors to giving. One screenshot per frame.
const { chromium } = require('playwright'); const path = require('path'), fs = require('fs');
const SRC = path.resolve(process.argv[2] || 'Interactive Donor Map.html');   // the map the pipeline built for the sample client
const OUT = path.join(__dirname, 'mapframes');
const N = 114, A = { c: [39.725, -104.985], z: 10.4 }, B = { c: [39.737, -104.973], z: 12.6 };
const eio = x => x < .5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
(async () => { const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 1500, height: 860 } });
  await p.goto('file://' + SRC); await p.waitForTimeout(4000);
  const info = await p.evaluate(() => { const k = Object.keys(window).find(k => k.startsWith('map_')); window.M = window[k];
    M.options.zoomSnap = 0; M.options.zoomAnimation = false; M.options.fadeAnimation = false;
    const boxes = [...document.querySelectorAll('.leaflet-control-layers-overlays label')].map(l => { const r = l.getBoundingClientRect(); return { t: l.textContent.trim(), x: r.left, y: r.top, w: r.width, h: r.height }; });
    return boxes; });
  fs.writeFileSync(path.join(__dirname, 'mapinfo.json'), JSON.stringify(info)); console.log(info);
  let last = '';
  for (let f = 0; f < N; f++) {
    const k = eio(Math.max(0, Math.min(1, (f - 8) / 52)));
    const z = A.z + (B.z - A.z) * k, c = [A.c[0] + (B.c[0] - A.c[0]) * k, A.c[1] + (B.c[1] - A.c[1]) * k];
    const key = z.toFixed(4) + c.join();
    if (f === 82) await p.evaluate(() => { const ins = [...document.querySelectorAll('.leaflet-control-layers-overlays input')];
      ins[1].click(); ins[0].click(); });                    // giving on, donors off
    if (key !== last || f === 82) {
      await p.evaluate(([c, z]) => M.setView(c, z, { animate: false }), [c, z]); last = key;
      await p.waitForTimeout(140);
      await p.waitForFunction(() => [...document.querySelectorAll('.leaflet-tile')].every(t => t.complete), null, { timeout: 8000 }).catch(() => {});
      await p.waitForTimeout(60);
    }
    await p.screenshot({ path: path.join(OUT, 'm' + String(f).padStart(3, '0') + '.jpg'), quality: 92, type: 'jpeg' });
  }
  await b.close(); console.log('done'); })();
