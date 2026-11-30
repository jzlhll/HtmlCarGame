import assert from 'node:assert/strict';
import { parseArgs } from 'node:util';
import { advanceStep, initializeSimulation, synchronizeCity } from '../src/simulation.js';
import { exportCitySnapshot, importCitySnapshot } from '../src/storage.js';
import { applyBuild, createCity, getWaterNetworks, previewBuild } from '../src/world.js';

function build(city, command) {
  const result = applyBuild(city, command);
  assert.ok(result.ok, result.reason);
  synchronizeCity(city);
}

function openingCity() {
  const city = initializeSimulation(createCity());
  const start = { x: 24, y: 25 };
  const end = { x: 43, y: 25 };
  build(city, { tool: 'road', start, end });
  build(city, { tool: 'pipe', start, end });

  const pump = { tool: 'pump', start: { x: 42, y: 23 }, direction: 'south' };
  const checkpoint = exportCitySnapshot(city);
  const restored = importCitySnapshot(checkpoint);
  const wrongIntake = { ...pump, direction: 'north' };
  const wrongPreview = previewBuild(city, wrongIntake);
  assert.equal(wrongPreview.ok, false);
  assert.deepEqual(wrongPreview.conflicts[0], { x: 42, y: 25, reason: '泵站进水口必须紧邻淡水湖' });
  assert.deepEqual(previewBuild(restored, wrongIntake), wrongPreview);
  assert.equal(applyBuild(restored, wrongIntake).ok, false);
  assert.deepEqual(exportCitySnapshot(restored), checkpoint);

  build(city, pump);
  build(city, { tool: 'residential', start: { x: 26, y: 23 }, direction: 'south' });
  build(city, { tool: 'residential', start: { x: 28, y: 23 }, direction: 'south' });
  build(city, { tool: 'industrial', start: { x: 38, y: 26 }, direction: 'north' });
  build(city, { tool: 'commercial', start: { x: 34, y: 26 }, direction: 'north' });
  assert.equal(city.money, 9200);
  assert.equal(city.population, 0);
  assert.deepEqual(city.ledger.map(({ amount }) => amount), [-1200, -400, -1200]);
  assert.deepEqual(city.zones.map(({ roadCell }) => roadCell.x), [26, 28, 38, 34]);
  assert.equal(getWaterNetworks(city).networks[0]?.capacity, 48);
  return city;
}

try {
  const { values } = parseArgs({ options: { step: { type: 'string', default: '0' }, help: { type: 'boolean' } } });
  if (values.help) {
    process.stdout.write('Usage: node scripts/opening.mjs [--step <integer>] > opening.json\n');
  } else {
    const step = Number(values.step);
    if (!/^\d+$/.test(values.step) || !Number.isSafeInteger(step)) throw new Error('Step must be a non-negative safe integer.');

    const city = openingCity();
    while (city.step < step) advanceStep(city);
    const snapshot = exportCitySnapshot(city);
    assert.deepEqual(exportCitySnapshot(importCitySnapshot(snapshot)), snapshot);
    process.stdout.write(`${JSON.stringify(snapshot, null, 2)}\n`);
  }
} catch (error) {
  process.stderr.write(`Opening fixture failed: ${error.message}\n`);
  process.exitCode = 1;
}
