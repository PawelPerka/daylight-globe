// Rebuilds site/data/ from Natural Earth and the IANA time zone database (all public domain).
const fs = require('node:fs'), path = require('node:path');
const { topology } = require('topojson-server'), simple = require('topojson-simplify'), { quantize } = require('topojson-client');
const NE = 'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/';
const get = async url => { const r = await fetch(url); if (!r.ok) throw new Error(`${r.status} ${url}`); return r.text(); };
const save = (name, note, body) => fs.writeFileSync(path.join(__dirname, '../site/data', name), note + body);
const table = o => '{\n' + Object.entries(o).sort(([a], [b]) => a < b ? -1 : 1).map(([k, v]) => `${k}:${JSON.stringify(v)}`).join(',\n') + '\n};\n';

(async () => {
  const world = JSON.parse(await get(NE + 'ne_50m_admin_0_countries.geojson'));
  const places = JSON.parse(await get(NE + 'ne_10m_populated_places_simple.geojson'));
  const tab = await get('https://raw.githubusercontent.com/eggert/tz/main/zone.tab');

  const byIso = {}, zones = {};
  for (const line of tab.split('\n')) if (line && line[0] !== '#') { const c = line.split('\t'); (byIso[c[0]] ??= []).push(c[2]); }
  for (const f of world.features) {
    const p = f.properties; f.id = p.ADM0_A3; f.properties = { n: p.NAME_LONG };
    if (byIso[p.ISO_A2_EH]) zones[f.id] = byIso[p.ISO_A2_EH];
  }
  const ids = new Set(world.features.map(f => f.id));
  const topo = quantize(simple.simplify(simple.presimplify(topology({ countries: world }), simple.sphericalTriangleArea), 1e-6), 1e5);

  const all = {}, cities = {};
  for (const { properties: p } of places.features) {
    const id = p.adm0_a3 === 'SSD' ? 'SDS' : p.adm0_a3; // South Sudan's code differs between the two files
    if (ids.has(id)) (all[id] ??= []).push([p.name, +(+p.latitude).toFixed(2), +(+p.longitude).toFixed(2), p.pop_max, p.pop_min]);
  }
  for (const id in all) {
    const list = all[id].sort((a, b) => b[3] - a[3]);
    const large = list.filter(c => c[3] >= 250000 && (c[4] >= 250000 || c[3] >= 1e6));
    cities[id] = (large.length ? large : list.slice(0, 1)).map(c => c.slice(0, 3));
  }
  save('world.js', '// Country outlines, simplified from Natural Earth 1:50m (public domain). TopoJSON.\n', 'window.WORLD=' + JSON.stringify(topo) + ';\n');
  save('cities.js', "// Large cities by country code, largest first: [name, lat, lon]. From Natural Earth populated places (public domain).\n// Cities of 250,000+ people (suburbs of a larger metro area left out), or a country's largest city where none is that big.\n", 'window.CITIES=' + table(cities));
  save('zones.js', '// Time zones used in each country, by country code. From the IANA time zone database (public domain).\n', 'window.ZONES=' + table(zones));
})();
