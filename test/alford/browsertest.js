const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  page.on('console', m => console.log('[console.' + m.type() + '] ' + m.text()));
  page.on('pageerror', e => console.log('[pageerror] ' + e.message + '\n' + (e.stack || '')));
  page.on('requestfailed', r => console.log('[requestfailed] ' + r.url() + ' — ' + (r.failure() && r.failure().errorText)));
  page.on('response', r => { if (r.status() >= 400) console.log('[http ' + r.status() + '] ' + r.url()); });
  const q = new URLSearchParams({
    client: 'Pulmonary Fibrosis Foundation - Corporate',
    contact: 'Mary Petersen', email: 'mary@heyfundraiser.com',
    fy: 'July', threshold: '10000', board: '18', now: '2026-10-01T12:00:00'
  });
  await page.goto('http://localhost:8077/test-alford-pipeline.html?' + q, { waitUntil: 'load' });
  console.log('page loaded');
  await page.setInputFiles('#logo',
    '/home/user/alford-pilot/ref/2026.10.21 14.50/Uploaded Data/Client Logo.png');
  await page.setInputFiles('#file',
    '/home/user/alford-pilot/ref/2026.10.21 14.50/Uploaded Data/Pulmonary Fibrosis Foundation - Corporate Data File.xlsx');
  console.log('file set');
  try {
    await page.waitForFunction(() => window.__alfordResult !== undefined, null, { timeout: 60000 });
  } catch (e) {
    console.log('TIMED OUT waiting for a result');
  }
  console.log('--- page log ---');
  console.log(await page.evaluate(() => document.getElementById('log').innerText));
  console.log('--- result ---');
  console.log(JSON.stringify(await page.evaluate(() => window.__alfordResult || null), null, 2));
  // Downloaded rather than read across the debugger bridge: the same path the
  // mapper itself uses, and it does not need megabytes copied into a JS array.
  const fs = require('fs');
  const has = await page.evaluate(() => typeof window.__download === 'function');
  if (has) {
    for (const name of ['deck.pptx', 'prospecting.xlsx', 'modeling.xlsx']) {
      const [download] = await Promise.all([
        page.waitForEvent('download'),
        page.evaluate(n => window.__download(n), name)
      ]);
      const to = '/tmp/claude-0/-home-user-mapper-scripts/549be815-f0b1-5478-80b6-56e8fe15cd37/scratchpad/browser_' + name;
      await download.saveAs(to);
      console.log('wrote browser_' + name + ' (' + fs.statSync(to).size.toLocaleString() + ' bytes)');
    }
  }
  console.log('--- globals ---');
  console.log(JSON.stringify(await page.evaluate(() => ({
    XLSX: !!window.XLSX, pipeline: !!window.AlfordPipeline, fflate: !!window.fflate,
    compute: !!window.AlfordPPTCompute, deck: !!window.AlfordDeck, fill: !!window.AlfordDeckFill,
    workbooks: !!window.AlfordWorkbooks, modeling: !!window.AlfordModeling
  }))));
  await browser.close();
})();
