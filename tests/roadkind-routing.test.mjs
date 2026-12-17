import assert from 'node:assert/strict';
import test from 'node:test';
import { canonicalCity, routeReport } from '../api/_roadkind-routing.js';

const base = { status: 'deceased', provinceTerritory: 'ontario', observationPlace: 'roadOrHighway', roadType: 'municipal', animal: 'unknownWildlife' };

test('Chinese, Traditional Chinese, upper-case, French-style and suffixed Oakville names all normalise', () => {
  for (const name of ['Oakville', 'OAKVILLE', ' oakville ', '奥克维尔', '奧克維爾', '奥克维尔市', 'Oakville, ON', 'Ville d\u2019Oakville', 'Ｏａｋｖｉｌｌｅ']) {
    assert.equal(canonicalCity(name), 'oakville', name);
  }
  assert.equal(canonicalCity('多伦多'), 'toronto');
  assert.equal(canonicalCity('Montréal'), null);
  assert.equal(canonicalCity(''), null);
});

test('奥克维尔 dead animal on a municipal road routes to Oakville / HSOMH', () => {
  assert.equal(routeReport({ ...base, city: '奥克维尔' }).primary[0].id, 'oakville-hsomh');
});

test('奥克维尔 injured animal routes to HSOMH, park routes to HSOMH + provincial', () => {
  assert.equal(routeReport({ ...base, status: 'injured', city: '奥克维尔' }).primary[0].id, 'oakville-hsomh');
  const park = routeReport({ ...base, city: '奧克維爾', observationPlace: 'parkOrTrail' });
  assert.deepEqual(park.primary.map(x => x.id), ['oakville-hsomh']);
  assert.deepEqual(park.secondary.map(x => x.id), ['provincial-wildlife-service']);
});

test('多伦多 routes to Toronto 311; provincial highway still goes to MTO; emergency overrides all', () => {
  assert.equal(routeReport({ ...base, city: '多伦多' }).primary[0].id, 'toronto-311');
  assert.equal(routeReport({ ...base, city: '奥克维尔', roadType: 'provincialHighway' }).primary[0].id, 'ontario-mto');
  assert.deepEqual(routeReport({ ...base, city: '奥克维尔', immediateDanger: true }).primary.map(x => x.id), ['emergency']);
});

test('Oakville name outside Ontario is not routed to HSOMH', () => {
  assert.equal(routeReport({ ...base, provinceTerritory: 'manitoba', city: 'Oakville' }).primary[0].id, 'local-wildlife-or-animal-service');
});
