import assert from 'node:assert/strict';
import { parseArgs } from 'node:util';
import { advanceStep, initializeSimulation, synchronizeCity } from '../src/simulation.js';
import { exportCitySnapshot, importCitySnapshot } from '../src/storage.js';
import { applyBuild, createCity } from '../src/world.js';

const DAY = 2880;
const START = 720;
const SEED = 101;

function build(city, tool, x, y, options = {}) {
  const result = applyBuild(city, { tool, start: { x, y }, ...options });
  assert.ok(result.ok, result.reason);
  synchronizeCity(city);
  return result;
}

function seek(city, step) {
  while (city.step < step) advanceStep(city);
}

function byMember(city, id) {
  const family = city.simulation.families.find((entry) => entry.members.some((person) => person.id === id));
  return { family, member: family?.members.find((person) => person.id === id) };
}

function restore(city) {
  return importCitySnapshot(JSON.parse(JSON.stringify(exportCitySnapshot(city))));
}

function date(step) {
  const shifted = step + START;
  const day = Math.floor(shifted / DAY) + 1;
  const minute = Math.floor((shifted % DAY) / 2);
  return { step, day, clock: [Math.floor(minute / 60), minute % 60, step % 2 * 30] };
}

function assignedWorkers(city, buildingId) {
  return city.simulation.families.flatMap((family) => family.members).filter((person) => person.jobId === buildingId).length;
}

function newCity() {
  const city = initializeSimulation(createCity({ seed: SEED }));
  const foundingChild = city.simulation.families[0].members.find((person) => person.age === 17).id;
  const foundingWorker = city.simulation.families[1].members.find((person) => person.age === 64).id;
  const elders = city.simulation.families.slice(2, 4).map((family) => family.members[0].id);
  for (const tool of ['road', 'pipe']) build(city, tool, 24, 25, { end: { x: 46, y: 25 } });
  build(city, 'pump', 42, 23);
  build(city, 'residential', 26, 23);
  build(city, 'residential', 28, 23);
  build(city, 'commercial', 34, 26, { direction: 'north' });
  build(city, 'industrial', 38, 26, { direction: 'north' });
  build(city, 'school', 44, 26, { direction: 'north' });
  const funeral = build(city, 'funeral', 30, 26, { direction: 'north' }).building;
  seek(city, DAY - START);
  assert.equal(city.population, 5);

  // 普通申请填满首厂，使毕业的年轻人可以等待退休腾出的实际岗位。
  build(city, 'residential', 30, 23);
  build(city, 'residential', 34, 23);
  return { city, foundingChild, foundingWorker, elders, funeral };
}

function verifyGenerations(input) {
  let { city } = input;
  const { foundingChild, foundingWorker } = input;
  const pupil = byMember(city, foundingChild);
  const worker = byMember(city, foundingWorker);
  const graduation = pupil.member.birthdayDay * DAY - START;
  const retirement = worker.member.birthdayDay * DAY - START;
  seek(city, graduation - 1);
  city = restore(city);
  const schoolId = byMember(city, foundingChild).member.schoolId;
  assert.ok(schoolId);
  assert.equal(byMember(city, foundingChild).member.schoolDay, date(graduation - 1).day);
  advanceStep(city);
  const graduated = byMember(city, foundingChild).member;
  const graduationClosings = city.simulation.days.filter(({ endStep }) => endStep > pupil.family.arrivedStep).length;
  assert.equal(graduationClosings, 5);
  assert.equal(graduated.age, 18);
  assert.equal(graduated.role, 'worker');
  assert.equal(graduated.schoolId, null);
  const graduationResult = { ...date(city.step), memberId: foundingChild, movedIn: date(pupil.family.arrivedStep),
    closingsSinceArrival: graduationClosings, releasedSchoolId: schoolId };

  seek(city, retirement - 1);
  city = restore(city);
  const jobId = byMember(city, foundingWorker).member.jobId;
  const factory = city.buildings.find(({ id }) => id === jobId);
  const before = assignedWorkers(city, jobId);
  assert.equal(factory?.type, 'industrial');
  assert.equal(before, 4);
  assert.equal(byMember(city, foundingChild).member.jobId, null);
  advanceStep(city);
  const retired = byMember(city, foundingWorker).member;
  const retirementClosings = city.simulation.days.filter(({ endStep }) => endStep > worker.family.arrivedStep).length;
  assert.equal(retirementClosings, 7);
  assert.equal(retired.age, 65);
  assert.equal(retired.role, 'retired');
  assert.equal(retired.jobId, null);
  assert.equal(assignedWorkers(city, jobId), 3);
  const retirementResult = { ...date(city.step), memberId: foundingWorker, movedIn: date(worker.family.arrivedStep),
    closingsSinceArrival: retirementClosings, releasedJobAt: jobId, assignedBefore: before, assignedAfter: assignedWorkers(city, jobId) };

  const deadline = retirement + DAY;
  let successor = null;
  let shipment = null;
  while (city.step < deadline && !shipment) {
    advanceStep(city);
    const heir = byMember(city, foundingChild).member;
    if (heir.jobId === jobId && heir.shift?.arrivedStep === city.step) {
      assert.equal(heir.shift.status, 'atWork');
      assert.deepEqual(heir.position, factory.roadCell);
      successor ??= { ...date(city.step), memberId: foundingChild, jobId, assignedWorkers: assignedWorkers(city, jobId),
        position: heir.position };
    }
    if (!successor) continue;
    for (const store of city.buildings.filter((building) => building.type === 'commercial')) {
      const batch = store.batches.find((entry) => entry.factoryId === jobId && entry.deliveryStep === city.step);
      if (batch) shipment ??= { ...date(batch.deliveryStep), factoryId: jobId, storeId: store.id, quantity: batch.quantity };
    }
  }
  assert.ok(successor, 'The graduate did not reach the released workplace after retirement.');
  assert.equal(successor.assignedWorkers, 4);
  assert.ok(shipment, 'The workplace recorded no new delivery after the successor arrived.');
  return { city, report: { seed: SEED, graduation: graduationResult, retirement: retirementResult, successor, shipment } };
}

function verifyNaturalEnd(city, elderIds, station) {
  const forecasts = elderIds.map((id) => {
    const { family, member } = byMember(city, id);
    assert.equal(family.state, 'resident');
    return { id, day: member.birthdayDay + (member.lifespan - member.age - 1) * 7, lifespan: member.lifespan };
  }).sort((first, second) => first.day - second.day);
  const first = forecasts[0];
  const expected = first.day * DAY - START;
  seek(city, expected - 1);
  city = restore(city);
  const { family, member } = byMember(city, first.id);
  assert.equal(family.state, 'resident');
  assert.equal(member.age, first.lifespan - 1);
  const home = city.buildings.find(({ id }) => id === family.buildingId);
  const { suite } = family;
  advanceStep(city);
  const pickup = city.services.pickups.find(({ memberId }) => memberId === first.id);
  assert.equal(pickup.createdStep, city.step);
  assert.equal(pickup.status, 'outbound');
  assert.equal(pickup.stationId, station.id);
  assert.equal(home.suites[suite], family.id);
  let released = null;
  while (pickup.status !== 'done' && city.step <= expected + DAY) {
    advanceStep(city);
    if (home.suites[suite] === null) released ??= city.step;
  }
  assert.equal(pickup.status, 'done');
  assert.equal(released, pickup.arrivedStep);
  assert.equal(family.state, 'departed');
  return { memberId: first.id, age: first.lifespan, actualDeath: date(pickup.createdStep), serviceStationId: pickup.stationId,
    stationCost: station.paid, originalHouseId: home.id, suite, arrivalAtHouse: date(pickup.arrivedStep),
    releasedSuite: date(released), returned: date(city.step) };
}

try {
  const { values } = parseArgs({ options: { natural: { type: 'boolean', default: false }, help: { type: 'boolean' } } });
  if (values.help) {
    process.stdout.write('Usage: node scripts/generations.mjs [--natural]\n');
  } else {
    const input = newCity();
    const { city, report } = verifyGenerations(input);
    if (values.natural) report.naturalEnd = verifyNaturalEnd(city, input.elders, input.funeral);
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  }
} catch (error) {
  process.stderr.write(`Generations fixture failed: ${error.message}\n`);
  process.exitCode = 1;
}
