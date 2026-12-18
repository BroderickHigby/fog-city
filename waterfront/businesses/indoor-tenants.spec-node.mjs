import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import tenants from './indoor-tenants.json' with { type: 'json' };
import sites from './sites.json' with { type: 'json' };
import { BUSINESS_SHOPS, BUSINESS_VIEWS } from './views.mjs';

test('known indoor registrations keep their host but do not get a sidewalk shop kit or a sightseeing stop', () => {
  const tiles = new URL('../../public/tiles/sf/storefronts.json', import.meta.url);
  const registry = JSON.parse(readFileSync(tiles, 'utf8')).storefronts;
  const expectedHosts = new Map([
    ['sf-33a10ad65588', '201006.0008099'],
    ['sf-db5a2899ad8d', '201006.0000222'],
  ]);
  for (const [id, host] of expectedHosts) {
    const tenant = tenants.find(row => row.shop === id);
    assert.ok(tenant?.source && tenant.registration);
    assert.equal(registry.find(row => row.id === id)?.buildingId, host);
    assert.ok(BUSINESS_SHOPS.includes(id));
    assert.ok(!Object.values(BUSINESS_VIEWS).some(view => view.name === tenant.name));
  }
  const cooked = new Set(BUSINESS_SHOPS);
  assert.equal(cooked.size, BUSINESS_SHOPS.length, 'A public shop and indoor tenant cannot share an anchor');
  assert.deepEqual(cooked, new Set([...sites.map(site => site.shop).filter(Boolean), ...tenants.map(row => row.shop)]));
});
