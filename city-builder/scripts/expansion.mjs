import assert from 'node:assert/strict';
import { parseArgs } from 'node:util';
import { advanceStep, citySummary, configureFixtureCandidates, initializeSimulation, simulationDetails, synchronizeCity } from '../src/simulation.js';
import { exportCitySnapshot, importCitySnapshot } from '../src/storage.js';
import { applyTransit } from '../src/transit.js';
import { getUtilityOverview } from '../src/utilities.js';
import { applyBuild, createCity, getRoadRoute, getZoneSubsidy } from '../src/world.js';

const DAY = 2880;
const YEAR_END = 160 * DAY;

function recovered(city) {
  return importCitySnapshot(JSON.parse(JSON.stringify(exportCitySnapshot(city))));
}

function advanceUntil(city, predicate, deadline, reason) {
  while (!predicate() && city.step < deadline) advanceStep(city);
  if (predicate()) return;
  const summary = citySummary(city);
  throw new Error(`${reason} at step ${city.step}, population ${city.population}, households ${summary.households}, balance ${city.money}: ${summary.hint}`);
}

function build(city, tool, x, y, options = {}) {
  const result = applyBuild(city, { tool, start: { x, y }, ...options });
  assert.equal(result.ok, true, result.reason);
  synchronizeCity(city);
  return result;
}

function lines(city, start, end) {
  for (const tool of ['road', 'pipe']) build(city, tool, start.x, start.y, { end });
}

function home(city, x, y, direction = 'south', entranceOffset = 0) {
  build(city, 'residential', x, y, { direction, entranceOffset });
}

function funding(city, amount) {
  const start = { step: city.step, balance: city.money };
  advanceUntil(city, () => city.money >= amount, city.step + DAY * 45, `Waiting for ${amount} in construction funds`);
  return { required: amount, from: start, to: { step: city.step, balance: city.money } };
}

function dateOf(step) {
  if (step === null) return null;
  const time = step + 720;
  return { day: Math.floor(time / DAY) + 1, time: [Math.floor(time % DAY / 120), Math.floor(time % 120 / 2)], step };
}

function stamp(city, label) {
  const time = city.step + 720;
  const latest = city.simulation.days.at(-1);
  const utility = getUtilityOverview(city);
  return {
    label, day: Math.floor(time / DAY) + 1, time: [Math.floor(time % DAY / 120), Math.floor(time % 120 / 2)],
    step: city.step, population: city.population, households: citySummary(city).households, balance: city.money,
    dayLedger: latest ?? null, treatmentUnlockedAt: utility.unlockedAt, sewageStartsAt: utility.startsAt,
    transitUnlockedAt: city.transit?.unlockedAt ?? null
  };
}

function opening(seed, fixed, smallFirst = false) {
  const city = initializeSimulation(createCity({ seed }));
  if (fixed) {
    const worker = [27, 'worker', 7];
    const elder = [65, 'retired', 7];
    const child = [1, 'child', 7];
    configureFixtureCandidates(city, [[[31, 'worker', 7], [6, 'child', 7]], [[33, 'worker', 7]], [elder], [elder]],
      Array.from({ length: 11 }, (_, index) => ({
        members: index === 0 ? [worker, elder, child] : [worker, elder, child, [0, 'child', 7]],
        hasCar: index === 4 ? false : undefined
      })));
  }
  if (smallFirst) city.simulation.pendingGroup = [1, 1, 2, 2, 2, 2, 3, 3, 4, 4];
  lines(city, { x: 24, y: 25 }, { x: 43, y: 25 });
  build(city, 'pump', 42, 23);
  home(city, 26, 23);
  home(city, 28, 23);
  build(city, 'commercial', 34, 26, { direction: 'north' });
  build(city, 'industrial', 38, 26, { direction: 'north' });
  advanceUntil(city, () => city.simulation.days.length === 3, DAY * 3, 'Completing the opening three days');
  assert.equal(city.population, 5);
  assert.equal(city.money, 6408);
  assert.equal(getZoneSubsidy(city, 'residential'), 100);
  return recovered(city);
}

function transit(city, firstResident, stops = [{ x: 25, y: 25 }, { x: 49, y: 25 }], observe = () => {}) {
  const purchase = { ...dateOf(city.step), balanceBefore: city.money, stops };
  const result = applyTransit(city, { action: 'purchase', stops });
  assert.ok(result.ok, result.reason);
  const line = city.transit.lines[0];
  purchase.balanceAfter = city.money;
  let firstWaiting = null;
  let firstBoarded = null;
  let chosenResident = null;
  let chosenWorkArrival = null;
  let firstWorker = null;
  let firstWorkArrival = null;
  const deadline = city.step + 8 * DAY;
  while (city.step < deadline && (!firstWorkArrival || firstResident && !chosenWorkArrival)) {
    advanceStep(city);
    observe();
    for (const passenger of city.transit.passengers) {
      if (passenger.phase === 'waiting') firstWaiting ??= { memberId: passenger.memberId, ...dateOf(city.step), kind: passenger.kind };
      if (passenger.phase === 'aboard') {
        firstBoarded ??= { memberId: passenger.memberId, ...dateOf(city.step), kind: passenger.kind };
        if (passenger.kind === 'work') firstWorker ??= { memberId: passenger.memberId, ...dateOf(city.step) };
        if (passenger.memberId === firstResident && passenger.kind === 'work') {
          chosenResident ??= { memberId: passenger.memberId, ...dateOf(city.step), kind: passenger.kind };
        }
      }
    }
    if (chosenResident) {
      const member = city.simulation.families.flatMap(family => family.members).find(person => person.id === firstResident);
      if (member?.shift?.arrivedStep >= chosenResident.step) chosenWorkArrival = member.shift.arrivedStep;
    }
    if (firstWorker) {
      const member = city.simulation.families.flatMap(family => family.members).find(person => person.id === firstWorker.memberId);
      if (member?.shift?.arrivedStep >= firstWorker.step) firstWorkArrival ??= { memberId: member.id, ...dateOf(member.shift.arrivedStep) };
    }
  }
  return { lineId: line.id, purchase, firstWaiting, firstBoarded, firstWorker, firstWorkArrival,
    chosenResident, chosenWorkArrival: dateOf(chosenWorkArrival) };
}

function commuteLine(city) {
  const travelers = [];
  for (const family of city.simulation.families) {
    if (family.state !== 'resident' || family.car) continue;
    const home = city.buildings.find(building => building.id === family.buildingId);
    for (const member of family.members) {
      const workplace = city.buildings.find(building => building.id === member.jobId);
      if (!workplace) continue;
      const route = getRoadRoute(city, home.roadCell, workplace.roadCell);
      if (route?.length > 10) travelers.push({ memberId: member.id, distance: route.length, stops: [home.roadCell, workplace.roadCell] });
    }
  }
  return travelers.sort((a, b) => b.distance - a.distance || a.memberId.localeCompare(b.memberId, 'en', { numeric: true }))[0] ?? null;
}

function delayedTreatment(city) {
  const delayed = recovered(city);
  const clock = getUtilityOverview(delayed);
  advanceUntil(delayed, () => delayed.services.complaints.some(issue => issue.kind === 'sewage'),
    clock.startsAt + DAY, 'Sewage warning without the first treatment station');
  const first = { ...dateOf(delayed.step), backlog: getUtilityOverview(delayed).backlog };
  const restored = recovered(delayed);
  build(restored, 'treatment', 41, 26, { direction: 'north' });
  assert.ok(restored.services.complaints.some(issue => issue.kind === 'sewage'));
  advanceUntil(restored, () => getUtilityOverview(restored).backlog <= 1e-9, restored.step + DAY, 'Clearing the backlog');
  assert.equal(restored.services.complaints.some(issue => issue.kind === 'sewage'), false);
  const resolved = restored.services.resolved.find(issue => issue.kind === 'sewage');
  assert.equal(resolved.firstStep, first.step);
  assert.equal(resolved.resolvedStep, restored.step);
  return { first, resolved: dateOf(restored.step) };
}

function fixedExpansion(seed) {
  let city = opening(seed, true);
  const stages = [stamp(city, 'opening')];
  const population = (target, label) => {
    advanceUntil(city, () => city.population >= target, Math.min(city.step + 35 * DAY, YEAR_END), label);
    assert.equal(city.population, target);
    city = recovered(city);
    stages.push(stamp(city, label));
  };
  home(city, 30, 23);
  population(12, 'six households');
  lines(city, { x: 43, y: 25 }, { x: 53, y: 25 });
  home(city, 34, 23);
  population(20, 'eight households');
  funding(city, 2820);
  build(city, 'pump', 45, 23);
  home(city, 24, 26, 'north', 1);
  build(city, 'industrial', 48, 26, { direction: 'north', entranceOffset: 1 });
  population(24, 'first treatment unlock');
  advanceUntil(city, () => city.buildings.some(building => building.type === 'industrial' && building.x === 48 && building.status === 'open'),
    city.step + DAY, 'Opening the second factory for the assigned commuter');
  build(city, 'commercial', 30, 26, { direction: 'north' });
  advanceUntil(city, () => city.buildings.some(building => building.type === 'commercial' && building.x === 30 && building.status === 'open'),
    city.step + DAY, 'Opening the second store');
  const warning = delayedTreatment(city);
  build(city, 'treatment', 41, 26, { direction: 'north' });
  const treatmentConstruction = stamp(city, 'second factory, second store, second pump and first treatment paid');
  const firstTreatmentStep = getUtilityOverview(city).startsAt;

  funding(city, 1100);
  lines(city, { x: 53, y: 25 }, { x: 53, y: 35 });
  home(city, 38, 23);
  population(32, 'eleven households');
  funding(city, 2700);
  home(city, 40, 23);
  build(city, 'treatment', 51, 27, { direction: 'east' });
  build(city, 'school', 44, 26, { direction: 'north' });
  build(city, 'park', 47, 23);
  population(40, 'thirteen households');
  funding(city, 1300);
  home(city, 50, 23);
  population(48, 'transit unlock');
  const ninth = city.simulation.families.find(family => family.id === 9);
  const ride = transit(city, ninth.members[0].id);
  assert.ok(ride.firstBoarded, 'No actual passenger boarded after transit opened.');
  assert.ok(ride.chosenWorkArrival, 'The ninth household worker did not arrive at work by bus.');
  const snapshot = exportCitySnapshot(city);
  return { city: snapshot, report: { seed, stages, treatmentConstruction, treatmentActivation: dateOf(firstTreatmentStep), warning, ride } };
}

function ordinaryExpansion(seed, smallFirst = false) {
  let city = opening(seed, false, smallFirst);
  const stages = [stamp(city, 'opening')];
  const finance = [funding(city, 4740)];
  lines(city, { x: 43, y: 25 }, { x: 53, y: 25 });
  lines(city, { x: 53, y: 25 }, { x: 53, y: 35 });
  lines(city, { x: 32, y: 25 }, { x: 32, y: 28 });
  build(city, 'pump', 45, 23);
  build(city, 'school', 44, 26, { direction: 'north' });
  build(city, 'park', 47, 23);
  for (const x of [30, 32, 34, 36, 38, 40, 50, 52]) home(city, x, 23);
  home(city, 24, 26, 'north', 1);
  home(city, 33, 28, 'west');
  home(city, 30, 28, 'east');
  build(city, 'commercial', 30, 26, { direction: 'north' });
  build(city, 'commercial', 36, 26, { direction: 'north' });
  build(city, 'industrial', 48, 26, { direction: 'north', entranceOffset: 1 });
  build(city, 'industrial', 50, 30, { direction: 'east' });
  const mornings = [];
  const registered = new Map();
  function recordCandidates() {
    for (const family of city.simulation.families) {
      if (family.registeredStep !== undefined && !registered.has(family.id)) {
        registered.set(family.id, structuredClone(family.registeredMembers));
      }
    }
  }
  recordCandidates();
  function observe() {
    if (city.step % DAY || mornings.at(-1)?.step === city.step) return;
    recordCandidates();
    const summary = citySummary(city);
    const vacancy = city.buildings.filter(building => building.type === 'residential')
      .reduce((count, house) => count + house.suites.filter((id, index) => id === null && house.vacancyReasons[index] === null).length, 0);
    const waitingReasons = [...new Set(city.zones.filter(zone => zone.type === 'residential' && zone.buildingId === null)
      .flatMap(zone => simulationDetails(city, zone.x, zone.y)))];
    mornings.push({ ...dateOf(city.step), population: city.population, households: summary.households,
      waiting: summary.candidates, reserved: summary.reservedFamilies, vacantHomes: vacancy, balance: city.money, waitingReasons });
  }
  let treatmentConstruction = null;
  for (const target of [12, 20, 24, 32, 40, 48]) {
    advanceUntil(city, () => {
      observe();
      return city.population >= target;
    }, YEAR_END, `Reaching ${target} with ordinary candidates`);
    city = recovered(city);
    stages.push(stamp(city, `population ${target}`));
    if (target === 24) {
      finance.push(funding(city, 1100));
      build(city, 'treatment', 41, 26, { direction: 'north' });
      treatmentConstruction = stamp(city, 'treatment construction');
    }
  }
  finance.push(funding(city, 1200));
  recordCandidates();
  const line = commuteLine(city);
  const ride = transit(city, line?.memberId, line?.stops, observe);
  assert.ok(ride.firstWorkArrival, 'No ordinary commuter arrived at work by transit.');
  const ordinaryCount = () => city.simulation.families.filter(family => family.registeredStep !== undefined).length;
  advanceUntil(city, () => {
    observe();
    return ordinaryCount() >= 20;
  }, Math.min(YEAR_END, city.step + 20 * DAY), 'First twenty ordinary registrations');
  const candidates = city.simulation.families.filter(family => family.registeredStep !== undefined).slice(0, 20).map(family => ({
    id: family.id, size: family.registeredMembers.length, registeredStep: family.registeredStep,
    ages: family.registeredMembers.map(member => member.age), status: family.state
  }));
  for (let start = 0; start < 20; start += 10) {
    const sizes = candidates.slice(start, start + 10).map(candidate => candidate.size);
    assert.deepEqual(sizes.slice().sort((a, b) => a - b), [1, 1, 2, 2, 2, 2, 3, 3, 4, 4]);
    if (smallFirst && !start) assert.deepEqual(sizes, [1, 1, 2, 2, 2, 2, 3, 3, 4, 4]);
  }
  for (const candidate of candidates) {
    const family = city.simulation.families.find(item => item.id === candidate.id);
    assert.deepEqual(family.registeredMembers, registered.get(family.id));
  }
  const utility = getUtilityOverview(city);
  return { city: exportCitySnapshot(city), report: { seed, smallFirst, stages, mornings, finance, treatmentConstruction,
    treatmentActivation: dateOf(utility.startsAt), ride, candidates } };
}

function oldTown(seed) {
  let city = opening(seed, true);
  advanceUntil(city, () => city.step === DAY * 3 + 360, DAY * 4, '09:00 pipe break');
  build(city, 'demolish', 32, 25, { underground: true });
  const interrupted = city.step;
  advanceUntil(city, () => city.services.complaints.some(issue => issue.kind === 'water'), interrupted + 120, 'Water complaint');
  assert.deepEqual(city.services.complaints.find(issue => issue.kind === 'water').households, [1, 2, 3, 4]);
  const messageStep = city.step;
  const nextWindow = DAY * 6;
  advanceUntil(city, () => city.step === nextWindow - 1, nextWindow, 'Pre-migration checkpoint');
  const earlyRepair = recovered(city);
  build(earlyRepair, 'pipe', 32, 25);
  advanceUntil(earlyRepair, () => earlyRepair.step >= nextWindow + DAY - 720, nextWindow + DAY, 'Tax after early repair');
  assert.equal(earlyRepair.simulation.days.at(-1).householdTax, 60);

  city = recovered(city);
  advanceUntil(city, () => city.simulation.families.some(family => family.relocation), nextWindow + 10, 'Migration request');
  const blocked = recovered(city);
  build(blocked, 'demolish', 24, 25);
  const waiting = blocked.simulation.families.find(family => family.relocation);
  assert.equal(waiting.trip.waiting, true);
  const resumed = recovered(blocked);
  assert.equal(resumed.simulation.families.find(family => family.id === waiting.id)?.buildingId, waiting.buildingId);
  build(resumed, 'road', 24, 25);
  advanceUntil(resumed, () => resumed.services.migrationLog.some(event => event.type === 'left'), nextWindow + 20, 'Migration resumes after rebuilding the road');
  const inMotion = recovered(city);
  assert.deepEqual(exportCitySnapshot(inMotion), exportCitySnapshot(city));
  advanceUntil(city, () => city.services.migrationLog.some(event => event.type === 'left'), nextWindow + 20, 'First household departure');
  const departure = city.services.migrationLog.find(event => event.type === 'left');
  assert.equal(citySummary(city).households, 3);
  build(city, 'pipe', 32, 25);
  assert.ok(city.services.resolved.some(issue => issue.kind === 'water'));
  const oldFactory = city.buildings.find(building => building.type === 'industrial');
  build(city, 'demolish', oldFactory.x, oldFactory.y);
  build(city, 'industrial', oldFactory.x, oldFactory.y, { direction: 'north' });
  const before = city.simulation.totals.sold;
  advanceUntil(city, () => city.simulation.totals.sold > before, city.step + 2 * DAY, 'Operating a rebuilt factory');
  const replacement = city.buildings.find(building => building.type === 'industrial');
  assert.notEqual(replacement.id, oldFactory.id);
  assert.ok(city.simulation.families.some(family => family.members.some(member => member.jobId === replacement.id)));
  return { city: exportCitySnapshot(city), report: { seed, interrupted, messageStep, departure, replacementId: replacement.id,
    earlyRepairTax: earlyRepair.simulation.days.at(-1).householdTax, blockedFamily: waiting.id,
    resumedDepartureStep: resumed.services.migrationLog.find(event => event.type === 'left').step,
    recoveredTrade: stamp(city, 'recovered trade') } };
}

try {
  const { values } = parseArgs({ options: {
    scenario: { type: 'string', default: 'fixed' }, seed: { type: 'string', default: '101' }, snapshot: { type: 'boolean' }
  } });
  const seed = Number(values.seed);
  if (!Number.isSafeInteger(seed)) throw new Error('Seed must be an integer.');
  const scenarios = { fixed: fixedExpansion, ordinary: ordinaryExpansion,
    'small-first': currentSeed => ordinaryExpansion(currentSeed, true), 'old-town': oldTown };
  const scenario = Object.hasOwn(scenarios, values.scenario) ? scenarios[values.scenario] : null;
  if (!scenario) throw new Error('Scenario must be fixed, ordinary, small-first, or old-town.');
  const result = scenario(seed);
  process.stdout.write(`${JSON.stringify(values.snapshot ? result.city : result.report, null, 2)}\n`);
} catch (error) {
  process.stderr.write(`Expansion fixture failed: ${error.message}\n`);
  process.exitCode = 1;
}
