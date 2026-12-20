// What the mapper decides about donor maps, before anything is sent.
//
// cloudMapsConfig lives inside mapper.js's IIFE and is not exported, so this
// lifts the function's own source text out of the file and evaluates it with
// the surrounding names supplied. That matters: a copy of the logic written
// here would keep passing after someone changed the original. This fails if
// the shipped function changes meaning.
//
//   node test/alford/mapsconfig.js
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const fs = require('fs');
const src = fs.readFileSync(path.join(ROOT, 'mapper.js'), 'utf8');

// Pull out `function cloudMapsConfig(...) { ... }` by balancing braces from
// the first one after the name.
function extract(name) {
  const at = src.indexOf('function ' + name + '(');
  if (at < 0) throw new Error(name + ' is not in mapper.js any more');
  let i = src.indexOf('{', at), depth = 0, end = -1;
  for (let j = i; j < src.length; j++) {
    if (src[j] === '{') depth++;
    else if (src[j] === '}') { depth--; if (depth === 0) { end = j + 1; break; } }
  }
  if (end < 0) throw new Error('could not find the end of ' + name);
  return src.slice(at, end);
}
const body = extract('cloudMapsConfig');

// The constants the real file sets, read from the real file, so the defaults
// under test are the deployed ones.
function constant(name) {
  const m = new RegExp('var\\s+' + name + '\\s*=\\s*([\'"])([\\s\\S]*?)\\1\\s*;').exec(src);
  if (!m) throw new Error(name + ' is not declared in mapper.js any more');
  return m[2];
}
const URL_CONST = constant('MAPS_API_URL');
const TOKEN_CONST = constant('MAPS_API_TOKEN');
console.log('from mapper.js:');
console.log('   MAPS_API_URL   = %j', URL_CONST);
console.log('   MAPS_API_TOKEN = %s\n', TOKEN_CONST ? '(set, ' + TOKEN_CONST.length + ' chars)' : '(empty)');

function run(opts) {
  const params = new URLSearchParams(opts.query || '');
  const sandbox = {
    CLOUD_DECK: opts.cloudDeck !== false,
    MAPS_API_URL: 'url' in opts ? opts.url : URL_CONST,
    MAPS_API_TOKEN: 'token' in opts ? opts.token : TOKEN_CONST,
    _urlParams: params
  };
  const fn = new Function('CLOUD_DECK', 'MAPS_API_URL', 'MAPS_API_TOKEN', '_urlParams',
    body + '; return cloudMapsConfig(' + JSON.stringify(opts.client || 'Some Org') + ');');
  return fn(sandbox.CLOUD_DECK, sandbox.MAPS_API_URL, sandbox.MAPS_API_TOKEN, sandbox._urlParams);
}

let fails = 0;
function check(label, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) fails++;
  console.log('%s %s', ok ? ' ok ' : 'FAIL', label);
  if (!ok) {
    console.log('        got  %j', got);
    console.log('        want %j', want);
  }
}

const T = 'tok123';
const U = 'https://maps.example.com';

// The pilot switch still governs everything.
check('pilot off -> no maps, whatever is configured',
  run({ cloudDeck: false, url: U, token: T }), null);

// An unset token is the safe default, not a broken one: the deck still builds
// and drops its four map slides.
check('no token configured -> no maps',
  run({ url: U, token: '' }), null);

// A token with nowhere to send it is equally no.
check('token but no url -> no maps',
  run({ url: '', token: T }), null);

// The ordinary run: nothing in the link, both values from the file.
check('both configured, empty link -> uses the constants',
  run({ url: U, token: T }),
  { url: U, orgName: 'Some Org', token: T });

// A link can still point a run at another deployment.
check('mapsapi in the link overrides the constant',
  run({ url: U, token: T, query: 'mapsapi=https://other.example.com' }),
  { url: 'https://other.example.com', orgName: 'Some Org', token: T });

check('mapstoken in the link overrides the constant',
  run({ url: U, token: T, query: 'mapstoken=override' }),
  { url: U, orgName: 'Some Org', token: 'override' });

// A link alone is enough even with nothing configured, which is how the
// endpoint was carried before it moved into the file.
check('link supplies both when the file configures neither',
  run({ url: '', token: '', query: 'mapsapi=' + encodeURIComponent(U) + '&mapstoken=' + T }),
  { url: U, orgName: 'Some Org', token: T });

// Centering overrides ride along.
check('centre overrides pass through',
  run({ url: U, token: T, query: 'mapscity=Chicago&mapsstate=IL&mapszip=60604' }),
  { url: U, orgName: 'Some Org', token: T,
    centerZip: '60604', centerCity: 'Chicago', centerState: 'IL' });

// The org name is what drives the HQ lookup, suffix and all - the service
// strips engagement suffixes itself.
check('client name becomes orgName verbatim',
  run({ url: U, token: T, client: 'Pulmonary Fibrosis Foundation - Development' }),
  { url: U, orgName: 'Pulmonary Fibrosis Foundation - Development', token: T });

console.log('\n%d failure(s)', fails);
process.exit(fails ? 1 : 0);
