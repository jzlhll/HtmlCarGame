import { hasRoad, spanCells, validSpan } from './infrastructure.js';
import { cellKey, MAP_SIZE } from './world.js';
import { DIRECTIONS, getOutsideEntry, terrainAt } from './terrain.js';
import { validateUtilities } from './utilities.js';
import { validateTransit } from './transit.js';
import { validateTraffic } from './traffic.js';
import { initializeMemberServices, initializeServices } from './services.js';
import { initializeHouseholdLiving } from './living.js';

import { PLANTS, validIndustry } from './industry.js';
import { STREET_ITEMS, TREE_NAMES, validPlaque } from './streetscape.js';

const DATABASE = 'coastal-town-saves';
const DATABASE_VERSION = 1;
const FORMAT_VERSION = 5;
const STORE = 'cities';
const LOT_SIZES = { ...Object.fromEntries(Object.entries(PLANTS).map(([id, b]) => [id, [b.size, b.depth]])), residential: [2, 2], industrial: [3, 3], commercial: [2, 2], pump: [2, 2],
  school: [3, 2], park: [2, 2], funeral: [3, 2], treatment: [2, 2] };

function failure(code, message, cause) {
  const error = new Error(message, cause ? { cause } : undefined);
  error.code = code;
  return error;
}

function check(condition, field) {
  if (!condition) throw failure('invalid-snapshot', `存档中的${field}记录不完整或不一致。`);
}

function isCount(value) {
  return Number.isSafeInteger(value) && value >= 0;
}

function isPoint(point) {
  return point && isCount(point.x) && point.x < MAP_SIZE && isCount(point.y) && point.y < MAP_SIZE && (point.deck == null || typeof point.deck === 'boolean');
}

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function validateLot(lot, partial, city) {
  const dimensions = Object.hasOwn(LOT_SIZES, lot.type) ? LOT_SIZES[lot.type] : null;
  const direction = Object.hasOwn(DIRECTIONS, lot.direction) ? DIRECTIONS[lot.direction] : null;
  check(dimensions && direction && isPoint(lot) && isCount(lot.width) && lot.width > 0 &&
    isCount(lot.height) && lot.height > 0 && lot.x + lot.width <= MAP_SIZE && lot.y + lot.height <= MAP_SIZE, '建筑占地');
  const [width, height] = direction.x ? [dimensions[1], dimensions[0]] : dimensions;
  check(partial ? lot.width <= width && lot.height <= height : lot.width === width && lot.height === height, '建筑尺寸');
  const { entrance, roadCell } = lot;
  check(isPoint(entrance) && entrance.x >= lot.x && entrance.x < lot.x + lot.width &&
    entrance.y >= lot.y && entrance.y < lot.y + lot.height &&
    (direction.x === 0 || entrance.x === (direction.x > 0 ? lot.x + lot.width - 1 : lot.x)) &&
    (direction.y === 0 || entrance.y === (direction.y > 0 ? lot.y + lot.height - 1 : lot.y)) &&
    roadCell?.x === entrance.x + direction.x && roadCell.y === entrance.y + direction.y, '建筑入口与方向');
  if (lot.type === 'pump' || lot.type === 'hydro') {
    const intake = lot.intake;
    check(isPoint(intake) && (terrainAt(intake.x, intake.y, city.mapId).type === 'lake' || lot.type === 'pump' && terrainAt(intake.x, intake.y, city.mapId).type === 'land') &&
      (direction.x !== 0 ? intake.x === (direction.x > 0 ? lot.x - 1 : lot.x + lot.width) &&
        intake.y >= lot.y && intake.y < lot.y + lot.height
        : intake.y === (direction.y > 0 ? lot.y - 1 : lot.y + lot.height) && intake.x >= lot.x && intake.x < lot.x + lot.width),
    '湖岸取水口');
  }
}

function validateRescue(city, buildings) {
  const rescue = city.rescue;
  check(isRecord(rescue) && Array.isArray(rescue.lostRoad) && rescue.lostRoad.every(id => buildings.has(id)) &&
    Array.isArray(rescue.lostWater) && rescue.lostWater.every(id => buildings.has(id)), '市政救助');
  if (rescue.grant === null) return;
  const grant = rescue.grant;
  check(isRecord(grant) && isCount(grant.step) && grant.step <= city.step && ['road', 'pipe'].includes(grant.mode) &&
    Array.isArray(grant.cells) && grant.cells.length > 0 && grant.cells.every(isPoint) &&
    grant.nominalCost === grant.cells.length * (grant.mode === 'road' ? 60 : 20), '救助施工');
}

function indexed(items, field) {
  check(Array.isArray(items), field);
  const map = new Map();
  for (const item of items) {
    check(isRecord(item) && isCount(item.id) && item.id > 0 && !map.has(item.id), field);
    map.set(item.id, item);
  }
  return map;
}

function validateTrip(trip, city, field) {
  if (trip === null) return;
  check(isRecord(trip) && ['moveIn', 'work', 'home', 'shop', 'delivery', 'return', 'unload', 'school', 'park', 'pickup',
    'funeralReturn', 'relocate', 'relocateReturn', 'leave', 'split'].includes(trip.kind) &&
    ['truck', 'car', 'walk', 'transit'].includes(trip.mode) &&
    (isCount(trip.targetId) || trip.kind === 'leave' && trip.targetId === null) && isPoint(trip.target) && isPoint(trip.origin) &&
    isCount(trip.startedStep) && trip.startedStep <= city.step && isCount(trip.nextMoveStep) &&
    typeof trip.waiting === 'boolean' && typeof trip.onRoad === 'boolean' && (trip.lane == null || [0, 1].includes(trip.lane)) &&
    Array.isArray(trip.route) && Array.isArray(trip.history) && trip.history.every(isPoint) &&
    isCount(trip.index) && (trip.waiting || trip.index < trip.route.length), field);
  for (let i = 0; i < trip.route.length; i += 1) {
    const point = trip.route[i];
    const previous = trip.route[i - 1];
    check(isPoint(point) && (!previous || Math.abs(point.x - previous.x) + Math.abs(point.y - previous.y) === 1), field);
    if (i >= trip.index && !trip.waiting) check(hasRoad(city.roads, point), field);
  }
}

function validateWorld(city) {
  check(Number.isSafeInteger(city.seed) && isCount(city.step) && Number.isSafeInteger(city.money) &&
    isCount(city.population) && isCount(city.nextId) && city.nextId > 0, '城市和时钟');
  check(city.terrainVersion === 1, '地形格式');
  check(city.mapId === undefined || ['opening', 'benchmark'].includes(city.mapId), '地图标识');
  check(city.removedBuildings === undefined || Array.isArray(city.removedBuildings) && city.removedBuildings.length === 0, '拆除提交');
  for (const [collection, label] of [['roads', '道路'], ['pipes', '管道'], ['rails', '铁路'], ['metros', '地铁'], ['canals', '引水渠']]) {
    check(isRecord(city[collection]), label);
    for (const [position, point] of Object.entries(city[collection])) {
      check(isPoint(point) && position === cellKey(point.x, point.y) && isCount(point.paid)
        && (collection === 'metros' || collection === 'roads' && point.deckOnly || terrainAt(point.x, point.y, city.mapId).type === 'land'), label);
      if (collection === 'roads') {
        check((point.kind == null || ['road', 'avenue'].includes(point.kind)) && (point.signal == null || typeof point.signal === 'boolean') &&
          (point.deckOnly == null || typeof point.deckOnly === 'boolean') && (!point.deckOnly || point.span && !point.span.end), label);
        if (point.span) {
          check(validSpan(point.span, point), '高架桥跨');
          if (point.span.end) for (const cell of spanCells(point.span)) {
            const span = city.roads[cellKey(cell.x, cell.y)]?.span;
            check(span && ['x','y','axis','length','kind','height'].every(k => span[k] === point.span[k]), '高架桥跨连续性');
          }
          check(city.roads[cellKey(point.span.x, point.span.y)]?.span?.end, '高架桥台');
        }
      }
    }
  }
  const outside = getOutsideEntry(city);
  for (let x = 0; x <= outside.x; x += 1) {
    const road = city.roads[cellKey(x, outside.y)];
    check(road?.external === true && road.paid === 0, '城外公路');
  }
  const zones = indexed(city.zones, '分区');
  const buildings = indexed(city.buildings, '建筑');
  check(isRecord(city.zoneBatches), '分区批次');
  for (const [id, batch] of Object.entries(city.zoneBatches)) {
    check(Number.isSafeInteger(Number(id)) && Number(id) > 0 && Number(id) < city.nextId && isRecord(batch) &&
      isCount(batch.started) && (batch.limit === null || isCount(batch.limit) && batch.started <= batch.limit), '分区批次');
  }
  for (const zone of zones.values()) {
    check(zone.id < city.nextId && ['residential', 'industrial', 'commercial'].includes(zone.type) && typeof zone.complete === 'boolean' &&
      city.zoneBatches[zone.batchId] && (zone.buildingId === null || buildings.get(zone.buildingId)?.zoneId === zone.id), '分区');
    validateLot(zone, !zone.complete, city);
    check(zone.complete === (zone.width === LOT_SIZES[zone.type][0] && zone.height === LOT_SIZES[zone.type][1]) &&
      Array.isArray(zone.cells) && zone.cells.length === zone.width * zone.height &&
      zone.cells.every(point => isPoint(point) && point.x >= zone.x && point.x < zone.x + zone.width &&
        point.y >= zone.y && point.y < zone.y + zone.height) &&
      new Set(zone.cells.map(point => cellKey(point.x, point.y))).size === zone.cells.length, '分区占地');
  }
  for (const building of buildings.values()) {
    check(building.id < city.nextId && !zones.has(building.id) && isCount(building.paid) &&
      ['open', 'construction'].includes(building.status) &&
      (building.status === 'open' || isCount(building.finishStep) && building.finishStep > city.step),
    '建筑与施工');
    validateLot(building, false, city);
    check(building.plaque == null || validPlaque(building.plaque), '建筑贴牌');
    const zoned = ['residential', 'industrial', 'commercial'].includes(building.type);
    const zone = zones.get(building.zoneId);
    if (zoned) {
      check(zone?.buildingId === building.id && zone.complete &&
        ['x', 'y', 'width', 'height', 'direction', 'type'].every(field => building[field] === zone[field]) &&
        building.entrance.x === zone.entrance.x && building.entrance.y === zone.entrance.y, '建筑与分区引用');
    } else check(building.zoneId === null && building.status === 'open', '公共设施');
  }
  check(isRecord(city.scenery), '街景');
  const occupied = new Set([...Object.keys(city.roads), ...Object.keys(city.canals), ...Object.keys(city.rails)]);
  for (const [k, canal] of Object.entries(city.canals)) {
    const height = terrainAt(canal.x, canal.y, city.mapId).height;
    check(height > 3 && height <= 5 && (!city.roads[k] || city.roads[k].deckOnly) && !city.rails[k], '引水渠占地');
  }
  for (const lot of [...zones.values(), ...buildings.values()]) {
    for (let y = lot.y; y < lot.y + lot.height; y++) {
      for (let x = lot.x; x < lot.x + lot.width; x++) {
        const k = cellKey(x, y);
        check(!city.canals[k] && !city.rails[k] && !city.roads[k]?.span, '地表设施占地');
        occupied.add(k);
      }
    }
  }
  let landmarks = 0;
  for (const [key, item] of Object.entries(city.scenery)) {
    check(isRecord(item) && isPoint(item) && key === cellKey(item.x, item.y) &&
      typeof item.type === 'string' && Object.hasOwn(STREET_ITEMS, item.type) && !occupied.has(key) && terrainAt(item.x, item.y, city.mapId).type === 'land', '街景占地');
    if (item.type === 'tree') check(typeof item.species === 'string' && Object.hasOwn(TREE_NAMES, item.species), '树种');
    else check(validPlaque(item.plaque) && typeof item.direction === 'string' && Object.hasOwn(DIRECTIONS, item.direction), '街景牌面');
    if (item.type === 'landmark') landmarks++;
  }
  check(landmarks <= 1, '城市地标');
  check(validIndustry(city, buildings), '工业设施与货运');
  validateRescue(city, buildings);
  check(validateUtilities(city), '排污记录');
  check(Array.isArray(city.ledger), '账本');
  let balance = 12000;
  let lastStep = 0;
  for (const entry of city.ledger) {
    check(isRecord(entry) && isCount(entry.step) && entry.step >= lastStep && entry.step <= city.step &&
      ['construction', 'income', 'operating'].includes(entry.category) && typeof entry.label === 'string' &&
      Number.isSafeInteger(entry.amount), '账本');
    balance += entry.amount;
    lastStep = entry.step;
  }
  check(balance === city.money, '财政余额');
  return buildings;
}

function validateFamilies(city, buildings, simulation) {
  const families = indexed(simulation.families, '家庭');
  const reservedShops = new Map();
  const workforce = new Map();
  const students = new Map();
  const members = new Set();
  let population = 0;
  for (const family of families.values()) {
    check(family.id < simulation.nextFamilyId && ['candidate', 'reserved', 'resident', 'departed', 'bereaved'].includes(family.state) &&
      typeof family.initial === 'boolean' && typeof family.transition === 'boolean' &&
      Array.isArray(family.members) && family.members.length >= (['departed', 'bereaved'].includes(family.state) ? 0 : 1) &&
      family.members.length <= 4 && isCount(family.failedDays) && isRecord(family.living) && Array.isArray(family.deceased) &&
      (family.boughtDay === null || isCount(family.boughtDay) && family.boughtDay <= Math.floor((city.step + 720) / 2880) + 1),
    '家庭与采购');
    const house = buildings.get(family.buildingId);
    if (['reserved', 'resident', 'bereaved'].includes(family.state)) {
      check(house?.type === 'residential' && Array.isArray(house.suites) && house.suites[family.suite] === family.id &&
        [0, 1].includes(family.suite) && isCount(family.admittedStep) && family.admittedStep <= city.step, '住房归属与预留');
      if (family.state === 'reserved') {
        check(typeof family.reservedNetworkId === 'string' && (family.trip === null || family.trip.targetId === house.id &&
          family.trip.kind === 'moveIn'), '迁入预留');
      } else {
        check(house.status === 'open' && family.reservedNetworkId === null && isCount(family.arrivedStep) &&
          family.arrivedStep <= city.step, '已入住家庭');
        population += family.members.length;
      }
    } else {
      check(family.buildingId === null && family.suite === null && family.trip === null && family.shopId === null, '城外家庭');
    }
    if (family.state === 'bereaved') check(family.members.length === 0 && family.trip === null, '接运占用住房');
    if (family.relocation !== null) {
      const move = family.relocation;
      const target = buildings.get(move?.buildingId);
      check(family.state === 'resident' && isRecord(move) && ['relocate', 'leave', 'split'].includes(move.kind) &&
        family.trip?.kind === move.kind && isCount(move.startedStep) && move.startedStep <= city.step &&
        Number.isFinite(move.water) && move.water >= 0 && move.water <= 4 && isRecord(move.causes) &&
        (move.kind === 'leave' ? move.buildingId === null : target?.type === 'residential' &&
          Array.isArray(target.reservedSuites) && target.reservedSuites[move.suite] === family.id &&
          target.suites[move.suite] === null && family.trip.targetId === move.buildingId), '迁居目标与预留用水');
    }
    validateTrip(family.trip, city, '迁入行程');
    let shopping = false;
    for (const member of family.members) {
      check(isRecord(member) && typeof member.id === 'string' && /^[0-9]+-[0-9]+$/.test(member.id) && !members.has(member.id) &&
        isCount(member.age) && ['worker', 'child', 'retired', 'caregiver'].includes(member.role) &&
        isCount(member.birthdayOffset) && member.birthdayOffset >= 1 && member.birthdayOffset <= 7 &&
        isCount(member.lifespan) && member.lifespan > member.age, '居民资料');
      members.add(member.id);
      if (member.schoolId !== null) {
        check(family.state === 'resident' && member.age >= 6 && member.age <= 17 && buildings.get(member.schoolId)?.type === 'school', '小学学位归属');
        students.set(member.schoolId, (students.get(member.schoolId) ?? 0) + 1);
      }
      if (family.state === 'resident') check(isPoint(member.position) && isCount(member.birthdayDay), '居民位置');
      if (member.jobId !== null) {
        const job = buildings.get(member.jobId);
        check(family.state === 'resident' && member.role === 'worker' && ['industrial', 'commercial', 'school'].includes(job?.type) &&
          job.status === 'open', '岗位归属');
        workforce.set(job.id, (workforce.get(job.id) ?? 0) + 1);
      }
      if (member.shift !== null) {
        const shift = member.shift;
        check(member.jobId !== null && isRecord(shift) && isCount(shift.day) && isCount(shift.begin) && isCount(shift.end) &&
          shift.end > shift.begin && Number.isSafeInteger(shift.departure) && isCount(shift.credited) &&
          ['planned', 'traveling', 'atWork', 'complete'].includes(shift.status) &&
          (shift.arrivedStep === null || isCount(shift.arrivedStep) && shift.arrivedStep <= city.step), '班表与工时');
      }
      validateTrip(member.trip, city, '居民行程');
      if (member.trip?.kind === 'work') check(member.trip.targetId === member.jobId, '通勤目的地');
      if (member.trip?.kind === 'home') check(member.trip.targetId === family.buildingId, '返家目的地');
      if (member.trip?.kind === 'school') check(member.trip.targetId === member.schoolId || member.trip.targetId === member.temporarySchoolId, '小学行程');
      if (member.trip?.kind === 'park') check(buildings.get(member.trip.targetId)?.type === 'park', '游园行程');
      if (member.trip?.kind === 'shop') {
        check(!shopping && family.shopId === member.trip.targetId && member.id === family.shopperId &&
          buildings.get(family.shopId)?.type === 'commercial', '采购预留');
        shopping = true;
      }
    }
    check(shopping || family.shopId === null && family.shopperId === null, '采购预留');
    if (shopping) reservedShops.set(family.shopId, (reservedShops.get(family.shopId) ?? 0) + 1);
    if (family.car !== null) {
      check(isRecord(family.car) && (family.car.position === null || isPoint(family.car.position)) &&
        (family.car.memberId === null || family.members.some(member => member.id === family.car.memberId &&
          member.trip?.mode === 'car')), '家庭汽车位置与使用人');
    }
  }
  check(population === city.population, '常住人口');
  for (const building of buildings.values()) {
    if (building.type === 'residential') {
      check(Array.isArray(building.suites) && building.suites.length === 2 && isCount(building.residents) &&
        Array.isArray(building.reservedSuites) && building.reservedSuites.length === 2 &&
        Array.isArray(building.vacancyReasons) && building.vacancyReasons.length === 2, '住房');
      let occupants = 0;
      for (const [index, id] of building.suites.entries()) {
        const reserved = building.reservedSuites[index];
        if (reserved !== null) {
          const move = families.get(reserved)?.relocation;
          check(id === null && move?.buildingId === building.id && move.suite === index, '独占住房预留');
        }
        if (id === null) continue;
        const family = families.get(id);
        check(family?.buildingId === building.id && family.suite === index &&
          ['resident', 'reserved', 'bereaved'].includes(family.state), '住房');
        if (family.state === 'resident') occupants += family.members.length;
      }
      check(occupants === building.residents, '住宅人口');
    } else if (building.type === 'school') {
      check((students.get(building.id) ?? 0) <= 12 && (workforce.get(building.id) ?? 0) <= 1, '小学学位与助教岗位');
    } else if (building.type === 'industrial') {
      check((workforce.get(building.id) ?? 0) <= 4, '工厂岗位');
    } else if (building.type === 'commercial' && building.status === 'open') {
      const reserved = reservedShops.get(building.id) ?? 0;
      check((workforce.get(building.id) ?? 0) <= 2 && isCount(building.serviceDay) &&
        isCount(building.serviceLimit) && building.serviceLimit >= 4 && building.serviceLimit <= 8 &&
        isCount(building.serviceUsed) && building.serviceUsed + reserved <= building.serviceLimit && reserved <= building.stock,
      '零售库存与服务名额');
    }
  }
  return families;
}

function validateGoods(city, buildings, simulation) {
  const orders = indexed(simulation.orders, '运单');
  const trucks = indexed(simulation.trucks, '货车');
  const assigned = new Map();
  const inbound = new Map();
  let stock = 0;
  for (const building of buildings.values()) {
    if (building.status !== 'open') continue;
    if (building.type === 'industrial') {
      check(isCount(building.stock) && building.stock <= 16 && typeof building.progress === 'number' &&
        building.progress >= 0 && building.progress < 480 && trucks.get(building.id)?.factoryId === building.id, '工厂库存与产量');
    }
    if (building.type === 'commercial') {
      check(isCount(building.stock) && building.stock <= 8 && Array.isArray(building.batches) &&
        building.batches.every(batch => isRecord(batch) && isCount(batch.quantity) && batch.quantity > 0 &&
          (batch.factoryId === null || isCount(batch.factoryId)) &&
          (batch.factoryPosition == null || isPoint(batch.factoryPosition)) &&
          (batch.deliveryStep === null || isCount(batch.deliveryStep) && batch.deliveryStep <= city.step)) &&
        building.batches.reduce((count, batch) => count + batch.quantity, 0) === building.stock, '货架库存与批次');
    }
    stock += building.stock ?? 0;
  }
  for (const truck of trucks.values()) {
    check(truck.id === truck.factoryId && isPoint(truck.origin) && isPoint(truck.position) && typeof truck.retiring === 'boolean' &&
      (truck.factoryPosition == null || isPoint(truck.factoryPosition)) &&
      (truck.retiring ? !buildings.has(truck.factoryId) && truck.shipment !== null
        : buildings.get(truck.factoryId)?.type === 'industrial'), '货车归属和位置');
    validateTrip(truck.trip, city, '货运行程');
    if (truck.shipment === null) {
      check(truck.trip === null || truck.trip.kind === 'return' && truck.trip.targetId === truck.factoryId, '空车返程');
      continue;
    }
    const batch = truck.shipment;
    check(isRecord(batch) && isCount(batch.quantity) && batch.quantity > 0 && batch.quantity <= 4 &&
      isCount(batch.deliveryQuantity) && batch.deliveryQuantity <= batch.quantity, '在途批次');
    stock += batch.quantity;
    if (batch.orderId === null) {
      check(batch.deliveryQuantity === 0 && (truck.trip === null || truck.trip.kind === 'unload' && truck.trip.targetId === truck.factoryId),
      '待改派批次');
    } else {
      const order = orders.get(batch.orderId);
      check(order && truck.trip?.kind === 'delivery' && truck.trip.targetId === order.storeId && batch.deliveryQuantity > 0, '在途运单');
      assigned.set(order.id, (assigned.get(order.id) ?? 0) + batch.deliveryQuantity);
    }
  }
  for (const order of orders.values()) {
    const store = buildings.get(order.storeId);
    check(order.id < simulation.nextOrderId && store?.type === 'commercial' && store.status === 'open' &&
      isCount(order.remaining) && order.remaining > 0 && isCount(order.reserved) && order.reserved <= order.remaining &&
      order.reserved === (assigned.get(order.id) ?? 0) && isCount(order.createdStep) && order.createdStep <= city.step, '运单余量');
    inbound.set(store.id, (inbound.get(store.id) ?? 0) + order.remaining);
  }
  for (const [id, quantity] of inbound) check(buildings.get(id).stock + quantity <= 8, '收货空间');
  const totals = simulation.totals;
  check(isRecord(totals) && ['produced', 'delivered', 'sold', 'cleared'].every(field => isCount(totals[field])) &&
    totals.produced === stock + totals.sold + totals.cleared && totals.sold <= totals.delivered && totals.delivered <= totals.produced &&
    (simulation.firstDeliveryStep !== null) === (totals.delivered > 0) &&
    (simulation.firstSaleStep !== null) === (totals.sold > 0), '货物守恒');
  const industrialTax = city.ledger.filter(entry => entry.label === '工业交付税').reduce((sum, entry) => sum + entry.amount, 0);
  const salesTax = city.ledger.filter(entry => entry.label === '销售税').reduce((sum, entry) => sum + entry.amount, 0);
  check(industrialTax === totals.delivered * 2 && salesTax === totals.sold * 3, '交付和销售税');
  if (simulation.firstSale !== null) {
    const sale = simulation.firstSale;
    check(isRecord(sale) && isCount(sale.familyId) && typeof sale.memberId === 'string' && isCount(sale.storeId) &&
      typeof sale.storeAddress === 'string' && isPoint(sale.storePosition) && sale.saleStep === simulation.firstSaleStep &&
      (sale.homePosition == null || isPoint(sale.homePosition)) && (sale.factoryPosition == null || isPoint(sale.factoryPosition)) &&
      (sale.homeAddress == null || typeof sale.homeAddress === 'string') &&
      (sale.factoryId === null || isCount(sale.factoryId)) &&
      (sale.deliveryStep === null || isCount(sale.deliveryStep) && sale.deliveryStep <= sale.saleStep), '首次成交来源');
  }
}

function validateDays(city, simulation) {
  check(Array.isArray(simulation.days) && simulation.days.length === Math.floor((city.step + 720) / 2880), '已结算日');
  let positiveDays = 0;
  for (const [index, entry] of simulation.days.entries()) {
    check(isRecord(entry) && entry.day === index + 1 && entry.endStep === entry.day * 2880 - 720 &&
      Number.isSafeInteger(entry.construction) && isCount(entry.householdTax) && isCount(entry.businessTax) &&
      isCount(entry.maintenance) && isCount(entry.materialCosts ?? 0) && isCount(entry.exportIncome ?? 0) &&
      entry.net === entry.householdTax + entry.businessTax + (entry.exportIncome ?? 0) - (entry.materialCosts ?? 0) - entry.maintenance &&
      Number.isSafeInteger(entry.balance), '日结账期');
    positiveDays = entry.net > 0 ? positiveDays + 1 : 0;
  }
  check(simulation.positiveDays === positiveDays, '连续盈余天数');
}

function validatePublicServices(city, buildings, families) {
  const services = city.services;
  check(isRecord(services) && isCount(services.nextPickupId) && isRecord(services.lastStreetAdmission) &&
    ['ratings', 'complaints', 'resolved', 'migrationLog'].every(field => Array.isArray(services[field])), '公共服务与街区');
  const pickups = indexed(services.pickups, '接运待办');
  const hearses = indexed(services.hearses, '服务车辆');
  for (const hearse of hearses.values()) {
    check(hearse.stationId === hearse.id && buildings.get(hearse.id)?.type === 'funeral' && isPoint(hearse.position), '归属服务站');
    validateTrip(hearse.trip, city, '服务车辆行程');
    if (hearse.pickupId !== null) {
      const pickup = pickups.get(hearse.pickupId);
      check(pickup?.stationId === hearse.stationId && (pickup.status === 'outbound' && hearse.trip?.kind === 'pickup' ||
        pickup.status === 'returning' && hearse.trip?.kind === 'funeralReturn'), '服务车和接运待办引用');
    }
  }
  for (const pickup of pickups.values()) {
    const family = families.get(pickup.familyId);
    check(pickup.id < services.nextPickupId && family?.deceased.some(person => person.id === pickup.memberId) &&
      ['waiting', 'outbound', 'returning', 'done'].includes(pickup.status) && isCount(pickup.createdStep) &&
      pickup.createdStep <= city.step, '逝者与接运待办');
    if (pickup.status === 'waiting' || pickup.status === 'outbound') {
      check(pickup.arrivedStep === null && buildings.get(pickup.homeId)?.type === 'residential', '接运目的地');
    } else check(isCount(pickup.arrivedStep) && pickup.arrivedStep >= pickup.createdStep && pickup.arrivedStep <= city.step, '接运到达');
    if (pickup.status === 'outbound' || pickup.status === 'returning') {
      check(hearses.get(pickup.stationId)?.pickupId === pickup.id, '接运车辆唯一归属');
    }
  }
  for (const row of services.ratings) {
    check(isRecord(row) && families.has(row.familyId) && isPoint(row.roadCell) && Object.hasOwn(DIRECTIONS, row.direction) &&
      Number.isSafeInteger(row.score) && Array.isArray(row.causes) && row.causes.every(cause => Array.isArray(cause) &&
        typeof cause[0] === 'string' && Number.isSafeInteger(cause[1])) &&
      row.score === 70 + row.causes.reduce((sum, [, points]) => sum + points, 0), '户日评分');
  }
}

function migrateFirstFormat(original) {
  const city = structuredClone(original);
  check(isRecord(city) && isRecord(city.simulation) && Array.isArray(city.buildings) &&
    Array.isArray(city.simulation.families) && Array.isArray(city.simulation.trucks), '首版城市快照');
  const simulation = city.simulation;
  city.rescue ??= { grant: null, lostRoad: [], lostWater: [] };
  city.removedBuildings ??= [];
  city.scenery = {};
  city.mapId ??= 'opening';
  initializeServices(city);
  for (const family of simulation.families) {
    check(isRecord(family) && Array.isArray(family.members), '家庭');
    if (!family.living) initializeHouseholdLiving(family);
    for (const [index, member] of family.members.entries()) {
      check(isRecord(member) && isCount(member.age), '居民年龄');
      const lifespan = 78 + ((simulation.randomState + family.id * 101 + index * 29) % 15);
      if (member.lifespan === undefined) initializeMemberServices(member, Math.max(member.age + 1, lifespan));
      member.temporarySchoolId ??= null;
      member.temporarySchoolDay ??= null;
    }
  }
  for (const building of city.buildings) {
    check(isRecord(building), '建筑');
    if (building.type === 'residential') {
      building.reservedSuites ??= [null, null];
      building.vacancyReasons ??= [null, null];
    } else if (building.type === 'commercial' && building.status === 'open') {
      // 首版库存只保留总量，无法从营业税倒推楼内的个别批次。
      building.batches ??= building.stock > 0 ? [{ factoryId: null, factoryAddress: null, deliveryStep: null, quantity: building.stock }] : [];
    }
  }
  for (const truck of simulation.trucks) {
    check(isRecord(truck), '货车');
    truck.factoryAddress ??= city.buildings.find(building => building.id === truck.factoryId)?.address ?? null;
  }
  simulation.firstSale ??= null;
  return { formatVersion: FORMAT_VERSION, city };
}

function currentFormat(snapshot) {
  check(isRecord(snapshot) && Number.isSafeInteger(snapshot.formatVersion), '格式版本');
  if (snapshot.formatVersion > FORMAT_VERSION) throw failure('newer-format', '这份城市存档需要更新版本的游戏。');
  if (snapshot.formatVersion < 1) throw failure('old-format', '这份旧存档缺少当前格式要求的经营记录。');
  if (snapshot.formatVersion < 4) {
    const city = snapshot.formatVersion === 1 ? migrateFirstFormat(snapshot.city).city : structuredClone(snapshot.city);
    check(isRecord(city), '城市');
    if (snapshot.formatVersion === 2) city.scenery = {};
    city.canals = {}; city.rails = {}; city.metros = {};
    for (const truck of city.industry?.shipments ?? []) {
      const trip = truck.trip;
      check(isRecord(trip) && Array.isArray(trip.route), '工业货车行程');
      if (trip.route.slice(trip.index).some(p => !isPoint(p) || !city.roads?.[cellKey(p.x, p.y)])) trip.waiting = true;
      Object.assign(trip, { mode: 'truck', kind: 'cargo', origin: trip.route[0] ?? truck.position,
        target: city.buildings.find(b => b.id === truck.to)?.roadCell ?? getOutsideEntry(city),
        history: [], startedStep: city.step, nextMoveStep: city.step + 1, onRoad: trip.index > 0 });
    }
    return { formatVersion: FORMAT_VERSION, city };
  }
  return snapshot.formatVersion === 4 ? { formatVersion: FORMAT_VERSION, city: snapshot.city } : snapshot;
}

function validateCurrent(snapshot) {
  const { city } = snapshot;
  check(isRecord(city), '城市');
  const buildings = validateWorld(city);
  const simulation = city.simulation;
  check(isRecord(simulation) && simulation.completedStep === city.step, '完整模拟步');
  check(isCount(simulation.randomState) && simulation.randomState > 0 && simulation.randomState <= 0xffffffff &&
    isCount(simulation.nextFamilyId) && simulation.nextFamilyId > 0 && isCount(simulation.nextOrderId) && simulation.nextOrderId > 0 &&
    isCount(simulation.candidateDay) && isRecord(simulation.junctions) &&
    Array.isArray(simulation.pendingGroup) && simulation.pendingGroup.every(value => isCount(value) && value >= 1 && value <= 4),
  '申请和路口顺序');
  for (const field of ['lastTransitionStep', 'firstDeliveryStep', 'firstSaleStep', 'milestoneStep']) {
    check(simulation[field] === null || isCount(simulation[field]) && simulation[field] <= city.step, '里程碑');
  }
  const families = validateFamilies(city, buildings, simulation);
  validatePublicServices(city, buildings, families);
  validateGoods(city, buildings, simulation);
  validateDays(city, simulation);
  check(validateTransit(city), '公交线路与行程');
  check(validateTraffic(city), '道路与线路日报');
  return true;
}

export function validateCitySnapshot(snapshot) {
  return validateCurrent(currentFormat(snapshot));
}

export function exportCitySnapshot(city) {
  const snapshot = { formatVersion: FORMAT_VERSION, city: structuredClone(city) };
  validateCitySnapshot(snapshot);
  return snapshot;
}

export function importCitySnapshot(snapshot) {
  const formatted = currentFormat(snapshot);
  validateCurrent(formatted);
  return structuredClone(formatted.city);
}

function writeFailure(cause) {
  if (cause?.name === 'QuotaExceededError') return failure('no-space', '存储空间不足，游戏可继续，上一份成功存档仍然保留。', cause);
  return failure('write-failed', '保存失败，上一份成功存档仍然保留。', cause);
}

export async function openCityStore(cityId = 'coastal-town') {
  if (!globalThis.indexedDB) throw failure('unavailable', '当前浏览器无法使用 IndexedDB 存档。');
  const database = await new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE, DATABASE_VERSION);
    let blocked = false;
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => {
      if (blocked) request.result.close();
      else resolve(request.result);
    };
    request.onerror = () => reject(failure(request.error?.name === 'VersionError' ? 'newer-format' : 'unavailable',
      request.error?.name === 'VersionError' ? '现有数据库需要更新版本的游戏。' : '无法打开本地存档数据库。', request.error));
    request.onblocked = () => {
      blocked = true;
      reject(failure('unavailable', '另一个页面正在使用存档数据库，请在关闭该页面后重试。'));
    };
  });
  database.onversionchange = () => database.close();

  let baseId;
  let lastEntry = null;
  let recovered = false;
  let migrationError = null;
  let busy = null;
  let pending = null;
  let writingStep = null;
  let conflict = false;

  function read() {
    return new Promise((resolve, reject) => {
      let result;
      const transaction = database.transaction(STORE, 'readonly');
      const request = transaction.objectStore(STORE).get(cityId);
      request.onsuccess = () => { result = request.result; };
      transaction.oncomplete = () => resolve(result);
      transaction.onabort = () => reject(failure('read-failed', '读取本地存档失败。', transaction.error));
    });
  }

  async function load() {
    while (busy) await busy;
    let record;
    try {
      record = await read();
    } catch (cause) {
      throw cause.code ? cause : failure('read-failed', '读取本地存档失败。', cause);
    }
    if (record === undefined) {
      baseId = null;
      lastEntry = null;
      recovered = false;
      migrationError = null;
      conflict = false;
      return null;
    }
    // 未知的新格式直接保留，避免旧版本把新档降回备份。
    if ((record?.latest?.snapshot?.formatVersion ?? 0) > FORMAT_VERSION) {
      throw failure('newer-format', '这份城市存档需要更新版本的游戏。');
    }
    let current = record?.latest;
    let city;
    try {
      city = importCitySnapshot(current?.snapshot);
      check(typeof current.id === 'string' && current.id.length > 0, '快照标识');
    } catch (cause) {
      current = record?.previous;
      if ((current?.snapshot?.formatVersion ?? 0) > FORMAT_VERSION) {
        throw failure('newer-format', '这份城市备份需要更新版本的游戏。');
      }
      try {
        city = importCitySnapshot(current?.snapshot);
        check(typeof current.id === 'string' && current.id.length > 0, '备份标识');
      } catch {
        throw failure('damaged', '当前存档与前一次备份均无法恢复，原存档已保留。', cause);
      }
    }
    baseId = record.latest?.id ?? null;
    lastEntry = current;
    recovered = current !== record.latest;
    conflict = false;
    migrationError = null;
    if (!recovered && current.snapshot.formatVersion < FORMAT_VERSION) {
      try {
        await save(city);
      } catch (cause) {
        migrationError = cause;
      }
    }
    return city;
  }

  function compareAndSave(snapshot) {
    return new Promise((resolve, reject) => {
      let reason;
      let latest;
      const transaction = database.transaction(STORE, 'readwrite');
      const store = transaction.objectStore(STORE);
      const request = store.get(cityId);
      request.onsuccess = () => {
        const stored = request.result;
        if ((stored?.latest?.id ?? null) !== baseId || (stored?.latest?.snapshot?.formatVersion ?? 0) > FORMAT_VERSION) {
          reason = failure('conflict', '另一个页面已保存更新版本。本页进度可另存为副本。');
          transaction.abort();
          return;
        }
        try {
          const id = globalThis.crypto.randomUUID?.() ?? Array.from(globalThis.crypto.getRandomValues(new Uint32Array(4))).join('-');
          latest = { id, snapshot };
          store.put({ latest, previous: lastEntry }, cityId);
        } catch (cause) {
          reason = writeFailure(cause);
          transaction.abort();
        }
      };
      transaction.oncomplete = () => resolve(latest);
      transaction.onabort = () => reject(reason ?? writeFailure(transaction.error));
    });
  }

  async function drain() {
    while (pending) {
      const batch = pending;
      pending = null;
      writingStep = batch.snapshot.city.step;
      try {
        if (conflict) throw failure('conflict', '另一个页面已保存更新版本。本页进度可另存为副本。');
        const latest = await compareAndSave(batch.snapshot);
        baseId = latest.id;
        lastEntry = latest;
        recovered = false;
        for (const waiter of batch.waiters) waiter.resolve();
      } catch (cause) {
        if (cause.code === 'conflict') conflict = true;
        for (const waiter of batch.waiters) waiter.reject(cause.code ? cause : writeFailure(cause));
      } finally {
        writingStep = null;
      }
    }
  }

  function wakeWriter() {
    if (busy) return;
    busy = drain().finally(() => {
      busy = null;
      if (pending) wakeWriter();
    });
  }

  async function save(city) {
    if (baseId === undefined) throw failure('not-loaded', '请先加载存档，再提交保存。');
    const snapshot = exportCitySnapshot(city);
    const step = snapshot.city.step;
    const newestStep = Math.max(pending?.snapshot.city.step ?? 0, writingStep ?? 0, lastEntry?.snapshot.city.step ?? 0);
    if (step < newestStep) throw failure('stale-step', '不能用较早的模拟步覆盖较新的存档。');
    return new Promise((resolve, reject) => {
      if (pending) {
        pending.snapshot = snapshot;
        pending.waiters.push({ resolve, reject });
      } else {
        pending = { snapshot, waiters: [{ resolve, reject }] };
      }
      wakeWriter();
    });
  }

  return {
    load, save,
    get recovered() { return recovered; },
    get migrationError() { return migrationError; },
    get lastSavedStep() { return lastEntry?.snapshot.city.step ?? null; }
  };
}
