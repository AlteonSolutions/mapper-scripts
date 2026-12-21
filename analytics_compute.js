'use strict';
/*
 * analytics_compute.js — upstream (mapper-side) computation of the Databasey
 * Analytics derived columns. Port of the validated Python reference; produces the
 * finished Gift Data / Constituent Data columns as VALUES so Excel no longer runs
 * the O(n^2) worksheet formulas.
 *
 * Validated: JS output matches the Python reference (which matches Excel's real
 * output cell-for-cell) on Chicago (Databasey) and Big Life (SW).
 *
 * API:
 *   const { computeAnalytics } = require('./analytics_compute');
 *   const out = computeAnalytics(giftRows, consRows, params);
 *   // giftRows: array of [Constituent ID, Gift Date, Gift Amount, Gift Type, Event, Spotlights]
 *   // consRows: array of [Constituent ID, Name, Type, First Gift Date, Board Member?, Street, City, State, Zip,
 *   //                     Deceased?, Lifetime Giving, Relationship Manager]
 *   //   Deceased? is optional - older callers pass nine columns and nobody is treated as
 *   //   deceased. It suppresses the five prospect flags only; the giving history is
 *   //   untouched, so what the organisation actually raised still reconciles.
 *   //   Lifetime Giving and Relationship Manager are optional too, and reach the
 *   //   output sheet only when params.includeLifetimeAndManager says so - the
 *   //   deck pilot is the only thing that reads them, and every other caller
 *   //   needs the sheet it has always had. They are passed straight through. Lifetime Giving
 *   //   is the client's own figure, which may reach back further than the window this
 *   //   file covers; Relationship Manager is whatever identifies a portfolio - a name,
 *   //   a "Yes", a code - and only blank-or-not is ever looked at.
 *   //   (Dates may be Excel serial numbers, JS Date objects, or ISO strings.)
 *   // params: { fyStartMonth, endYear, dataYears, threshold,
 *   //           donorJourneyYear=null, donorJourney=true,
 *   //           includeLifetimeAndManager=false, lastFullYearOnly=false }
 *   //   lastFullYearOnly drops every gift after endYear (the current, unfinished
 *   //   fiscal year) before anything is totalled. The cloud deck sets it; the
 *   //   analytics flow does not, and gets the file it always has.
 *   // returns { gift: {columns:[...], rows:[[...]]},
 *   //           constituent: {columns:[...], rows:[[...]]} }
 *
 * Fork settings:
 *   Databasey / Alford : { donorJourney: true }                 (default)
 *   SW                 : { donorJourney: false }                (drops both DJ columns)
 */

const EXCEL_EPOCH_MS = Date.UTC(1899, 11, 30); // 1899-12-30
const DAY_MS = 86400000;

function excelSerialToDate(n) {
  return new Date(EXCEL_EPOCH_MS + Math.round(n * DAY_MS));
}
function toDate(v) {
  let d = null;
  if (v === null || v === undefined || v === '') return null;
  if (v instanceof Date) d = isNaN(v.getTime()) ? null : v;
  else if (typeof v === 'number') d = excelSerialToDate(v);
  else if (typeof v === 'string') {
    const s = v.trim();
    if (s === '') return null;
    if (!Number.isNaN(Number(s))) d = excelSerialToDate(Number(s)); // numeric serial as text
    else { const p = new Date(s); d = isNaN(p.getTime()) ? null : p; }
  }
  // Sanitize placeholder/junk dates: Excel can't represent pre-1900 dates (its serials
  // start at 1900), so anything earlier is a bad value (e.g. "1/1/1753"). Treat as blank
  // — it then falls back to the min gift date and is excluded from year derivation.
  if (d && d.getUTCFullYear() < 1900) return null;
  return d;
}
function fyOf(date, fyStart) {
  const y = date.getUTCFullYear(), m = date.getUTCMonth() + 1;
  if (fyStart === 1) return y;
  return m >= fyStart ? y + 1 : y;
}
// A 'Deceased?' cell is read the way a person fills in a column with a question mark at
// the end of its name: blank means no, and anything they bothered to type means yes -
// including a date of death, which is what a client is most likely to put there. Only an
// explicit negative reads as "not deceased", so a stray mark does not quietly put someone
// back on a solicitation list. An absent column means nobody is marked, which keeps every
// file uploaded before the column existed working exactly as it did.
const NOT_DECEASED = new Set(['', 'no', 'n', 'false', 'f', '0', 'none', 'n/a', 'na', '-', '--']);
function isDeceased(v) {
  if (v === null || v === undefined) return false;
  if (typeof v === 'boolean') return v;
  if (typeof v === 'number') return v !== 0;
  return !NOT_DECEASED.has(String(v).trim().toLowerCase());
}

function round2(x) { return Math.round((x + (x >= 0 ? 1e-9 : -1e-9)) * 100) / 100; }
function normId(v) {
  if (v === null || v === undefined) return null;
  if (typeof v === 'number') return Number.isInteger(v) ? String(v) : String(v);
  // Lowercase to match Excel's case-insensitive SUMIF/VLOOKUP behavior.
  return String(v).trim().toLowerCase();
}
const TYPE_MAP = { 'Bequest': 'Bequests', 'Estate': 'Bequests', 'Individual': 'Individuals',
  'Foundation': 'Foundations', 'Family Foundation': 'Foundations',
  'Corporation': 'Corporations', 'Organization': 'Corporations', 'Government': '' };

const MONTHS = { january:1, february:2, march:3, april:4, may:5, june:6, july:7,
  august:8, september:9, october:10, november:11, december:12,
  jan:1, feb:2, mar:3, apr:4, jun:6, jul:7, aug:8, sep:9, sept:9, oct:10, nov:11, dec:12 };
// FY Start Month may arrive as a number (1-12) or a name ("March"); normalize to a number.
function monthNum(v) {
  if (typeof v === 'number' && v >= 1 && v <= 12) return v;
  const s = String(v).trim().toLowerCase();
  if (MONTHS[s]) return MONTHS[s];
  const n = Number(s);
  if (n >= 1 && n <= 12) return n;
  throw new Error('Unrecognized FY Start Month: ' + v);
}

// Derive End Year and Data Years from the gift data, replicating the Setup sheet formulas.
// today defaults to the run date (matches Excel's TODAY() at flow time).
function deriveYearParams(giftRows, fyStartMonth, today) {
  const fyStart = monthNum(fyStartMonth);
  const t = today || new Date();
  const fys = [];
  for (const r of giftRows) {
    const d = toDate(r[1]);
    if (d) fys.push(fyOf(d, fyStart));
  }
  if (!fys.length) throw new Error('deriveYearParams: no valid gift dates');
  fys.sort((a, b) => a - b);
  const minFY = fys[0], maxFY = fys[fys.length - 1];
  const secondSmallest = fys.length > 1 ? fys[1] : fys[0];
  const ty = t.getUTCFullYear(), tm = t.getUTCMonth() + 1;
  const currentFY = (fyStart === 1 || tm < fyStart) ? ty : ty + 1;
  const endYear = Math.min(maxFY, currentFY - 1);
  const startRaw = (minFY === 1900) ? secondSmallest : minFY;
  const startYear = Math.max(startRaw, endYear - 9);
  const dataYears = Math.max(1, endYear - startYear + 1);
  return { fyStartMonth: fyStart, endYear, dataYears };
}

// Excel-style retention classification. prev/cur are numbers or null (blank).
function retention(prev, cur, year, fgdfy) {
  const pb = prev === null, cb = cur === null;
  if (pb && cb) return 'Non-Donor';
  if (!pb && prev > 0 && cb) return 'Lost';
  if (fgdfy === year) return 'New Donor';
  if (pb && !cb && cur > 0 && fgdfy !== null && fgdfy < year) return 'Recovered';
  if (!pb && !cb && prev === cur) return 'Retained';
  // ">" with Excel type order: blank(text) > number ; number > number numeric
  const gt = (pb && !cb) ? true : (!pb && cb) ? false : (prev > cur);
  return gt ? 'Retained - Decrease' : 'Retained - Increase';
}

function computeAnalytics(giftRows, consRows, params) {
  const fyStart = monthNum(params.fyStartMonth);
  // endYear / dataYears are derived from the gift data if not supplied.
  let endYear = params.endYear, dataYears = params.dataYears;
  if (endYear == null || dataYears == null) {
    const d = deriveYearParams(giftRows, fyStart, params.today);
    endYear = d.endYear; dataYears = d.dataYears;
  }
  const threshold = params.threshold;
  const doDJ = params.donorJourney !== false;

  const years = [];
  for (let y = endYear - dataYears + 1; y <= endYear; y++) years.push(y);

  // Donor Journey anchors on "Year5" (the 6th slot in the reported window, matching the
  // template's positional ConstituentData[Year5] reference) - a donor active 5 years before
  // the end of the reported window, whose giving history through end-of-data can then be
  // charted. That requires a full 6-year window (indices 0..5); with fewer years there's no
  // meaningful history to show, so leave it blank for everyone rather than reaching outside
  // the reported window into fuller raw history (the PPT automation deletes the slide when
  // there's nothing to populate it with).
  const djYear = (params.donorJourneyYear != null) ? params.donorJourneyYear
    : (years.length >= 6 ? years[5] : null);

  // ---- prep gift rows ----
  // A cloud run stops at the last full fiscal year (Duke, December 2026, for
  // every brand): a gift dated after endYear - the current, unfinished year -
  // counts toward nothing, and a donor whose only gifts are there is not a
  // donor of this analysis. Cutting here, before any total is taken, keeps
  // every figure on one rule: Total Giving, the gift sheet, and whatever the
  // deck counts over Gift Data. Gifts before the window stay - lifetime means
  // the whole history up to that year. Undated gifts cannot be placed and
  // stay as they were. Off for the analytics flow, which gets the file it
  // always has.
  const lastFullYearOnly = !!params.lastFullYearOnly;
  const G = giftRows.map((r, src) => {
    const cid = normId(r[0]);
    const date = toDate(r[1]);
    const amt = (r[2] === '' || r[2] == null || isNaN(Number(r[2]))) ? 0 : Number(r[2]);
    const fy = date ? fyOf(date, fyStart) : null;
    return { cid, date, amt, type: r[3], event: r[4], spot: r[5], fy, src };
  }).filter(g => !(lastFullYearOnly && g.fy !== null && g.fy > endYear));

  // ---- one-pass gift aggregates ----
  const tot = new Map();          // cid -> sum
  const minFy = new Map();        // cid -> min gift fy
  const minDate = new Map();      // cid -> min gift date (ms)
  const matFull = new Map();      // cid -> Map(fy -> sum)
  const gpyKey = new Map();       // `cid|fy` -> count
  for (const g of G) {
    if (g.cid === null) continue;
    tot.set(g.cid, (tot.get(g.cid) || 0) + g.amt);
    if (g.fy !== null) {
      if (!minFy.has(g.cid) || g.fy < minFy.get(g.cid)) minFy.set(g.cid, g.fy);
      let m = matFull.get(g.cid); if (!m) { m = new Map(); matFull.set(g.cid, m); }
      m.set(g.fy, (m.get(g.fy) || 0) + g.amt);
      const k = g.cid + '|' + g.fy; gpyKey.set(k, (gpyKey.get(k) || 0) + 1);
    }
    if (g.date) {
      const t = g.date.getTime();
      if (!minDate.has(g.cid) || t < minDate.get(g.cid)) minDate.set(g.cid, t);
    }
  }
  const djSum = new Map();        // cid -> sum in FY djYear
  if (doDJ && djYear !== null) for (const g of G) if (g.cid !== null && g.fy === djYear) djSum.set(g.cid, (djSum.get(g.cid) || 0) + g.amt);

  function givingFor(cid, year) {
    const m = matFull.get(cid); if (!m) return null;
    let v = m.get(year); if (v === undefined) return null;
    v = round2(v); return v === 0 ? null : v;
  }

  // constituent lookups (first occurrence per id)
  const consFgd = new Map();      // cid -> first-gift-date raw (Date|null)
  const consType = new Map();     // cid -> type
  const consIds = new Set();
  // One row per constituent, keyed on Constituent ID and nothing else.
  //
  // Exports routinely carry a Constituent Data row per transaction rather than per
  // donor, repeating the contact ID with a different description each time - one real
  // file had 7,643 rows for 1,360 donors, the worst ID appearing 142 times. Every one
  // of those rows carries that donor's full per-year totals, because the totals are
  // computed per ID. So anything that sums a year column counts the same giving over
  // and over: that file reported $16.6M raised in 2025 against $934K of actual gifts,
  // and 7,638 donors against 1,360. The deck is built from those sums, so every
  // headline number on it was inflated.
  //
  // Identity is the ID. Names are deliberately not consulted - the duplicate rows
  // disagree about names precisely because the name describes the gift rather than the
  // person ("Tim Stokes YEA 12/30/2020"), so matching on them would merge nothing and
  // splitting on them would keep the duplicates.
  //
  // First row wins, which also matches the First Gift Date and Constituent Type already
  // taken from the first sighting. Nothing numeric is lost: the year values are derived
  // from the gift data per ID, so every duplicate row of an ID carries identical totals.
  const C = [];
  for (const r of consRows) {
    const cid = normId(r[0]);
    if (consIds.has(cid)) continue;
    const fgd = toDate(r[3]);
    consFgd.set(cid, fgd);
    consType.set(cid, r[2]);
    consIds.add(cid);
    C.push({ row: r, cid, fgd });
  }

  // ---- Constituent output ----
  // Lifetime Giving and Relationship Manager are the deck pilot's, and only
  // its Beyond the Totals panel reads them. Off by default so every other
  // submission produces the sheet it always has, column for column.
  const withExtras = !!params.includeLifetimeAndManager;
  const consCols = ['Constituent ID', 'Constituent Name', 'Constituent Type', 'First Gift Date',
    'Board Member?', 'Street Address', 'City', 'State', 'Zip Code', 'First Gift Date FY', 'Total Giving'];
  years.forEach((y, i) => { consCols.push(String(y)); if (i > 0) consCols.push(`${y} Retention`, `${y} Lift/Loss`); });
  consCols.push('Consecutive Year Donor', 'Donor Journey Donor', 'Renewals', 'Major Gift Prospect',
    'Lapsed Major Donors', 'Mid-Level Giving Prospect', 'Planned Giving Prospect', 'Deceased?');
  // Last, for the same reason Event Revenue Type is last on the gift side:
  // every index into a row below is counted forward from column A. Both are
  // passed through untouched - the client's own words - because what they mean
  // is decided where they are read, not here. Lifetime Giving may reach back
  // further than the window this file covers, which is the whole point of
  // asking for it; Relationship Manager is a name, a "Yes" or a code, and only
  // blank-or-not is ever looked at.
  if (withExtras) consCols.push('Lifetime Giving', 'Relationship Manager');

  // Drop constituents absent from Gift Data. Ports the DeleteExtraConstituents
  // macro's =COUNTIF('Gift Data'!$A:$A,A2)=0 -> delete rule. That macro ran on the
  // data file *after* this script produced it, so the gift-side aggregates above
  // are deliberately built pre-filter; only the constituent output is pruned.
  // Every derived sheet below reads consOut, so each inherits the filter.
  const giftCids = new Set();
  for (const g of G) if (g.cid !== null) giftCids.add(g.cid);

  // Constituents with at least one gift inside the reported window. Used to trim the
  // output below: the template only ever shows these `years`, and every prospect flag
  // reads window years only, so a constituent with no in-window giving carries blank
  // year columns and cannot qualify for any flag or donor sheet. Dropping them is
  // output-only - all aggregates above (Total Giving, First Gift Date fallback, gifts
  // per year) are still built from the FULL gift history, so no reported number moves.
  const windowStart = years[0];
  const windowCids = new Set();
  for (const g of G) {
    if (g.cid === null || g.fy === null) continue;
    if (g.fy >= windowStart && g.fy <= endYear) windowCids.add(g.cid);
  }

  const consOut = C.filter(c => giftCids.has(c.cid) && windowCids.has(c.cid)).map(c => {
    const cid = c.cid;
    // First Gift Date FY
    let fgdfy;
    if (c.fgd === null) fgdfy = minFy.has(cid) ? minFy.get(cid) : null;
    else { const y = c.fgd.getUTCFullYear(), m = c.fgd.getUTCMonth() + 1; fgdfy = (fyStart === 1) ? y : (m < fyStart ? y : y + 1); }
    // Total Giving
    const totalGiving = round2(tot.get(cid) || 0);
    // giving per displayed year
    const giving = {}; for (const y of years) giving[y] = givingFor(cid, y);
    // retention + lift/loss
    const ret = {}, ll = {};
    for (let i = 1; i < years.length; i++) {
      const y = years[i], prev = giving[years[i - 1]], cur = giving[y];
      const rr = retention(prev, cur, y, fgdfy); ret[y] = rr;
      // Excel does the arithmetic on the giving cells, and any operand that is a blank
      // ("" text) yields #VALUE! -> IFERROR -> blank. Mirror that: a null operand -> blank.
      let v = '';
      if (rr.startsWith('Retained -')) v = (prev === null || cur === null) ? '' : round2(cur - prev);
      else if (rr === 'Lost') v = (prev === null) ? '' : round2(-prev);
      else if (rr === 'Recovered') v = (cur === null) ? '' : round2(cur);
      ll[y] = v;
    }
    // Donor Journey (constituent) = gave in FY djYear (the reported window's Year5 slot); SW: blank
    let donorJourney = '';
    if (doDJ && djYear !== null) donorJourney = (givingFor(cid, djYear) !== null) ? 'Yes' : '';
    // window helpers
    const w4 = years.slice(-4);
    const w5 = years.slice(-5);
    const last = years[years.length - 1];
    // block = the 4 raw giving values for Year7:Year10, matching the template's
    // COUNTIFS(Year7:Year10, ">=500", "<"&Threshold) exactly. Lift/Loss (year-over-year
    // change) is a different metric and must NOT be mixed in here — a donor whose giving
    // merely fluctuated through this dollar range isn't the same as one who actually gave
    // at that level, and counting both inflates Major Gift Prospect / Lapsed Major Donors
    // with false positives (confirmed: was 149 vs the correct 90 on one real dataset).
    const block = [];
    for (const y of w4) block.push(giving[y]);
    let cntMid = 0, cntMaj = 0;
    for (const v of block) { if (v != null && v !== '') { if (v >= 500 && v < threshold) cntMid++; if (v >= threshold) cntMaj++; } }
    const y9_10 = (w4.length >= 2) ? (giving[w4[w4.length - 2]] !== null || giving[w4[w4.length - 1]] !== null) : (giving[last] !== null);
    const majorProspect = (cntMid >= 3 && y9_10) ? 'Yes' : '';
    const lapsed = (giving[last] !== null && giving[last] < threshold && cntMaj > 0) ? 'Yes' : '';
    // Renewals
    const renewals = (giving[last] !== null && giving[last] >= threshold) ? 'Yes' : '';
    // Mid-Level: w4 all nonblank, min>=250, max<1000
    let allnb4 = w4.length > 0, wmin = Infinity, wmax = -Infinity;
    for (const y of w4) { const v = giving[y]; if (v === null) allnb4 = false; else { if (v < wmin) wmin = v; if (v > wmax) wmax = v; } }
    const midlevel = (allnb4 && wmin >= 250 && wmax < 1000) ? 'Yes' : '';
    // Consecutive Year Donor / Planned Giving: gave > $0 in each of the last 5 data years.
    const consecutive = (w5.length === 5 && w5.every(y => giving[y] !== null)) ? 'Yes' : '';
    let planned = w5.length === 5;
    for (const y of w5) { const v = giving[y]; if (v === null || !(v > 0)) planned = false; }
    const plannedGiving = planned ? 'Yes' : '';

    const out = c.row.slice(0, 9);
    out.push(fgdfy, totalGiving);
    years.forEach((y, i) => {
      out.push(giving[y] === null ? '' : giving[y]);
      if (i > 0) out.push(ret[y], ll[y]);
    });
    // Prospecting is a list of people to approach, so a donor marked deceased carries no
    // prospect flag - nobody should be reported as a major gift prospect after they have
    // died. Everything above this line is left alone on purpose: their giving is a matter
    // of record, and removing it would understate what the organisation actually raised.
    // Consecutive Year Donor and Donor Journey Donor describe past behaviour rather than
    // an ask, so they stand too.
    //
    // The column reports the decision as 'Yes' or blank rather than echoing the cell, so
    // it matches every other flag in this sheet and says plainly why a row carries no
    // prospect flags. Whatever the client typed - a date of death, an x - stays in their
    // uploaded file.
    const dead = isDeceased(c.row[9]);
    if (dead) {
      out.push(consecutive, donorJourney, '', '', '', '', '');
    } else {
      out.push(consecutive, donorJourney, renewals, majorProspect, lapsed, midlevel, plannedGiving);
    }
    out.push(dead ? 'Yes' : '');
    if (withExtras) out.push(c.row[10] == null ? '' : c.row[10], c.row[11] == null ? '' : c.row[11]);
    return out;
  });

  // ---- Gift output ----
  // Event Revenue Type is last on purpose. Every index into a gift row below
  // is counted forward from column A, so a column added at the end shifts
  // nothing; putting it beside Event, where it belongs by meaning, would move
  // six columns one to the right.
  const giftCols = ['Constituent ID', 'Gift Date', 'Gift Amount', 'Gift Type', 'Event', 'Spotlights',
    'Gifts Per Year', 'Gift Month', 'Gift FY', 'Donor Journey Donor', 'FGD', 'National Breakdown',
    'Event Revenue Type'];
  // Gifts older than the reported window are dropped from the OUTPUT only. The template
  // can only ever show `years` (10 FY max), so pre-window rows are pure file weight - on a
  // real client that was 33,684 of 44,488 rows (76%), and GenerateGivingCircles copies the
  // whole workbook through a save/reopen/save cycle before deleting Gift Data from the copy.
  // Post-window (current, incomplete FY) and blank/unparseable-date rows are kept: they are
  // recent or unclassifiable, not stale - unless lastFullYearOnly took the post-window
  // ones out above, as it does on a cloud run. Every aggregate above was built from the full set,
  // so Total Giving stays lifetime and the First Gift Date fallback still sees 1997 gifts.
  const giftOut = G.map((g, idx) => {
    const gpy = g.fy !== null ? gpyKey.get(g.cid + '|' + g.fy) : '';
    const month = g.date ? g.date.getUTCMonth() + 1 : '';
    const fy = g.fy === null ? '' : g.fy;
    const dj = (doDJ && (djSum.get(g.cid) || 0) > 0) ? 'Yes' : '';
    // FGD: constituent's First Gift Date (blank stays blank); fall back to min gift
    // date ONLY when the ID isn't in the constituent table.
    let fgd;
    if (consIds.has(g.cid)) fgd = consFgd.get(g.cid);           // Date or null(blank)
    else fgd = minDate.has(g.cid) ? new Date(minDate.get(g.cid)) : null;
    // Output integer Excel serial (not a Date object) so SheetJS writes a clean date serial
    // without applying a UTC→local timezone offset that would produce fractional values.
    const fgdSerial = fgd ? Math.round((fgd.getTime() - EXCEL_EPOCH_MS) / DAY_MS) : null;
    const t = consType.get(g.cid);
    let nat = TYPE_MAP.hasOwnProperty(t) ? TYPE_MAP[t] : 'Individuals';
    const raw = giftRows[g.src];
    // raw[0] is the original Constituent ID — pass through as-is (normId only used internally for matching).
    // raw[6] is the kind of event revenue - gift or sponsorship - which only
    // means anything where raw[4] names an event.
    return [raw[0], raw[1], raw[2], raw[3], raw[4], raw[5], gpy, month, fy, dj, fgdSerial, nat,
            raw[4] ? (raw[6] || '') : ''];
  }).filter((row, idx) => {
    // map is 1:1 with G, so idx still indexes G here.
    const fy = G[idx].fy;
    return fy === null || fy >= windowStart;
  });

  // ---- Donor / Prospect sheet outputs ----
  // Column index helpers into a consOut row (0-based):
  //   years[0] giving  → 11
  //   years[k] giving  → 3k+9  (k >= 1)
  //   years[k] ret     → 3k+10 (k >= 1)
  //   flag cols base   → 3n+9  (n = years.length)
  //     +0 Consecutive Year Donor, +1 DJ, +2 Renewals, +3 Major Gift Prospect,
  //     +4 Lapsed Major Donors, +5 Mid-Level, +6 Planned Giving, +7 Deceased?
  //   Deceased? is appended last on purpose. Every index above is an offset counted
  //   forward from column A, so adding a column at the end shifts nothing; putting it
  //   beside Board Member?, where it belongs by meaning, would move every giving,
  //   retention and flag column one to the right and the macro reads them by position.
  var _n = years.length;
  var _gIdx = function(k) { return k === 0 ? 11 : 3 * k + 9; };
  var _rIdx = function(k) { return 3 * k + 10; };
  var _fBase = 3 * _n + 9;
  var _F_CON = _fBase, _F_REN = _fBase + 2, _F_MGP = _fBase + 3,
      _F_LMD = _fBase + 4, _F_MID = _fBase + 5, _F_PLN = _fBase + 6;
  var _lK = _n - 1;
  var _endGIdx = _gIdx(_lK);
  var _endRIdx = _lK >= 1 ? _rIdx(_lK) : null;
  var _prevGIdx = _lK >= 1 ? _gIdx(_lK - 1) : null;

  var _idNameCols = ['Constituent ID', 'Constituent Name'];
  function _flagRows(fi) {
    return consOut.filter(function(r) { return r[fi] === 'Yes'; })
      .map(function(r) { return [r[0], r[1]]; });
  }

  // All Donors: gave in EndYear
  var allDonorsCols = ['Constituent ID', 'Constituent Name', 'Street Address', 'City', 'State', 'Zip Code', 'Giving'];
  var allDonorsRows = consOut
    .filter(function(r) { return r[_endGIdx] !== '' && r[_endGIdx] !== null; })
    .map(function(r) { return [r[0], r[1], r[5], r[6], r[7], r[8], r[_endGIdx]]; });

  // Major Donors: gave more than the threshold in EndYear.
  //
  // Known inconsistency, left alone on purpose. Mid-level, lapsed and renewals
  // all count a gift of exactly the threshold as major, and so do the deck's
  // gift-level charts; this list does not. A donor who gave precisely $10,000
  // against a $10,000 threshold is therefore major on the slides and missing
  // from the Major Donors map and the prospecting workbook - 24 donors on one
  // real client.
  //
  // It was changed to >= and changed back. The browser pipeline is being
  // compared against the flow it replaces, and a comparison is only worth
  // anything if the two differ by mechanism alone. Fixing a rule at the same
  // time makes every difference ambiguous. Worth fixing afterwards, as its own
  // decision, when a changed number can be attributed to the thing that
  // changed it.
  var majorDonorsRows = consOut
    .filter(function(r) { return r[_endGIdx] !== '' && r[_endGIdx] !== null && r[_endGIdx] > threshold; })
    .map(function(r) { return [r[0], r[1], r[5], r[6], r[7], r[8], r[_endGIdx]]; });

  // Decreased Giving Donors
  var decreasedCols = ['Constituent ID', 'Constituent Name',
    String(endYear - 1) + ' Giving', String(endYear) + ' Giving', 'Loss'];
  var decreasedRows = (_endRIdx !== null && _prevGIdx !== null)
    ? consOut.filter(function(r) { return r[_endRIdx] === 'Retained - Decrease'; })
        .map(function(r) {
          var prev = r[_prevGIdx] !== '' ? r[_prevGIdx] : null;
          var cur  = r[_endGIdx]  !== '' ? r[_endGIdx]  : null;
          var loss = (prev !== null && cur !== null) ? round2(cur - prev) : '';
          return [r[0], r[1], prev !== null ? prev : '', cur !== null ? cur : '', loss];
        })
    : [];

  // Consecutive Giving Donors: last up-to-5 years of giving
  var _c5k = [];
  for (var _k = Math.max(0, _lK - 4); _k <= _lK; _k++) _c5k.push(_k);
  var consecCols = ['Constituent ID', 'Constituent Name'].concat(
    _c5k.map(function(k) { return String(years[k]) + ' Giving'; }));
  var consecRows = consOut
    .filter(function(r) { return r[_F_CON] === 'Yes'; })
    .map(function(r) {
      return [r[0], r[1]].concat(_c5k.map(function(k) { return r[_gIdx(k)] !== '' ? r[_gIdx(k)] : ''; }));
    });

  // All Prospects: constituents with at least one prospect flag = "Yes"
  var allProspectsCols = ['Constituent ID', 'Constituent Name',
    'Renewals', 'Major Gift Prospect', 'Lapsed Major Donors',
    'Mid-Level Giving Prospect', 'Planned Giving Prospect'];
  var allProspectsRows = consOut
    .filter(function(r) {
      return r[_F_REN] === 'Yes' || r[_F_MGP] === 'Yes' || r[_F_LMD] === 'Yes' ||
             r[_F_MID] === 'Yes' || r[_F_PLN] === 'Yes';
    })
    .map(function(r) {
      return [r[0], r[1], r[_F_REN] || '', r[_F_MGP] || '', r[_F_LMD] || '',
              r[_F_MID] || '', r[_F_PLN] || ''];
    });

  return {
    gift:                    { columns: giftCols,          rows: giftOut },
    constituent:             { columns: consCols,           rows: consOut },
    allDonors:               { columns: allDonorsCols,      rows: allDonorsRows },
    majorDonors:             { columns: allDonorsCols,      rows: majorDonorsRows },
    allProspects:            { columns: allProspectsCols,   rows: allProspectsRows },
    renewals:                { columns: _idNameCols,        rows: _flagRows(_F_REN) },
    majorGiftProspects:      { columns: _idNameCols,        rows: _flagRows(_F_MGP) },
    lapsedMajorDonors:       { columns: _idNameCols,        rows: _flagRows(_F_LMD) },
    midLevelProspects:       { columns: _idNameCols,        rows: _flagRows(_F_MID) },
    plannedGivingProspects:  { columns: _idNameCols,        rows: _flagRows(_F_PLN) },
    decreasedGivingDonors:   { columns: decreasedCols,      rows: decreasedRows },
    consecutiveGivingDonors: { columns: consecCols,         rows: consecRows },
  };
}

module.exports = { computeAnalytics, deriveYearParams };
