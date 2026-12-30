const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const site = path.join(__dirname, '../site');
global.window = globalThis;
for (const f of ['sun.js', 'data/world.js', 'data/cities.js', 'data/zones.js']) require(path.join(site, f));

const near = (a, b, by) => assert.ok(Math.abs(a - b) <= by, `${a} is not within ${by} of ${b}`);
const minutes = ms => (ms / 6e4) % 1440;

test('Warsaw, 30 December 2026: sunrise 06:45, sunset 14:32 UTC', () => {
  const d = Sun.day(Date.UTC(2026, 11, 30), 52.23, 21.01);
  near(minutes(d.rise), 6 * 60 + 45, 1.5);
  near(minutes(d.set), 14 * 60 + 32, 1.5);
  near(d.high, 14.6, .1);
});
test('Sydney, June solstice: about 9 h 54 min', () => near(Sun.day(Date.UTC(2026, 5, 21), -33.87, 151.21).h, 9.9, .03));
test('Polar day and night have no sunrise or sunset', () => {
  const night = Sun.day(Date.UTC(2026, 11, 21), 80, 0), day = Sun.day(Date.UTC(2026, 5, 21), 80, 0);
  assert.equal(night.h, 0); assert.equal(day.h, 24);
  for (const d of [night, day]) { assert.equal(d.rise, null); assert.equal(d.set, null); }
});
test('Cities and zones belong to countries on the map', () => {
  const ids = new Set(WORLD.objects.countries.geometries.map(g => g.id));
  for (const k of [...Object.keys(CITIES), ...Object.keys(ZONES)]) assert.ok(ids.has(k), k);
});
test('Every local file named in index.html exists', () => {
  const html = fs.readFileSync(path.join(site, 'index.html'), 'utf8');
  for (const [, f] of html.matchAll(/(?:src|href)="([^"#]+)"/g)) assert.ok(fs.existsSync(path.join(site, f)), f);
});
