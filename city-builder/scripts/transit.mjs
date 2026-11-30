import assert from 'node:assert/strict';
import { parseArgs } from 'node:util';
import { initializeHouseholdLiving } from '../src/living.js';
import { initializeMemberServices } from '../src/services.js';
import {
  advanceStep, assignJobs, initializeSimulation, openFixtureBuildings, seedFixtureStock, seedFixtureStoreStock, synchronizeCity,
} from '../src/simulation.js';
import { exportCitySnapshot, importCitySnapshot } from '../src/storage.js';
import { applyTransit, getTransitOverview, planTransit, startTransitPassenger } from '../src/transit.js';
import { applyBuild, createBuilding, createCity, getZoneSubsidy, recordTransaction } from '../src/world.js';

function build(city, tool, x, y, options = {}) {
  const result = applyBuild(city, { tool, start: { x, y }, ...options });
  assert.ok(result.ok, result.reason);
  return result;
}

function newHome(city, x, y, direction, entranceOffset = 0) {
  const zone = build(city, 'residential', x, y, { direction, entranceOffset }).lots[0];
  const building = createBuilding(city, zone);
  building.status = 'open';
  building.paid = getZoneSubsidy(city, 'residential');
  building.residents = 0;
  building.suites = [null, null];
  building.reservedSuites = [null, null];
  building.vacancyReasons = [null, null];
  recordTransaction(city, { category: 'construction', label: '住宅开发补助', amount: -building.paid });
  return building;
}

function seedResidentFamily(city, building, suite, worker) {
  const id = city.simulation.nextFamilyId++;
  const members = Array.from({ length: 3 }, (_, index) => {
    const employed = worker && index === 0;
    const member = { id: `${id}-${index + 1}`, age: employed ? 34 : 70, role: employed ? 'worker' : 'retired',
      birthdayOffset: 7, birthdayDay: 7, jobId: null, shift: null, trip: null, position: building.roadCell, workHistory: null };
    initializeMemberServices(member, 92);
    return member;
  });
  const family = { id, initial: false, state: 'resident', buildingId: building.id, suite,
    reservedNetworkId: null, trip: null, car: null, boughtDay: null, failedDays: 0, waitSince: null,
    shopId: null, shopperId: null, admittedStep: 0, arrivedStep: 0, transition: false, members };
  initializeHouseholdLiving(family);
  city.simulation.families.push(family);
  building.suites[suite] = id;
  building.residents += members.length;
  city.population += members.length;
  return family;
}

function layout() {
  const city = initializeSimulation(createCity({ seed: 101 }));
  for (const tool of ['road', 'pipe']) build(city, tool, 24, 25, { end: { x: 53, y: 25 } });
  build(city, 'pump', 42, 23);
  build(city, 'pump', 45, 23);
  const homes = [newHome(city, 24, 26, 'north', 1), ...[26, 28, 30, 32, 34, 38, 40]
    .map((x) => newHome(city, x, 23, 'south'))];
  const first = seedResidentFamily(city, homes[0], 0, true);
  seedResidentFamily(city, homes[0], 1, false);
  for (const home of homes.slice(1)) {
    seedResidentFamily(city, home, 0, false);
    seedResidentFamily(city, home, 1, false);
  }

  build(city, 'industrial', 48, 26, { direction: 'north', entranceOffset: 1 });
  synchronizeCity(city);
  assert.equal(city.population, 48);
  assert.equal(getTransitOverview(city).unlockedAt, 0);
  return { city, memberId: first.members[0].id };
}

function memberAt(city, memberId) {
  return city.simulation.families.flatMap(({ members }) => members).find(({ id }) => id === memberId);
}

function seek(city, step) {
  while (city.step < step) advanceStep(city);
  return city;
}

const COMMUTE_STOPS = [{ x: 25, y: 25 }, { x: 49, y: 25 }];

function checkCrowding(delay = 0) {
  const { city, memberId } = layout();
  const park = build(city, 'park', 49, 23).building;
  assert.ok(applyTransit(city, { action: 'purchase', stops: COMMUTE_STOPS }).ok);
  const plan = planTransit(city, COMMUTE_STOPS[0], COMMUTE_STOPS[1], { arriveBy: 236 });
  const line = city.transit.lines[0];
  let held = null;
  if (delay) {
    seek(city, 169);
    held = line.vehicles.find(({ departure }) => departure === 120);
    assert.ok(held?.trip && held.trip.index === held.trip.route.length - 2);
    held.trip.nextMoveStep = 200;
  }
  seek(city, 194);
  const passengers = city.simulation.families.filter(({ state }) => state === 'resident').flatMap(({ members }) => members)
    .filter(({ role }) => role === 'retired').slice(0, 8);
  for (const member of passengers) {
    const [origin, target] = COMMUTE_STOPS;
    member.position = origin;
    assert.ok(startTransitPassenger(city, { memberId: member.id, kind: 'park', targetId: park.id,
      position: origin, destination: target, plan }));
    member.trip = { kind: 'park', targetId: park.id, target, origin, mode: 'transit', route: [], index: 0, history: [],
      waiting: true, onRoad: false, startedStep: city.step, nextMoveStep: city.step + 1 };
  }
  seek(city, 198);
  const initialQueue = city.transit.passengers.find((passenger) => passenger.memberId === memberId).queueStep;
  if (held) held.trip.nextMoveStep = 200 + delay;
  if (delay > 10) {
    seek(city, 209);
    const returning = line.vehicles.find(({ departure }) => departure === 160);
    assert.ok(returning?.trip);
    returning.trip.nextMoveStep = 241 - (returning.trip.route.length - 1 - returning.trip.index);
    seek(city, 199 + delay);
    held.trip.onRoad = false;
  }
  seek(city, 200 + delay);
  const worker = city.transit.passengers.find((passenger) => passenger.memberId === memberId);
  assert.equal(line.statistics.boarded, 8);
  assert.equal(line.statistics.denied, 1);
  const ties = delay === 16;
  assert.equal(worker.phase, ties ? 'waiting' : 'fallback');
  if (ties) {
    assert.equal(worker.queueStep, initialQueue);
    assert.equal(worker.plan.arriveStep, 266);
  }
  const arrival = ties ? 266 : 250 + delay;
  seek(city, arrival);
  assert.equal(line.statistics.denied, 1);
  assert.equal(memberAt(city, memberId).shift.arrivedStep, arrival);
  return { fullDeparture: 200 + delay, chose: ties ? 'queue' : 'walk', arrived: arrival };
}

function checkSchedules() {
  for (const origin of [23, 0]) {
    const { city } = layout();
    build(city, 'road', 53, 25, { end: { x: 53, y: 38 } });
    const stops = [{ x: origin, y: 25 }, { x: 53, y: 38 }];
    assert.ok(applyTransit(city, { action: 'purchase', stops }).ok);
    seek(city, 190);
    const departures = city.transit.lines[0].recentDepartures;
    const third = departures.find(({ planned }) => planned === 120);
    assert.equal(third.actual, origin === 23 ? 128 : null);
    if (origin === 0) assert.equal(departures.find(({ planned }) => planned === 160).actual, 174);
  }
}

function checkEvacuation(waiting) {
  const city = seek(importCitySnapshot(waiting), 210);
  const line = city.transit.lines[0];
  build(city, 'demolish', 30, 25);
  build(city, 'demolish', 40, 25);
  synchronizeCity(city);
  assert.equal(line.status, 'suspended');
  assert.equal(line.vehicles.some(({ status, passengers }) => status === 'blocked' && passengers.length === 1), true);
  assert.ok(applyTransit(city, { action: 'stop', lineId: line.id }).ok);
  assert.equal(line.status, 'stopped');
  assert.equal(city.transit.passengers[0].waitingForRoad, true);
  assert.ok(applyTransit(city, { action: 'remove', lineId: line.id }).ok);
  const resumed = importCitySnapshot(exportCitySnapshot(city));
  build(resumed, 'road', 30, 25);
  build(resumed, 'road', 40, 25);
  synchronizeCity(resumed);
  seek(resumed, 280);
  assert.equal(resumed.transit.passengers.length, 0);

  const temporary = seek(importCitySnapshot(waiting), 210);
  build(temporary, 'demolish', 30, 25);
  build(temporary, 'demolish', 40, 25);
  synchronizeCity(temporary);
  seek(temporary, 211);
  build(temporary, 'road', 30, 25);
  build(temporary, 'road', 40, 25);
  synchronizeCity(temporary);
  seek(temporary, 270);
  assert.equal(temporary.transit.lines[0].statistics.boarded, 2);
  assert.equal(temporary.transit.lines[0].statistics.delivered, 1);
}

function checkStopOrder(waiting) {
  const city = importCitySnapshot(waiting);
  const line = city.transit.lines[0];
  const money = city.money;
  assert.equal(applyTransit(city, { action: 'purchase', lineId: line.id, stops: COMMUTE_STOPS }).ok, false);
  assert.equal(city.money, money);

  const reverse = importCitySnapshot(waiting);
  assert.equal(applyTransit(reverse, { action: 'edit', lineId: line.id, stops: COMMUTE_STOPS.slice().reverse() }).cost, 0);
  const passenger = reverse.transit.passengers[0];
  assert.ok(!passenger.plan || passenger.plan.direction === -1);

  const change = applyTransit(city, { action: 'edit', lineId: line.id, stops: [COMMUTE_STOPS[0], { x: 37, y: 25 }] });
  assert.equal(change.cost, 100);
  assert.notEqual(city.transit.passengers[0].plan?.toStopId, line.stopIds[1]);
  assert.equal(city.money, money - 100);
  assert.ok(applyTransit(city, { action: 'stop', lineId: line.id }).ok);
  seek(city, 2160);
  assert.equal(city.ledger.filter(({ label }) => label === '公交线路维护').length, 0);
}

function staffedLayout() {
  const { city, memberId } = layout();
  recordTransaction(city, { category: 'income', label: '公交验收样本建设资金', amount: 6000 });
  build(city, 'industrial', 39, 26, { direction: 'north' });
  build(city, 'commercial', 32, 26, { direction: 'north' });
  build(city, 'commercial', 35, 26, { direction: 'north' });
  const workplaces = city.zones.filter(({ type }) => type !== 'residential').map((zone) => {
    const building = createBuilding(city, zone);
    building.paid = getZoneSubsidy(city, building.type);
    recordTransaction(city, { category: 'construction', label: '公交样本开发补助', amount: -building.paid });
    return building;
  });
  openFixtureBuildings(city, workplaces);
  const [[primary, secondary], shops] = [workplaces.filter(({ type }) => type === 'industrial'), workplaces.filter(({ type }) => type === 'commercial')];
  for (const factory of [primary, secondary]) seedFixtureStock(city, factory.id, 8);
  for (const [index, shop] of shops.entries()) seedFixtureStoreStock(city, shop.id, [primary, secondary][index].id, 4);
  const member = memberAt(city, memberId);
  member.jobId = primary.id;
  const workers = city.simulation.families.filter(({ state, id }) => state === 'resident' && id !== 5)
    .map(({ members }) => members[0]);
  const staffing = [[primary, 3], [secondary, 4], ...shops.map((shop) => [shop, 2])];
  for (const [workplace, jobs] of staffing) {
    for (const worker of workers.splice(0, jobs)) {
      worker.age = 35;
      worker.role = 'worker';
      worker.jobId = workplace.id;
    }
  }
  assert.ok(applyTransit(city, { action: 'purchase', stops: COMMUTE_STOPS }).ok);
  synchronizeCity(city);
  assignJobs(city);
  return { city, memberId, primary };
}

function fiveDays() {
  const { city, memberId, primary } = staffedLayout();
  let active = city;
  const report = [];
  for (let day = 1; day <= 5; day += 1) {
    const start = (day - 1) * 2880;
    if (day === 3) {
      seek(active, start + 169);
      const held = active.transit.lines[0].vehicles.find(({ departure }) => departure === start + 120);
      assert.ok(held?.trip && held.trip.index === held.trip.route.length - 2);
      held.trip.nextMoveStep = start + 200;
      seek(active, start + 198);
      assert.equal(active.transit.passengers.find((entry) => entry.memberId === memberId)?.phase, 'waiting');
      held.trip.nextMoveStep = start + 208;
    } else {
      seek(active, start + 198);
      assert.equal(active.transit.passengers.find((entry) => entry.memberId === memberId)?.phase, 'waiting');
      if (day === 5) active = importCitySnapshot(exportCitySnapshot(active));
    }
    const queueStep = active.transit.passengers.find((entry) => entry.memberId === memberId).queueStep;

    seek(active, start + 236);
    const member = memberAt(active, memberId);
    const shift = member.shift;
    const bus = active.transit.lines[0].recentDepartures.find(({ planned }) => planned === start + 200);
    assert.equal(member.jobId, primary.id);
    assert.equal(member.workHistory.mode, 'transit');
    assert.equal(shift.arrivedStep, start + (day === 3 ? 234 : 226));
    assert.equal(bus.actual, start + (day === 3 ? 208 : 200));
    report.push({ day, memberId, departureFromHome: shift.arrivedStep - member.workHistory.duration,
      boarding: bus.actual, arrivalAtWork: shift.arrivedStep, waiting: bus.actual - queueStep });
  }

  const evening = 4 * 2880 + 1220;
  memberAt(active, memberId).shift.end = evening;
  seek(active, evening);
  const passenger = active.transit.passengers.find((entry) => entry.memberId === memberId);
  assert.equal(passenger.plan.direction, -1);
  let reverseBoarding = null;
  while (active.step < evening + 50 && memberAt(active, memberId).trip) {
    advanceStep(active);
    const inTransit = active.transit.passengers.find((entry) => entry.memberId === memberId);
    if (inTransit?.phase === 'aboard') reverseBoarding ??= active.step;
  }
  assert.deepEqual(memberAt(active, memberId).position, COMMUTE_STOPS[0]);
  assert.equal(active.step, evening + 32);
  assert.equal(reverseBoarding, evening + 6);
  return { report, reverseBoarding, reverseArrival: active.step, fullBusAlternatives: [0, 8, 16].map(checkCrowding) };
}

function compareCommute(stopAt) {
  const { city, memberId } = layout();
  const plain = importCitySnapshot(exportCitySnapshot(city));
  const stops = COMMUTE_STOPS;
  const line = applyTransit(city, { action: 'purchase', stops });
  assert.equal(line.ok, true, line.reason);
  assert.equal(line.cost, 1000);
  const plan = planTransit(city, stops[0], stops[1], { arriveBy: 236 });
  assert.equal(plan.departureStep, 196);
  assert.equal(plan.boardAt, 200);
  assert.equal(plan.arriveStep, 226);
  seek(city, 198);
  assert.equal(city.transit.passengers[0]?.phase, 'waiting');
  const waiting = exportCitySnapshot(city);
  checkEvacuation(waiting);
  checkStopOrder(waiting);
  const restored = importCitySnapshot(waiting);
  seek(city, 226);
  seek(restored, 226);
  seek(plain, 236);
  assert.deepEqual(exportCitySnapshot(restored), exportCitySnapshot(city));
  assert.equal(memberAt(city, memberId).shift.arrivedStep, 226);
  assert.equal(memberAt(city, memberId).workHistory.mode, 'transit');
  assert.equal(memberAt(plain, memberId).workHistory.mode, 'walk');
  assert.equal((memberAt(plain, memberId).workHistory.duration + 4 - memberAt(city, memberId).workHistory.duration) / 2, 11);
  assert.equal(city.transit.lines[0].statistics.delivered, 1);
  checkCrowding();
  checkSchedules();
  if (stopAt < city.step) return seek(importCitySnapshot(waiting), stopAt);
  return seek(city, stopAt);
}

try {
  const { values } = parseArgs({ options: { step: { type: 'string', default: '226' }, 'five-days': { type: 'boolean' }, help: { type: 'boolean' } } });
  if (values.help) {
    process.stdout.write('Usage: node scripts/transit.mjs [--step <integer at or after 198> | --five-days] > transit.json\n');
  } else if (values['five-days']) {
    process.stdout.write(`${JSON.stringify(fiveDays(), null, 2)}\n`);
  } else {
    const step = Number(values.step);
    if (!/^\d+$/.test(values.step) || !Number.isSafeInteger(step) || step < 198) throw new Error('Step must be an integer at or after 198.');
    process.stdout.write(`${JSON.stringify(exportCitySnapshot(compareCommute(step)), null, 2)}\n`);
  }
} catch (error) {
  process.stderr.write(`Transit fixture failed: ${error.message}\n`);
  process.exitCode = 1;
}
