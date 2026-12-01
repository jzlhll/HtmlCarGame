const OPEN_PARK = 720;
const CLOSE_PARK = 2280;
const ADMISSIONS = 840;
const SCHOOL_START = 960;
const SCHOOL_END = 1800;
const SHOPPING = 2040;

export function initializeServices(city) {
  city.services ??= {
    pickups: [],
    hearses: [],
    nextPickupId: 1,
    admissionsDay: null,
    ratings: [],
    complaints: [],
    resolved: [],
    migrationLog: [],
    lastStreetAdmission: {}
  };
}

export function initializeMemberServices(member, lifespan) {
  member.lifespan = lifespan;
  member.schoolId = null;
  member.temporarySchoolId = null;
  member.temporarySchoolDay = null;
  member.schoolRequestedStep = null;
  member.schoolDay = null;
  member.parkDay = null;
  member.independenceDay = null;
}

export function admitStudents(city, { day, time }, bridge) {
  if (time !== ADMISSIONS || city.services.admissionsDay === day) return;
  city.services.admissionsDay = day;
  const schools = city.buildings.filter(building => building.type === 'school' && building.status === 'open');
  const occupancy = new Map();
  const candidates = [];
  for (const family of city.simulation.families) {
    if (family.state !== 'resident') continue;
    const home = bridge.building(family.buildingId);
    for (const member of family.members) {
      if (member.age < 6 || member.age > 17) continue;
      member.schoolRequestedStep ??= city.step;
      if (member.schoolId !== null) occupancy.set(member.schoolId, (occupancy.get(member.schoolId) ?? 0) + 1);
      else candidates.push({ member, home });
    }
  }
  candidates.sort((a, b) => a.member.schoolRequestedStep - b.member.schoolRequestedStep ||
    a.member.id.localeCompare(b.member.id, 'en', { numeric: true }));
  for (const { member, home } of candidates) {
    const choices = schools.flatMap(school => {
      if ((occupancy.get(school.id) ?? 0) >= bridge.schoolSeats(school)) return [];
      const route = bridge.route(home.roadCell, school.roadCell);
      return route ? [{ school, distance: route.length }] : [];
    }).sort((a, b) => a.distance - b.distance || a.school.id - b.school.id);
    const school = choices[0]?.school;
    if (!school) continue;
    member.schoolId = school.id;
    occupancy.set(school.id, (occupancy.get(school.id) ?? 0) + 1);
  }
}

export function admitTemporaryStudents(city, { day, time }, bridge) {
  if (time < SCHOOL_START || time >= SCHOOL_END) return;
  if (!city.buildings.some(building => building.type === 'school' && building.temporaryOfferDay !== day)) return;
  const households = city.simulation.families.filter(family => family.state === 'resident');
  const staff = households.flatMap(family => family.members).filter(member => member.shift?.day === day &&
    member.shift.status === 'atWork' && bridge.building(member.jobId)?.type === 'school');
  for (const assistant of staff) {
    const school = bridge.building(assistant.jobId);
    if (school.temporaryOfferDay === day || !bridge.hasWater(school)) continue;
    school.temporaryOfferDay = day;
    const eligible = [];
    for (const family of households) {
      for (const member of family.members) {
        if (member.age < 6 || member.age > 17 || member.schoolId !== null || member.temporarySchoolDay === day ||
          member.schoolRequestedStep === null || member.trip) continue;
        const route = bridge.route(member.position, school.roadCell);
        if (route && time + (route.length - 1) * 2 < SCHOOL_END) eligible.push(member);
      }
    }
    eligible.sort((a, b) => a.schoolRequestedStep - b.schoolRequestedStep || a.id.localeCompare(b.id, 'en', { numeric: true }));
    for (const member of eligible.slice(0, 2)) {
      member.temporarySchoolId = school.id;
      member.temporarySchoolDay = day;
    }
  }
}

function selectPark(city, member, home, bridge, time) {
  const choices = [];
  for (const park of city.buildings) {
    if (park.type !== 'park' || park.status !== 'open') continue;
    const there = bridge.route(member.position, park.roadCell);
    const back = bridge.route(park.roadCell, home.roadCell);
    if (!there || !back || time + (there.length - 1) * 2 > CLOSE_PARK) continue;
    if (time < SHOPPING && time + (there.length + back.length - 2) * 2 > SHOPPING) continue;
    choices.push({ building: park, distance: there.length });
  }
  return choices.sort((a, b) => a.distance - b.distance || a.building.id - b.building.id)[0]?.building;
}

export function scheduleServices(city, clock, bridge) {
  const { day, time } = clock;
  const parks = city.buildings.some(building => building.type === 'park' && building.status === 'open');
  if (!parks && !city.buildings.some(building => building.type === 'school')) return;
  for (const family of city.simulation.families) {
    if (family.state !== 'resident' || family.relocation) continue;
    const home = bridge.building(family.buildingId);
    for (const member of family.members) {
      if (member.age < 6 || member.trip || !member.position) continue;
      const school = bridge.building(member.schoolId ?? (member.temporarySchoolDay === day ? member.temporarySchoolId : null));
      if (school && member.schoolDay !== day && time < SCHOOL_END && bridge.hasWater(school)) {
        const route = bridge.route(member.position, school.roadCell);
        const walk = route ? (route.length - 1) * 2 : 0;
        if (route && time + walk >= SCHOOL_START && time + walk < SCHOOL_END) {
          bridge.begin(member, 'school', school, 'walk', member.position);
        }
      }
      if (member.trip || time < SCHOOL_END || time < OPEN_PARK) continue;
      const onShift = member.shift?.day === day && member.shift.status !== 'complete' && city.step < member.shift.end;
      if (onShift) continue;
      if (time >= SHOPPING && family.boughtDay !== day && member.age >= 18) continue;
      if (parks && member.parkDay !== day && time < CLOSE_PARK) {
        const park = selectPark(city, member, home, bridge, time);
        if (park) {
          bridge.begin(member, 'park', park, 'walk', member.position);
          continue;
        }
      }
      if (member.schoolDay === day && school && bridge.samePoint(member.position, school.roadCell)) {
        bridge.sendHome(family, member);
      }
    }
  }
}

export function arriveAtService(city, family, member, trip, { day, time }, bridge) {
  if (trip.kind === 'school') {
    const school = bridge.building(trip.targetId);
    if (school?.type === 'school' && bridge.hasWater(school) && time >= SCHOOL_START && time < SCHOOL_END && (member.schoolId === trip.targetId ||
      member.temporarySchoolId === trip.targetId && member.temporarySchoolDay === day)) member.schoolDay = day;
    else bridge.sendHome(family, member);
  } else if (trip.kind === 'park') {
    if (time < CLOSE_PARK) member.parkDay = day;
    bridge.sendHome(family, member);
  }
}

export function deceasedInHouse(city, family, member, day) {
  family.deceased ??= [];
  family.deceased.push({ id: member.id, age: member.age + 1, day, schoolId: member.schoolId });
  const services = city.services;
  services.pickups.push({
    id: services.nextPickupId++, homeId: family.buildingId, suite: family.suite, familyId: family.id,
    memberId: member.id, createdStep: city.step, status: 'waiting', stationId: null,
    arrivedStep: null, changedVehicles: 0
  });
}

export function hasPendingPickup(city, familyId) {
  return city.services.pickups.some(pickup => pickup.familyId === familyId &&
    (pickup.status === 'waiting' || pickup.status === 'outbound'));
}

export function synchronizeServices(city, bridge) {
  const services = city.services;
  const oldVehicles = new Map(services.hearses.map(vehicle => [vehicle.stationId, vehicle]));
  services.hearses = city.buildings.filter(building => building.type === 'funeral' && building.status === 'open')
    .map(station => oldVehicles.get(station.id) ?? {
      id: station.id, stationId: station.id, position: station.roadCell, trip: null, pickupId: null
    });
  for (const family of city.simulation.families) {
    for (const member of family.members) {
      if (member.schoolId !== null && member.schoolId !== undefined && !bridge.building(member.schoolId)) {
        member.schoolId = null;
        if (member.trip?.kind === 'school') {
          member.trip = null;
          bridge.sendHome(family, member);
        }
      }
      if (member.temporarySchoolId !== null && !bridge.building(member.temporarySchoolId)) {
        member.temporarySchoolId = null;
        member.temporarySchoolDay = null;
        if (member.trip?.kind === 'school' && !bridge.building(member.trip.targetId)) {
          member.trip = null;
          bridge.sendHome(family, member);
        }
      }
      if (member.trip?.kind === 'park' && !bridge.building(member.trip.targetId)) {
        member.trip = null;
        bridge.sendHome(family, member);
      }
    }
  }
}

export function dispatchPickups(city, bridge) {
  const { pickups, hearses } = city.services;
  for (const pickup of pickups) {
    if (pickup.status !== 'waiting' && pickup.status !== 'outbound') continue;
    const assigned = hearses.find(vehicle => vehicle.pickupId === pickup.id);
    if (assigned && !assigned.trip?.waiting) continue;
    const home = bridge.building(pickup.homeId);
    if (!home) continue;
    const candidates = [];
    for (const vehicle of hearses) {
      if (vehicle.trip || vehicle.pickupId !== null || vehicle === assigned) continue;
      const station = bridge.building(vehicle.stationId);
      if (!station || !bridge.hasWater(station)) continue;
      const distance = bridge.vehicleSteps(vehicle.position, home.roadCell);
      if (Number.isFinite(distance)) candidates.push({ vehicle, distance });
    }
    candidates.sort((a, b) => a.distance - b.distance || a.vehicle.stationId - b.vehicle.stationId);
    const vehicle = candidates[0]?.vehicle;
    if (!vehicle) continue;
    if (assigned) {
      const previousStation = bridge.building(assigned.stationId);
      assigned.pickupId = null;
      pickup.changedVehicles += 1;
      if (previousStation) bridge.begin(assigned, 'funeralReturn', previousStation, 'truck', assigned.position);
    }
    pickup.status = 'outbound';
    pickup.stationId = vehicle.stationId;
    vehicle.pickupId = pickup.id;
    bridge.begin(vehicle, 'pickup', home, 'truck', vehicle.position);
  }
}

export function arriveHearse(city, vehicle, trip, bridge) {
  const pickup = city.services.pickups.find(job => job.id === vehicle.pickupId);
  if (trip.kind === 'funeralReturn') {
    if (pickup?.status === 'returning' && pickup.stationId === vehicle.stationId) {
      pickup.status = 'done';
    }
    vehicle.pickupId = null;
    return;
  }
  if (!pickup || pickup.stationId !== vehicle.stationId || pickup.status !== 'outbound') return;
  pickup.arrivedStep = city.step;
  pickup.status = 'returning';
  const family = city.simulation.families.find(item => item.id === pickup.familyId);
  if (family?.state === 'bereaved' && !hasPendingPickup(city, family.id)) {
    const house = bridge.building(family.buildingId);
    if (house?.suites[family.suite] === family.id) house.suites[family.suite] = null;
    family.buildingId = null;
    family.suite = null;
    family.state = 'departed';
  }
  const station = bridge.building(vehicle.stationId);
  if (station) bridge.begin(vehicle, 'funeralReturn', station, 'truck', vehicle.position);
}
