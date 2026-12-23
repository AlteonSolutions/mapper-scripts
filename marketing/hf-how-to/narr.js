const { chromium } = require('playwright'); (async () => { const b = await chromium.launch(); const p = await b.newPage(); await p.goto('file://' + __dirname + '/howto.html');
require('fs').writeFileSync('narr.json', JSON.stringify(await p.evaluate(() => ({ end: T_END, n: NARRATION })))); await b.close(); })();
