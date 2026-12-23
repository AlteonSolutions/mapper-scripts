// Records the real HF cloud-deck flow, end to end, as a screencast of frames with wall-clock
// timestamps, and logs every click target so the video can draw a cursor and brackets on top.
// Nothing leaves this machine: env.js answers Power Automate and the maps service locally.
const { open } = require('./env'); const fs = require('fs'), path = require('path');
const X = require('../../node_modules/xlsx');
const RUN = 'main', FILE = 'Synthetic Theatre Co - Development Data File.xlsx';
const FIX = path.join(__dirname, 'assets', FILE), BAD = path.join(__dirname, 'assets', 'first-try', FILE);
const OUT = path.join(__dirname, 'rec', RUN); fs.rmSync(OUT, { recursive: true, force: true }); fs.mkdirSync(path.join(OUT, 'f'), { recursive: true });
const EVENTS = ['Spring Gala', 'Golf Classic'];
const EVENT = { 'Spring Gala Tickets': ['Spring Gala', 'Gift'], 'Spring Gala Sponsor': ['Spring Gala', 'Sponsorship'], 'Golf Classic Foursome': ['Golf Classic', 'Gift'], 'Golf Classic Sponsor': ['Golf Classic', 'Sponsorship'] };
const SPOT = { 'Subscription Series': 'Season Ticket Holders', 'Box Office': 'Tickets' };
(async () => {
  const { b, p, log } = await open({ viewport: { width: 900, height: 700 }, dsf: 2 });
  await p.addStyleTag({ content: '#mapperFiles .mf-videos, #mapperFiles .mf-keep { display:none !important }' });
  const ev = []; const frames = []; const now = () => Date.now() / 1000;
  const mark = (name, extra = {}) => { ev.push(Object.assign({ t: now(), name }, extra)); };
  const box = async sel => p.evaluate(s => { const e = typeof s === 'string' ? document.querySelector(s) : null; if (!e) return null; const r = e.getBoundingClientRect(); return [r.left, r.top, r.width, r.height]; }, sel);
  const boxEl = async h => h.evaluate(e => { const r = e.getBoundingClientRect(); return [r.left, r.top, r.width, r.height]; });
  const cdp = await p.context().newCDPSession(p); let fi = 0;
  cdp.on('Page.screencastFrame', async f => { const name = 'f' + String(fi++).padStart(5, '0') + '.jpg';
    fs.writeFileSync(path.join(OUT, 'f', name), Buffer.from(f.data, 'base64')); frames.push([f.metadata.timestamp, name, f.metadata.scrollOffsetY]);
    cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => {}); });
  const wait = ms => p.waitForTimeout(ms);
  const scrollTo = async (sel, block = 'center') => { await p.evaluate(([s, bl]) => { const e = document.querySelector(s); if (e) e.scrollIntoView({ block: bl, behavior: 'smooth' }); }, [sel, block]); await wait(900); };
  // a click the viewer sees coming: the cursor travels during `lead`, then the click lands
  // the real mouse travels the same eased path the video's cursor will, so hover states agree with it
  let mx = 450, my = 640;
  const glide = async (x, y, ms) => { const x0 = mx, y0 = my, n = Math.max(8, Math.round(ms / 40));
    for (let i = 1; i <= n; i++) { const k = i / n, e = k < .5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
      mx = x0 + (x - x0) * e; my = y0 + (y - y0) * e; await p.mouse.move(mx, my); mark('mouse', { x: mx, y: my }); await wait(ms / n); } };
  const click = async (sel, name, lead = 1100, h = null) => { const el = h || await p.$(sel); await el.evaluate(e => e.scrollIntoView({ block: 'nearest' })); await wait(250); const bx = await boxEl(el);
    mark('aim', { name, box: bx }); await glide(bx[0] + bx[2] / 2, bx[1] + bx[3] / 2, lead); await wait(150);
    mark('click', { name, box: await boxEl(el), x: mx, y: my }); await p.mouse.down(); await wait(90); await p.mouse.up(); };
  // the details are filled in without the cursor: focus the box, then type
  const fill = async (sel, text, name) => { await p.evaluate(s => document.querySelector(s).scrollIntoView({ block: 'nearest' }), sel); await wait(200);
    mark('aim', { name, box: await box(sel) }); await wait(350); await p.focus(sel); await wait(250); await p.type(sel, text, { delay: 55 }); mark('typed', { name, box: await box(sel) }); await wait(450); };
  const type = async (sel, text, name) => { await click(sel, name, 900); await p.type(sel, text, { delay: 55 }); mark('typed', { name, box: await box(sel) }); await wait(350); };
  await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 88, maxWidth: 1800, maxHeight: 1400, everyNthFrame: 1 });
  await p.mouse.move(mx, my); await wait(2500); mark('start');

    // 1. the template, from the sector page
    const dlP = p.waitForEvent('download');
    await click('a:has-text("Download Data Template"), button:has-text("Download Data Template")', 'template', 1600);
    const dl = await dlP; const tpath = path.join(OUT, 'template.xlsx'); await dl.saveAs(tpath);
    mark('downloaded', { file: dl.suggestedFilename(), sheets: X.readFile(tpath).SheetNames });
    await wait(2200);
    // 2. the sector
    await click('.category-btn-icon >> nth=0', 'sector', 1500); await wait(3800); mark('form');
    // 3. your details
    await p.evaluate(() => { document.querySelector('#mapper-first-name').style.scrollMarginTop = '120px'; }); await scrollTo('#mapper-first-name', 'start'); await wait(300);
    await fill('#mapper-first-name', 'Jordan', 'first'); await fill('#mapper-last-name', 'Lee', 'last'); await fill('#mapper-email', 'jordan@example.org', 'email');
    await fill('#mapper-client-name', 'Synthetic Theatre Co', 'client');
    await fill('#mapper-board-members', '12', 'board');
    mark('aim', { name: 'fy', box: await box('#mapper-fy-display') }); await wait(600); await p.evaluate(() => document.querySelector('#mapper-fy-display').click()); await wait(500);
    await p.evaluate(() => document.querySelector('#mapper-fy-options .mp-opt[data-v="July"]').scrollIntoView({ block: 'nearest' })); mark('fyopen', { box: await box('#mapper-fy-options') }); await wait(1100);
    await p.evaluate(() => document.querySelector('#mapper-fy-options .mp-opt[data-v="July"]').click()); mark('typed', { name: 'fy', box: await box('#mapper-fy-display') }); await wait(500);
    await fill('#mapper-major-giving-threshold', '10000', 'threshold');
    await fill('#mapper-fundraising-expenses', '185000', 'expenses');
    mark('fields_done', { boxes: { panel: await box('#mapperClientPanel') } });
    await wait(1200);
    // the logo
    await scrollTo('#mapper-logo-box', 'center'); { const lb = await box('#mapper-logo-box'); mark('logo_aim', { box: lb }); await glide(lb[0] + lb[2] / 2, lb[1] + lb[3] / 2, 1200); await wait(500);
      mark('logo'); await p.setInputFiles('#mapper-logo', path.join(__dirname, 'assets/Synthetic Theatre Logo.png')); await wait(1300); mark('logo_done', { box: await box('#mapper-logo-box') }); await wait(700); }
    // 4. upload: first a file with a column missing, then the same file fixed. The second has to
    // follow within five seconds, or the tool's "Still working" note comes up under the error.
    await scrollTo('#uploadBox', 'center'); const ub = await box('#uploadBox'), ux = ub[0] + ub[2] / 2, uy = ub[1] + ub[3] / 2;
    mark('upload_aim', { box: ub }); await glide(ux, uy, 900); await wait(250);
    mark('upload'); await p.setInputFiles('#fileInput', BAD);
    await p.waitForFunction(() => /missing required column/.test(document.querySelector('#uploadBox').innerText), null, { timeout: 4000 });
    await wait(150); mark('error', { box: await box('#uploadBox') }); await glide(ub[0] + ub[2] + 40, uy + 70, 700); await wait(500);
    mark('reupload_aim', { box: await box('#uploadBox') }); await glide(ux, uy, 900); await wait(250);
    mark('reupload'); await p.setInputFiles('#fileInput', FIX);
    await p.waitForSelector('#categoryInput', { state: 'visible', timeout: 60000 }); mark('read_done', { box: await box('#uploadBox') });
    if (await p.isVisible('#mapperSlowNote')) throw new Error('the "Still working" note is in the recording');
    await wait(2500);
    // 5. events
    await scrollTo('#categoryInput', 'center');
    for (const e of EVENTS) { await type('#categoryInput', e, 'event_' + e); await click('#addCategoryBtn', 'add_' + e, 800); await wait(600); }
    await wait(800); await click('#startMappingBtn', 'continue', 1200); await wait(900);
    // 6. the mapping cards
    const card = () => p.evaluate(() => { const b = [...document.querySelectorAll('.category-btn')].filter(x => x.offsetParent && x.getAttribute('data-mapping-type'));
      return b.length ? { appeal: b[0].getAttribute('data-appeal'), type: b[0].getAttribute('data-mapping-type') } : null; });
    const seen = {};
    for (let g = 0; g < 100; g++) {
      if (await p.isVisible('#allDoneCard')) break;
      const c = await card();
      if (!c) { const next = await p.$('#completionNextButton:visible, #startConstituentMappingBtn:visible, button.continue-btn:visible, button:visible:has-text("Continue to Gift Type Mapping")'); if (!next) throw new Error('no way on from a finished step');
        await p.evaluate(() => { const e = [...document.querySelectorAll('button')].find(x => x.offsetParent && /^Continue to/.test(x.textContent.trim())); if (e) e.scrollIntoView({ block: 'center', behavior: 'smooth' }); }); await wait(900);
        mark('stepdone'); await wait(1300); await click(null, 'next', 1000, next); await wait(900); continue; }
      seen[c.type] = (seen[c.type] || 0) + 1;
      let want = 'Skip';
      if (c.type === 'event' && EVENT[c.appeal]) want = 'e' + EVENTS.indexOf(EVENT[c.appeal][0]) + ':' + EVENT[c.appeal][1];
      if (c.type === 'spotlight' && SPOT[c.appeal]) want = SPOT[c.appeal];
      if (c.type === 'gifttype') want = /Pledge/.test(c.appeal) ? 'Pledge Payment' : 'Cash';
      if (c.type === 'constituent') want = { Household: 'Individual', Business: 'Corporation' }[c.appeal];
      if (seen[c.type] === 1) { await p.evaluate(() => { const e = [...document.querySelectorAll('.category-btn')].find(x => x.offsetParent); e && e.closest('.mapping-card, .appeal-card, div').scrollIntoView({ block: 'center', behavior: 'smooth' }); }); await wait(900); }
      const h = await p.$(`.category-btn[data-appeal="${c.appeal}"][data-category="${want}"][data-mapping-type="${c.type}"]`);
      mark('card', { type: c.type, appeal: c.appeal, want, n: seen[c.type] });
      await wait(seen[c.type] <= 2 ? 1400 : 500);
      await click(null, c.type + ':' + c.appeal + '>' + want, seen[c.type] <= 3 ? 1100 : 700, h); await wait(900);
    }
    // 7. submit
    await scrollTo('#allDoneCard', 'center'); mark('alldone', { box: await box('#allDoneCard') }); await wait(2500);
    await click('#customSubmitBtn', 'submit', 1300);
    await wait(1500); await scrollTo('#mapperCloudProgress', 'center'); mark('building', { box: await box('#mapperCloudProgress') });
    await p.waitForSelector('#mapperFiles', { state: 'visible', timeout: 600000 }); mark('files_shown');
    await wait(1500); await scrollTo('#mapperFiles', 'start'); await wait(600);
    const rows = await p.$$eval('#mapperFiles .mf-row', rs => rs.map(r => { const b = r.getBoundingClientRect(); return { text: r.innerText, box: [b.left, b.top, b.width, b.height] }; }));
    mark('files', { panel: await box('#mapperFiles'), rows, all: await box('#mapperFiles .mf-btn-all'), videos: await box('#mapperFiles .mf-videos, #mapperFiles .mf-video') });
    await wait(3000);
    const zipP = p.waitForEvent('download'); await click('#mapperFiles .mf-btn-all', 'downloadall', 1500);
    const z = await zipP; mark('zip', { file: z.suggestedFilename() }); await z.saveAs(path.join(OUT, 'files.zip'));
    await wait(2500);
  mark('end'); await wait(500);
  await cdp.send('Page.stopScreencast');
  fs.writeFileSync(path.join(OUT, 'rec.json'), JSON.stringify({ frames, ev, log, dpr: 2, vw: 900, vh: 700 }, null, 1));
  fs.writeFileSync(path.join(OUT, 'rec.js'), 'window.REC_' + RUN.toUpperCase() + ' = ' + JSON.stringify({ frames, ev, dpr: 2, vw: 900, vh: 700 }) + ';');
  console.log(RUN, 'frames', frames.length, 'events', ev.length); console.log(log.filter(l => !/stubbed/.test(l)).slice(0, 20).join('\n'));
  console.log(ev.filter(e => ['downloaded', 'zip', 'files'].includes(e.name)).map(e => JSON.stringify(e).slice(0, 400)).join('\n'));
  await b.close();
})().catch(e => { console.log('FAILED', e.message); process.exit(1); });
