import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { isDeepStrictEqual } from 'node:util';
import { advanceStep, synchronizeCity } from '../src/simulation.js';
import { exportCitySnapshot, importCitySnapshot } from '../src/storage.js';
import { applyBuild } from '../src/world.js';

const [initialPath, finalPath, samplePath] = process.argv.slice(2);
if (!initialPath || !finalPath || !samplePath) {
  process.stdout.write('Usage: node scripts/benchmark-compare.mjs <initial.json> <browser-final.json> <browser-sample.json>\n');
  process.exit(1);
}

const read = async path => JSON.parse(await readFile(path, 'utf8'));
const [origin, expected, sample] = await Promise.all([read(initialPath), read(finalPath), read(samplePath)]);
const city = importCitySnapshot(origin);
const finish = importCitySnapshot(expected);
const cut = { x: 33, y: 15 };
synchronizeCity(city);
for (const [name, step, confirmed = true] of sample.operations) {
  if (name !== 'demolish' && name !== 'repair') continue;
  assert.ok(confirmed && step >= city.step && step <= finish.step, name);
  while (city.step < step) advanceStep(city);
  const result = applyBuild(city, { tool: name === 'demolish' ? 'demolish' : 'road', start: cut });
  assert.ok(result.ok, result.reason);
  synchronizeCity(city);
}

while (city.step < finish.step) advanceStep(city);
const actual = exportCitySnapshot(city);
const balance = entry => {
  const { step, population, money, simulation, ledger } = entry;
  const taxes = {};
  let completedFreight = 0;
  for (const transaction of ledger) {
    if (transaction.category !== 'income') continue;
    taxes[transaction.label] = (taxes[transaction.label] ?? 0) + transaction.amount;
    if (transaction.label === '工业交付税') completedFreight++;
  }
  return {
    step, population, money, produced: simulation.totals.produced, delivered: simulation.totals.delivered, sold: simulation.totals.sold,
    completedFreight, taxes,
  };
};
const result = { browser: balance(finish), replay: balance(city),
  samePerformanceFacts: isDeepStrictEqual(balance(finish), balance(city)),
  sameFullSnapshot: isDeepStrictEqual(actual, expected) };
process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
if (!result.samePerformanceFacts || !result.sameFullSnapshot) process.exitCode = 1;
