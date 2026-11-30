import assert from 'node:assert/strict';
import { advanceStep, initializeSimulation, synchronizeCity } from '../src/simulation.js';
import { exportCitySnapshot, importCitySnapshot } from '../src/storage.js';
import { getFreightRoute, getVehicleTravel, recordRoadPass } from '../src/traffic.js';
import { applyBuild, createCity, getRoadRoute } from '../src/world.js';

const point = (x, y) => ({ x, y });

function road(city, start, end) {
  const result = applyBuild(city, { tool: 'road', start, end });
  assert.ok(result.ok, result.reason);
}

function truck(id, path, nextMoveStep, index = 0, onRoad = false) {
  const origin = path[0];
  return { id, origin, position: path[index], retiring: false, shipment: null,
    trip: { kind: 'return', target: path.at(-1), targetId: id, origin, mode: 'truck', route: path, index, history: [],
      waiting: false, waitingSince: null, startedStep: 0, nextMoveStep, onRoad } };
}

function junctionCase(blocked) {
  const city = initializeSimulation(createCity());
  road(city, point(31, 25), point(37, 25));
  road(city, point(34, 23), point(34, 27));
  const fork = point(34, 25);
  const west = truck(101, [point(32, 25), point(33, 25), fork, point(35, 25)], 2, 1, true);
  const north = truck(102, [point(34, 23), point(34, 24), fork, point(34, 26)], blocked ? 2 : 1, 1, true);
  city.simulation.trucks = [west, north];
  city.step = 1;
  city.simulation.completedStep = city.step;
  city.simulation.junctions['34,25'] = -1;
  if (blocked) city.simulation.trucks.push(truck(103, [point(33, 25), fork, point(35, 25)], 500, 1, true));
  advanceStep(city);
  assert.deepEqual(north.position, fork);
  assert.deepEqual(west.position, point(33, 25));
}

try {
  const city = initializeSimulation(createCity());
  const start = point(31, 25);
  const end = point(38, 25);
  road(city, point(24, 25), point(43, 25));
  road(city, point(32, 25), point(32, 28));
  road(city, point(32, 28), point(37, 28));
  road(city, point(37, 28), point(37, 25));
  synchronizeCity(city);
  const clear = getFreightRoute(city, start, end);
  assert.equal(clear.steps, 7);
  for (let truck = 0; truck < 4; truck += 1) recordRoadPass(city, point(34, 25), { next: point(35, 25), waiting: 16, truck: true });

  const congested = getFreightRoute(city, start, end);
  assert.equal(congested.route.length - 1, 13);
  assert.equal(congested.steps, 13);
  assert.equal(getVehicleTravel(city, start, end).steps, 13);
  assert.equal(getVehicleTravel(city, end, start).steps, 7);
  assert.equal(getRoadRoute(city, start, end).length - 1, 7);
  const recovered = importCitySnapshot(exportCitySnapshot(city));
  assert.deepEqual(getFreightRoute(recovered, start, end), congested);
  while (recovered.step < 120) advanceStep(recovered);
  assert.equal(getFreightRoute(recovered, start, end).steps, 7);
  junctionCase(false);
  junctionCase(true);
  process.stdout.write(`${JSON.stringify({ clear: clear.steps, congested: congested.steps, reverse: 7, walkSteps: 14,
    restored: true, congestionExpired: true, arrivalOrder: true, blockedEntryBypassed: true })}\n`);
} catch (error) {
  process.stderr.write(`Traffic fixture failed: ${error.message}\n`);
  process.exitCode = 1;
}
