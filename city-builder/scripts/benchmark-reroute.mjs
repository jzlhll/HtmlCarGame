import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import {
  advanceStep, beginTrip, initializeSimulation, openFixtureBuildings, seedFixtureFreight, seedFixtureHousehold,
  seedFixtureStock, seedFixtureStoreStock, synchronizeCity,
} from '../src/simulation.js';
import { exportCitySnapshot, importCitySnapshot } from '../src/storage.js';
import { applyBuild, cellKey, createBuilding, createCity, getRoadRoute, recordTransaction } from '../src/world.js';

const CHECKPOINT = 1660;
const CLOSE = 1680;
const CUT = { x: 25, y: 25 };
const PREVIOUS = { x: 23, y: 25 };
const WALKER = { x: 24, y: 25 };

function build(city, command) {
  const result = applyBuild(city, command);
  assert.ok(result.ok, `${command.tool} ${cellKey(command.start.x, command.start.y)}: ${result.reason}`);
  return result;
}

function street(city, from, to) {
  for (const tool of ['road', 'pipe']) {
    build(city, { tool, start: { x: from[0], y: from[1] }, end: { x: to[0], y: to[1] } });
  }
}

function place(city, tool, x, y, entranceOffset = 0) {
  build(city, { tool, start: { x, y }, direction: 'north', entranceOffset });
  const building = createBuilding(city, city.zones.at(-1));
  building.paid = 0;
  return building;
}

function advanceTo(city, step) {
  while (city.step < step) advanceStep(city);
}

function occupants(city, point) {
  return {
    family: city.simulation.families.find(family => family.id === point.family),
    carrier: city.simulation.trucks.find(truck => truck.id === point.truck),
    unaffected: city.simulation.families.find(family => family.id === point.unaffectedFamily)?.members[0],
  };
}

function makeCheckpoint() {
  const city = initializeSimulation(createCity({ mapId: 'benchmark', seed: 1950 }));
  city.benchmark = { subset: true };
  recordTransaction(city, { category: 'construction', label: '定向回放准备经费', amount: 20000 });
  street(city, [0, 9], [10, 9]);
  street(city, [2, 9], [2, 25]);
  street(city, [2, 25], [39, 25]);
  street(city, [23, 23], [30, 23]);
  for (const x of [23, 24, 30]) street(city, [x, 23], [x, 25]);
  build(city, { tool: 'pump', start: { x: 4, y: 7 }, direction: 'south' });
  synchronizeCity(city);
  advanceTo(city, CHECKPOINT);

  const firstHome = place(city, 'residential', 18, 26);
  const secondHome = place(city, 'residential', 32, 26);
  const factory = place(city, 'industrial', 20, 26, 2);
  const shop = place(city, 'commercial', 30, 26);
  const workplace = place(city, 'industrial', 34, 26);
  openFixtureBuildings(city, [firstHome, secondHome, factory, shop, workplace]);
  const family = seedFixtureHousehold(city, { buildingId: firstHome.id, suite: 0, members: [[66, 'retired', 7]] });
  const neighbor = seedFixtureHousehold(city, { buildingId: secondHome.id, suite: 0, members: [[64, 'retired', 7]] });
  const unrelated = seedFixtureHousehold(city, { buildingId: secondHome.id, suite: 1, members: [[39, 'worker', 7]] });

  seedFixtureStock(city, factory.id, 2);
  seedFixtureStoreStock(city, shop.id, factory.id, 1);
  const truck = seedFixtureFreight(city, factory.id, shop.id, 2);
  const [walker] = family.members;
  family.shopId = shop.id;
  family.shopperId = walker.id;
  beginTrip(city, walker, 'shop', shop.id, shop.roadCell, 'walk', PREVIOUS);
  assert.deepEqual(walker.trip.route[1], WALKER);
  walker.position = WALKER;
  walker.trip.index = 1;
  walker.trip.history.push(PREVIOUS);
  walker.trip.onRoad = true;
  const [commuter] = unrelated.members;
  commuter.jobId = workplace.id;
  const commuteStart = { x: 38, y: 25 };
  beginTrip(city, commuter, 'work', workplace.id, workplace.roadCell, 'walk', commuteStart);
  commuter.position = commuter.trip.route[1];
  commuter.trip.index = 1;
  commuter.trip.history.push(commuteStart);
  assert.ok(!commuter.trip.route.some(point => point.x === CUT.x && point.y === CUT.y));
  assert.ok(truck.trip.route.some(point => point.x === CUT.x && point.y === CUT.y));
  synchronizeCity(city);
  const snapshot = exportCitySnapshot(city);
  assert.deepEqual(exportCitySnapshot(importCitySnapshot(snapshot)), snapshot);
  return { snapshot, ids: { family: family.id, other: neighbor.id, walker: walker.id,
    truck: truck.id, unaffected: commuter.id, unaffectedFamily: unrelated.id, store: shop.id } };
}

function replay(snapshot, ids, mode) {
  const city = importCitySnapshot(snapshot);
  const beforeGoods = city.simulation.totals.sold;
  const original = occupants(city, ids);
  const previousRoute = structuredClone(original.unaffected.trip);
  const beforeRoad = original.family.members[0].trip.route.length - 1 - original.family.members[0].trip.index;
  const start = mode === 'on-time' ? CUT : WALKER;
  build(city, { tool: 'demolish', start, end: CUT });
  const reachableStart = mode === 'on-time' ? WALKER : PREVIOUS;
  const alternateRoute = getRoadRoute(city, reachableStart, original.family.members[0].trip.target);
  const forecastMinutes = alternateRoute.length - 1;
  assert.equal(forecastMinutes, mode === 'on-time' ? 10 : 11);
  const bypass = city.roads;
  const began = performance.now();
  synchronizeCity(city);
  const recalculationMs = performance.now() - began;
  const { family, carrier, unaffected } = occupants(city, ids);
  assert.equal(unaffected.id, ids.unaffected);
  assert.deepEqual(unaffected.trip, previousRoute);
  assert.equal(carrier.shipment?.quantity, 2);
  assert.ok(carrier.trip.route.every(point => bypass[cellKey(point.x, point.y)]));
  const shopper = family.members[0];
  const reserved = family.shopId === ids.store && family.shopperId === shopper.id;
  if (mode === 'on-time') {
    assert.equal(reserved, true);
    assert.equal(shopper.trip.route.length - 1, 10);
    assert.equal(shopper.trip.nextMoveStep, CHECKPOINT + 2);
  } else {
    assert.equal(reserved, false);
    assert.equal(shopper.trip?.kind === 'shop', false);
  }

  const edited = exportCitySnapshot(city);
  const restored = importCitySnapshot(edited);
  advanceTo(city, CLOSE + 2);
  advanceTo(restored, CLOSE + 2);
  assert.deepEqual(exportCitySnapshot(city), exportCitySnapshot(restored));
  const bought = family.boughtDay === 1;
  assert.equal(bought, mode === 'on-time');
  const other = city.simulation.families.find(family => family.id === ids.other);
  assert.equal(other.boughtDay, 1);
  const deliveries = city.ledger.filter(row => row.label === '工业交付税' && row.step > CHECKPOINT);
  assert.equal(deliveries.length, 1);
  assert.equal(deliveries[0].amount, 4);
  const sales = city.ledger.filter(row => row.label === '销售税' && row.step > CHECKPOINT);
  assert.equal(sales.length, city.simulation.totals.sold - beforeGoods);
  if (bought) assert.ok(sales.some(row => row.step === CLOSE));
  return { removed: start === CUT ? [CUT] : [WALKER, CUT], initialRemainingRoadSteps: beforeRoad,
    forecastMinutes, reservedAfterEdit: reserved,
    originalFamilyBought: bought, alternateFamilyBought: other.boughtDay === 1,
    cargoAfterEdit: 2, cargoDeliveredAt: deliveries[0].step, saleSteps: sales.map(row => row.step),
    unchangedCommuter: unaffected.id, recalculationMs };
}

const directory = resolve(process.argv[2] ?? '/tmp/coastal-benchmark');
await mkdir(directory, { recursive: true });
const { snapshot, ids } = makeCheckpoint();
const report = { checkpoint: CHECKPOINT, close: CLOSE, ids, onTime: replay(snapshot, ids, 'on-time'), late: replay(snapshot, ids, 'late') };
await writeFile(join(directory, 'reroute-1950.json'), JSON.stringify(snapshot));
await writeFile(join(directory, 'reroute-1950-report.json'), JSON.stringify(report, null, 2));
process.stdout.write('Benchmark 19:50 reroute checks passed.\n');
