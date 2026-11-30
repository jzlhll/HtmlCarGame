import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import {
  advanceStep, assignJobs, beginTrip, initializeSimulation, openFixtureBuildings,
  seedFixtureFreight, seedFixtureHousehold, seedFixtureStock, seedFixtureStoreStock, synchronizeCity,
} from '../src/simulation.js';
import { deceasedInHouse } from '../src/services.js';
import { exportCitySnapshot, importCitySnapshot } from '../src/storage.js';
import { applyTransit, getTransitOverview, getTransitVehicles } from '../src/transit.js';
import { getUtilityOverview } from '../src/utilities.js';
import {
  applyBuild, cellKey, createBuilding, createCity, getRoadRoute, getWaterConnection, getWaterNetworks,
  getZoneSubsidy, isBuildingConnected, recordTransaction,
} from '../src/world.js';

const SEED = 20261130;
const OPEN_BALANCE = 12000;
const DAY = 2880;
const FIRST_MIDNIGHT = 2160;
const PEAK_STEP = 234;
const COLUMNS = [4, 11, 18, 25, 34, 41, 48, 55];
const STREETS = [15, 25, 35, 45, 55];
const MAIN_CUT = { x: 33, y: 15 };
const BYPASS = { x: 33, y: 55 };
const TRAVEL_OPERATIONS = [
  { step: PEAK_STEP, action: 'demolish', ...MAIN_CUT, layer: 'surface' },
  { step: PEAK_STEP + 30, action: 'zoom', view: 'near' },
  { step: PEAK_STEP + 45, action: 'zoom', view: 'overview' },
  { step: PEAK_STEP + 60, action: 'road', ...MAIN_CUT, layer: 'surface' },
];
const FIXTURE_VERSION = 1;

function build(city, command) {
  const result = applyBuild(city, command);
  assert.ok(result.ok, `${command.tool} ${cellKey(command.start.x, command.start.y)}: ${result.reason}`);
  return result;
}

function addLine(city, tool, first, last) {
  return build(city, { tool, start: { x: first[0], y: first[1] }, end: { x: last[0], y: last[1] } });
}

function addFacility(city, tool, x, y, direction, entranceOffset = 0) {
  return build(city, { tool, start: { x, y }, direction, entranceOffset }).building;
}

function addCommercialLot(city, tool, x, y, direction, entranceOffset = 0) {
  const plan = build(city, { tool, start: { x, y }, direction, entranceOffset });
  const zone = city.zones.at(-1);
  assert.equal(plan.lots.length, 1);
  const building = createBuilding(city, zone);
  building.paid = getZoneSubsidy(city, tool);
  recordTransaction(city, { category: 'construction', label: '基准城区开发补助', amount: -building.paid });
  return building;
}

function buildNetwork(city, full) {
  const streets = [
    [[0, 9], [55, 9]], [[2, 9], [2, 60]], [[62, 15], [62, 60]],
    [[2, 15], [62, 15]], [[2, 55], [62, 55]],
  ];
  const localYs = [25, 35, 45, 60, ...(full ? [20, 30, 40, 50] : [])];
  for (const y of localYs) {
    streets.push([[2, y], [31, y]], [[34, y], [62, y]]);
  }
  for (const [first, last] of streets) {
    addLine(city, 'road', first, last);
    addLine(city, 'pipe', first, last);
  }
  for (let x = 4; x <= 54; x += 2) addFacility(city, 'pump', x, 7, 'south');
  return streets;
}

function addNeighborhoods(city, scarcity) {
  const neighborhoods = [];
  let index = 0;
  for (const y of STREETS) {
    for (const x of COLUMNS) {
      const homes = [0, 2, 4].map(dx => addCommercialLot(city, 'residential', x + dx, y - 2, 'south'));
      homes.push(addCommercialLot(city, 'residential', x, y + 1, 'north', 1));
      const store = addCommercialLot(city, 'commercial', x + 2, y + 1, 'north', 1);
      const factory = !scarcity || index % 5 !== 4
        ? addCommercialLot(city, 'industrial', x + 4, y + 1, 'north', 1) : null;
      neighborhoods.push({ x, y, homes, store, factory, families: [] });
      index++;
    }
  }
  return neighborhoods;
}

function makeCity(profile) {
  const full = profile === 'full';
  const scarcity = profile === 'scarcity';
  const city = initializeSimulation(createCity({ mapId: 'benchmark', seed: SEED }));
  recordTransaction(city, { category: 'construction', label: '基准城区建设资金', amount: 1_000_000 - OPEN_BALANCE });
  city.guideHidden = true;
  if (!full) city.benchmark = { subset: true };
  const streets = buildNetwork(city, full);
  const neighborhoods = addNeighborhoods(city, scarcity);
  const otherFactories = !scarcity ? COLUMNS.map(x => addCommercialLot(city, 'industrial', x, 61, 'north', 1)) : [];
  openFixtureBuildings(city, city.buildings.filter(building => building.status === 'construction'));

  for (const neighborhood of neighborhoods) {
    for (const home of neighborhood.homes) {
      for (const suite of [0, 1]) {
        const family = seedFixtureHousehold(city, { buildingId: home.id, suite, members: [
          [32 + (home.id % 12), 'worker', 6], [60 + (home.id % 6), 'retired', 7],
        ] });
        neighborhood.families.push(family);
      }
    }
  }

  const additionalWorkers = [];
  for (const neighborhood of neighborhoods) {
    const capacity = neighborhood.factory ? 4 : 0;
    for (const family of neighborhood.families.slice(0, capacity)) family.members[0].jobId = neighborhood.factory.id;
    for (const family of neighborhood.families.slice(capacity, capacity + 2)) family.members[0].jobId = neighborhood.store.id;
    additionalWorkers.push(...neighborhood.families.slice(capacity + 2).map(family => ({ family, x: neighborhood.x, y: neighborhood.y })));
  }
  for (const factory of otherFactories) {
    additionalWorkers.sort((a, b) => Math.abs(a.x - factory.x) + 60 - a.y - (Math.abs(b.x - factory.x) + 60 - b.y));
    for (const { family } of additionalWorkers.splice(0, 4)) family.members[0].jobId = factory.id;
  }

  if (full) {
    for (let index = 0; index < 24; index++) addFacility(city, 'treatment', 4 + index * 2, 10, 'north');
    for (const y of [20, 30, 40, 50]) {
      for (const x of [4, 34]) {
        addFacility(city, 'school', x, y + 1, 'north', 1);
        addFacility(city, 'park', x + 4, y + 1, 'north');
      }
    }
    for (const [x, y] of [[12, 20], [42, 30], [12, 40], [42, 50]]) addFacility(city, 'funeral', x, y + 1, 'north', 1);
    for (const x of [5, 15, 46, 56]) {
      const result = applyTransit(city, { action: 'purchase', stops: [{ x, y: 15 }, { x, y: 55 }] });
      assert.ok(result.ok, result.reason);
    }
  }

  const factories = city.buildings.filter(building => building.type === 'industrial');
  for (const factory of factories) seedFixtureStock(city, factory.id, 8);
  for (const [index, neighborhood] of neighborhoods.entries()) {
    const source = neighborhood.factory ?? factories[index % factories.length];
    seedFixtureStoreStock(city, neighborhood.store.id, source.id, 4);
  }
  synchronizeCity(city);
  assignJobs(city);
  recordTransaction(city, { category: 'construction', label: '基准城区期初余额调整', amount: OPEN_BALANCE - city.money });
  const setup = city.ledger.slice();
  return { city, streets, neighborhoods, setup };
}

function verifyTopology(city, profile) {
  const full = profile === 'full';
  const expected = { residential: 160, industrial: profile === 'scarcity' ? 32 : 48, commercial: 40, pump: 26,
    school: full ? 8 : 0, park: full ? 8 : 0, funeral: full ? 4 : 0, treatment: full ? 24 : 0 };
  for (const [kind, count] of Object.entries(expected)) {
    assert.equal(city.buildings.filter(building => building.type === kind).length, count, kind);
  }
  assert.equal(city.simulation.families.filter(family => family.state === 'resident').length, 320);
  assert.equal(city.population, 640);
  assert.equal(city.money, OPEN_BALANCE);
  assert.equal(city.roads[cellKey(MAIN_CUT.x, MAIN_CUT.y)].paid, 60);
  const existing = getRoadRoute(city, { x: 30, y: 15 }, { x: 36, y: 15 });
  assert.ok(existing.some(({ x, y }) => x === MAIN_CUT.x && y === MAIN_CUT.y));
  const without = { ...city, roads: { ...city.roads } };
  delete without.roads[cellKey(MAIN_CUT.x, MAIN_CUT.y)];
  const alternative = getRoadRoute(without, { x: 30, y: 15 }, { x: 36, y: 15 });
  assert.ok(alternative.some(({ x, y }) => x === BYPASS.x && y === BYPASS.y));
  const water = getWaterNetworks(city);
  assert.equal(water.networks.length, 1);
  assert.equal(water.networks[0].capacity, 1248);
  const facilities = [];
  for (const building of city.buildings) {
    assert.ok(isBuildingConnected(city, building), `无可达入口 ${building.id}`);
    const connection = getWaterConnection(city, building.entrance);
    assert.ok(connection?.capacity === 1248, `未接主供水 ${building.id}`);
    if (['pump', 'treatment'].includes(building.type)) {
      facilities.push({ id: building.id, type: building.type, intake: building.intake, entrance: building.entrance,
        roadCell: building.roadCell, network: connection.networkId, fullCapacity: 48 });
    }
  }
  const utilities = getUtilityOverview(city);
  if (full) {
    assert.equal(utilities.capacity, 1176);
    assert.equal(utilities.inflow, 1152);
    assert.equal(utilities.backlog, 0);
    assert.equal(getTransitOverview(city).lines.length, 4);
  }
  return { expected, facilities, waterCapacity: 1248, sewageCapacity: full ? utilities.capacity : null,
    waterDemand: full ? utilities.inflow : 640 + expected.industrial * 8 + 40 * 2,
    backupLength: alternative.length - 1 };
}

function captureShopping(city, neighborhoods) {
  const result = [];
  for (const { store, families, homes } of neighborhoods) {
    for (const family of families) {
      const house = homes.find(home => home.id === family.buildingId);
      const member = family.members.find(person => person.role === 'retired');
      assert.ok(member);
      const route = getRoadRoute(city, house.roadCell, store.roadCell);
      assert.ok(route);
      result.push({ familyId: family.id, shopperId: member.id, storeId: store.id, origin: house.roadCell,
        departureStep: 1320, arrivalStep: 1320 + (route.length - 1) * 2, roadSteps: route.length - 1 });
    }
  }
  return result;
}

function seek(city, step) {
  while (city.step < step) advanceStep(city);
  return city;
}

function checkedClone(city) {
  return importCitySnapshot(exportCitySnapshot(city));
}

function registerLiveTraffic(origin, profile) {
  const city = checkedClone(origin);
  const full = profile === 'full';
  const buildings = new Map(city.buildings.map(building => [building.id, building]));
  const residents = city.simulation.families.filter(family => family.state === 'resident');
  if (full) {
    seek(city, PEAK_STEP - 1);
    for (const [index, position] of [[4, 15], [34, 25], [4, 35], [34, 45]].entries()) {
      const target = residents.find(family => {
        const house = buildings.get(family.buildingId);
        return house.x === position[0] && house.y === position[1] - 2;
      });
      assert.ok(target);
      deceasedInHouse(city, target, { id: `${target.id}-3`, age: 86 + index, schoolId: null }, 1);
    }
  }
  seek(city, PEAK_STEP);

  const jobholders = residents.filter(family => family.members[0].jobId && family.members[0].shift
    && buildings.get(family.members[0].jobId).type !== 'school');
  assert.ok(jobholders.length >= 205);
  const staffed = jobholders.map(family => ({ family, worker: family.members[0], job: buildings.get(family.members[0].jobId) }));
  const layout = Object.values(city.roads).filter(road => !road.external && road.y >= 15);
  const occupied = new Set();
  const depart = [];
  const drivers = [];
  const pedestrians = [];
  const eastJobs = staffed.filter(entry => entry.job.x > MAIN_CUT.x && entry.job.y < 23);
  assert.ok(eastJobs.length >= 2);

  function stageRoute(entry, origin, mode) {
    const { family, worker, job } = entry;
    if (worker.trip?.mode === 'transit') return false;
    const route = getRoadRoute(city, origin, job.roadCell);
    if (!route || route.length < 5) return false;
    const [first, second] = route;
    if (occupied.has(cellKey(second.x, second.y))) return false;
    occupied.add(cellKey(second.x, second.y));
    beginTrip(city, worker, 'work', job.id, job.roadCell, mode, first);
    Object.assign(worker.shift, { status: 'traveling', arrivedStep: null, credited: 0 });
    worker.position = second;
    Object.assign(worker.trip, { index: 1, history: [first], onRoad: mode === 'car' });
    if (mode === 'car') {
      family.car = { position: second, memberId: worker.id };
      drivers.push({ familyId: family.id, memberId: worker.id, jobId: job.id, position: second, route });
    } else {
      if (family.car) family.car.memberId = null;
      pedestrians.push({ familyId: family.id, memberId: worker.id, jobId: job.id, position: second, route });
    }
    return true;
  }

  const slots = new Set();
  assert.ok(stageRoute(eastJobs[0], { x: 26, y: 15 }, 'car'));
  assert.ok(stageRoute(eastJobs[1], { x: 27, y: 15 }, 'walk'));
  slots.add(eastJobs[0].worker.id).add(eastJobs[1].worker.id);

  for (const entry of staffed) {
    if (drivers.length >= 124) break;
    if (slots.has(entry.worker.id)) continue;
    const house = buildings.get(entry.family.buildingId);
    const local = [house.roadCell];
    for (let i = 0; i < layout.length; i++) local.push(layout[(i * 17 + entry.family.id * 13) % layout.length]);
    if (local.some(point => stageRoute(entry, point, 'car'))) slots.add(entry.worker.id);
  }
  assert.equal(drivers.length, 124);

  for (const { family, worker, job } of staffed) {
    if (depart.length >= 80) break;
    if (slots.has(worker.id) || worker.trip?.mode === 'transit') continue;
    const house = buildings.get(family.buildingId);
    worker.position = house.roadCell;
    worker.trip = null;
    Object.assign(worker.shift, { status: 'planned', arrivedStep: null, credited: 0, departure: city.step + (depart.length % 2) + 1 });
    if (family.car) family.car = { position: house.roadCell, memberId: null };
    depart.push({ familyId: family.id, memberId: worker.id, jobId: job.id, dueStep: worker.shift.departure,
      position: house.roadCell });
  }
  assert.equal(depart.length, 80);
  const stagedDrivers = new Set(drivers.map(driver => driver.memberId));
  for (const family of residents) {
    for (const member of family.members) {
      const trip = member.trip;
      if (trip?.mode !== 'car' || stagedDrivers.has(member.id)) continue;
      const position = member.position;
      beginTrip(city, member, trip.kind, trip.targetId, trip.target, 'walk', position);
      if (family.car) family.car = { position, memberId: null };
    }
  }

  const existingFreight = city.simulation.trucks.filter(truck => truck.trip);
  const busyStores = new Set(city.simulation.orders.filter(order => order.reserved > 0).map(order => order.storeId));
  const availableStores = city.buildings.filter(store => store.type === 'commercial' && !busyStores.has(store.id) && store.stock <= 6);
  for (const truck of city.simulation.trucks) {
    if (existingFreight.length >= Math.min(24, city.simulation.trucks.length)) break;
    if (truck.trip || truck.shipment || buildings.get(truck.factoryId)?.stock < 2) continue;
    const index = availableStores.findIndex(store => store.roadCell.x !== truck.position.x || store.roadCell.y !== truck.position.y);
    if (index === -1) break;
    const [store] = availableStores.splice(index, 1);
    existingFreight.push(seedFixtureFreight(city, truck.factoryId, store.id, 2));
  }
  assert.equal(existingFreight.length, 24);
  const buses = getTransitVehicles(city).filter(vehicle => vehicle.trip);
  const hearses = city.services.hearses.filter(vehicle => vehicle.trip);
  assert.equal(buses.length, full ? 8 : 0);
  assert.equal(hearses.length, full ? 4 : 0);
  assert.equal(city.population, 640);
  recordTransaction(city, { category: 'construction', label: '早高峰快照期初余额调整', amount: OPEN_BALANCE - city.money });

  const measured = {
    cars: drivers.map(car => ({ ...car, route: car.route.map(point => cellKey(point.x, point.y)) })),
    pedestrians: pedestrians.map(walker => ({ ...walker, route: walker.route.map(point => cellKey(point.x, point.y)) })),
    departuresDueNextMinute: depart,
    freight: existingFreight.map(truck => ({ id: truck.id, position: truck.position, shipment: truck.shipment, trip: truck.trip })),
    hearses: hearses.map(vehicle => ({ id: vehicle.id, position: vehicle.position, pickupId: vehicle.pickupId, trip: vehicle.trip })),
    buses: buses.map(vehicle => ({ id: vehicle.id, position: vehicle.position, trip: vehicle.trip })),
    targetVehicle: drivers[0].memberId, targetPedestrian: pedestrians[0].memberId,
  };
  return { city, measured };
}

function recoveredTraffic(city) {
  const familyCars = city.simulation.families.filter(family => family.trip?.mode === 'car').length;
  const residents = city.simulation.families.filter(family => family.state === 'resident');
  const members = residents.flatMap(family => family.members);
  const counts = {
    cars: familyCars + members.filter(member => member.trip?.mode === 'car').length,
    walkers: members.filter(member => member.trip?.mode === 'walk').length,
    freight: city.simulation.trucks.filter(vehicle => vehicle.trip).length,
    parkedTrucks: city.simulation.trucks.filter(vehicle => !vehicle.trip).length,
    buses: getTransitVehicles(city).filter(vehicle => vehicle.trip).length,
    hearses: city.services.hearses.filter(vehicle => vehicle.trip).length,
    waitingPassengers: getTransitOverview(city).passengers.filter(passenger => passenger.phase === 'waiting').length,
    seatedPassengers: getTransitOverview(city).passengers.filter(passenger => passenger.phase === 'aboard').length,
    requestsDueNextMinute: members.filter(member => member.shift?.status === 'planned'
      && member.shift.departure > city.step && member.shift.departure <= city.step + 2).length,
  };
  counts.vehicles = counts.cars + counts.freight + counts.buses + counts.hearses;
  return counts;
}

function moversAt(city) {
  const actors = [];
  for (const family of city.simulation.families) {
    if (family.trip) actors.push({ id: `family-${family.id}`, mover: family });
    for (const member of family.members) {
      if (member.trip) actors.push({ id: `member-${member.id}`, mover: member });
    }
  }
  for (const truck of city.simulation.trucks) if (truck.trip) actors.push({ id: `freight-${truck.id}`, mover: truck });
  for (const hearse of city.services.hearses) if (hearse.trip) actors.push({ id: `hearse-${hearse.id}`, mover: hearse });
  for (const bus of getTransitVehicles(city)) if (bus.trip) actors.push({ id: `bus-${bus.id}`, mover: bus });
  return actors;
}

function operationReport(origin) {
  const city = importCitySnapshot(exportCitySnapshot(origin));
  const fixed = site => ({ x: site.x, y: site.y });
  const steps = TRAVEL_OPERATIONS;
  const changes = [];
  for (const operation of steps) {
    while (city.step < operation.step) advanceStep(city);
    if (!['road', 'demolish'].includes(operation.action)) continue;
    const point = fixed(operation);
    const oldBalance = city.money;
    const pipeBefore = city.pipes[cellKey(point.x, point.y)];
    const affected = operation.action === 'demolish' ? moversAt(city).filter(({ mover }) => mover.trip.route
      .slice(mover.trip.index).some(cell => cell.x === point.x && cell.y === point.y))
      .map(actor => ({ ...actor, mode: actor.mover.trip.mode })) : [];
    const began = performance.now();
    build(city, { tool: operation.action, start: point });
    synchronizeCity(city);
    const nodeDurationMs = performance.now() - began;
    const rerouted = affected.map(({ id, mover, mode }) => ({ id, mode,
      status: mover.trip?.waiting ? 'waiting' : mover.trip ? 'routed' : 'cancelled' }));
    assert.deepEqual(city.pipes[cellKey(point.x, point.y)], pipeBefore);
    changes.push({ action: operation.action, step: city.step, amount: city.money - oldBalance, nodeDurationMs, rerouted });
  }
  assert.deepEqual(changes.map(change => change.amount), [30, -60]);
  return changes;
}

function replay(origin, count) {
  const city = importCitySnapshot(exportCitySnapshot(origin));
  const daily = [];
  for (let i = 0; i < count; i++) {
    let produced = city.simulation.totals.produced;
    const sales = city.simulation.totals.sold;
    const date = i + 1;
    let buyers = [];
    let stores = [];
    const cutoff = FIRST_MIDNIGHT + DAY * i;
    while (city.step < cutoff) {
      advanceStep(city);
      if (city.step === cutoff - 1) {
        buyers = city.simulation.families.filter(row => row.boughtDay === date).map(row => row.id);
        stores = city.buildings.filter(building => building.type === 'commercial').map(store => ({
          storeId: store.id, sales: store.serviceUsed, serviceLimit: store.serviceLimit, stock: store.stock,
        }));
      }
    }
    produced = city.simulation.totals.produced - produced;
    const actual = city.simulation.totals.sold - sales;
    assert.equal(stores.reduce((total, store) => total + store.sales, 0), actual);
    assert.ok(stores.every(store => store.sales <= store.serviceLimit));
    assert.equal(new Set(buyers).size, actual);
    const misses = city.simulation.families.filter(row => row.state === 'resident' && !buyers.includes(row.id));
    daily.push({ day: date, produced, sold: actual, distinctBuyingHouseholds: buyers.length, buyingHouseholds: buyers, stores,
      missed: misses.map(row => ({ id: row.id, failedDays: row.failedDays })), population: city.population });
  }
  return daily;
}

function scheduleInputs(origin) {
  const retained = seek(checkedClone(origin), DAY - 1);
  const withVacancies = checkedClone(retained);
  const byId = new Map(withVacancies.buildings.map(building => [building.id, building]));
  const cleared = [];
  for (const type of ['industrial', 'commercial']) {
    for (const family of withVacancies.simulation.families) {
      const member = family.members.find(person => byId.get(person.jobId)?.type === type && !person.trip);
      if (!member) continue;
      cleared.push({ memberId: member.id, previousJob: member.jobId, type });
      member.jobId = null;
      member.shift = null;
      if (cleared.filter(item => item.type === type).length === 8) break;
    }
  }
  assert.equal(cleared.length, 16);
  const countWorkers = city => city.simulation.families.flatMap(family => family.members).filter(member => member.jobId !== null).length;
  const scenarios = [];
  for (const [name, city] of [['existing-jobs', retained], ['available-jobs', withVacancies]]) {
    const snapshot = exportCitySnapshot(city);
    const recovered = importCitySnapshot(snapshot);
    const before = countWorkers(recovered);
    const began = performance.now();
    advanceStep(recovered);
    const scheduleStepNodeMs = performance.now() - began;
    const after = countWorkers(recovered);
    scenarios.push({ name, snapshot, report: { before, after, start: city.step, end: recovered.step, scheduleStepNodeMs } });
  }
  return { cleared, scenarios };
}

const { values } = parseArgs({ options: {
  profile: { type: 'string', default: 'subset' }, 'out-dir': { type: 'string' },
  days: { type: 'string', default: '3' }, help: { type: 'boolean' },
} });
if (values.help) {
  process.stdout.write('Usage: node scripts/benchmark.mjs --profile subset|full|scarcity --out-dir /tmp/coastal-benchmark [--days 3]\n');
} else {
  const profile = values.profile;
  const days = Number(values.days);
  assert.ok(['subset', 'full', 'scarcity'].includes(profile));
  assert.ok(values['out-dir'] && Number.isSafeInteger(days) && days >= 0);
  const output = resolve(values['out-dir']);
  await mkdir(output, { recursive: true });
  const { city, streets, neighborhoods, setup } = makeCity(profile);
  const topology = verifyTopology(city, profile);
  const snapshot = exportCitySnapshot(city);
  assert.deepEqual(exportCitySnapshot(importCitySnapshot(snapshot)), snapshot);
  const inputs = { fixtureVersion: FIXTURE_VERSION, profile, seed: SEED, mapId: city.mapId, streets, operations: TRAVEL_OPERATIONS,
    households: captureShopping(city, neighborhoods), setup };
  await writeFile(join(output, `${profile}-inputs.json`), JSON.stringify(inputs, null, 2));
  await writeFile(join(output, `${profile}-opening.json`), JSON.stringify(snapshot));
  const report = { fixtureVersion: FIXTURE_VERSION, profile, topology, normalReplay: [], peak: null, constructionReplay: null };
  if (profile !== 'scarcity') {
    const traffic = registerLiveTraffic(city, profile);
    const peak = exportCitySnapshot(traffic.city);
    const recovered = importCitySnapshot(peak);
    assert.deepEqual(exportCitySnapshot(recovered), peak);
    report.peak = recoveredTraffic(recovered);
    assert.equal(report.peak.cars, 124);
    assert.equal(report.peak.freight, 24);
    assert.equal(report.peak.parkedTrucks, 24);
    assert.equal(report.peak.buses, profile === 'full' ? 8 : 0);
    assert.equal(report.peak.hearses, profile === 'full' ? 4 : 0);
    assert.equal(report.peak.requestsDueNextMinute, 80);
    await writeFile(join(output, `${profile}-peak.json`), JSON.stringify(peak));
    await writeFile(join(output, `${profile}-traffic.json`), JSON.stringify(traffic.measured, null, 2));
    report.constructionReplay = operationReport(recovered);
  }
  report.normalReplay = replay(city, days);
  report.totalProduced = report.normalReplay.reduce((total, day) => total + day.produced, 0);
  report.totalSold = report.normalReplay.reduce((total, day) => total + day.sold, 0);
  report.passedNormalDemand = days >= 3 && profile !== 'scarcity'
    && report.totalProduced >= report.totalSold && report.normalReplay.every(day =>
      day.population === 640 && day.sold === 320 && day.distinctBuyingHouseholds === 320);
  if (profile !== 'scarcity') {
    const schedule = scheduleInputs(city);
    report.schedule = { cleared: schedule.cleared, observations: schedule.scenarios.map(({ name, report }) => ({ name, ...report })) };
    for (const { name, snapshot } of schedule.scenarios) {
      await writeFile(join(output, `${profile}-0559-${name}.json`), JSON.stringify(snapshot));
    }
  }
  await writeFile(join(output, `${profile}-report.json`), JSON.stringify(report, null, 2));
  process.stdout.write(`Benchmark fixture ${profile} prepared. Normal demand met: ${report.passedNormalDemand}.\n`);
}
