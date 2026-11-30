import { hasRoad } from './infrastructure.js';
import { getOutsideEntry, isMapCell } from './terrain.js';
import { isBuildingConnected } from './world-networks.js';
import { getFreightRoute } from './traffic.js';

export const PLANTS = {
  refinery: { name: '炼油厂', icon: 'tank', size: 3, depth: 2, relief: 1, price: 1800, maintenance: 20, load: 4, inputs: { crude: 2 }, output: ['fuel', 3], description: '原油提炼成燃料，供应电厂和机械厂' },
  machine: { name: '机械厂', icon: 'factory', size: 3, depth: 2, relief: 1, price: 1400, maintenance: 16, load: 4, inputs: { metal: 1, fuel: 1 }, output: ['parts', 2], description: '消耗金属和燃料，加工出口零件' },
  food: { name: '食品厂', icon: 'shop', size: 2, depth: 2, relief: 1, price: 1000, maintenance: 12, load: 2, inputs: { grain: 2 }, output: ['food', 3], description: '进口谷物，加工包装食品出口' },
  wind: { name: '风力发电站', icon: 'wind', size: 2, depth: 2, relief: 2, price: 900, maintenance: 8, description: '随风况供电，出力 2～6' },
  hydro: { name: '水力发电站', icon: 'pump', size: 3, depth: 2, relief: 1, price: 1800, maintenance: 12, description: '背面紧贴淡水湖，稳定供电 6' },
  thermal: { name: '燃料发电厂', icon: 'factory', size: 3, depth: 2, relief: 1, price: 1500, maintenance: 16, description: '供电有缺口时燃烧燃料，出力 8' },
};
export const GOODS = { crude: '原油', fuel: '燃料', metal: '金属', grain: '谷物', parts: '机械零件', food: '包装食品' };
const IMPORT = { crude: 3, metal: 4, grain: 2, fuel: 7 };
const EXPORT = { fuel: 5, parts: 12, food: 5 };
const CAPACITY = 12;
const CYCLE = 60;
const gridCache = new WeakMap();

export function openIndustry(city, building) {
  city.industry ??= {
    outsidePower: Math.max(4, city.buildings.filter(b => b.type === 'industrial').length),
    nextShipment: 1, shipments: [], exported: 0,
  };
  building.plant = { enabled: true, stock: {}, progress: 0, made: 0, burnUntil: 0 };
}

export function setPlantRunning(city, plant, enabled) {
  plant.plant.enabled = enabled;
  gridCache.delete(city);
}

export function industryGrid(city) {
  const previous = gridCache.get(city);
  const hour = Math.floor(city.step / 120);
  if (previous?.roads === city.roads && previous.buildings === city.buildings && previous.hour === hour &&
      city.step < previous.expires) return previous.grid;
  const plants = city.buildings.filter(b => b.plant);
  const connected = plants.filter(b => isBuildingConnected(city, b));
  const online = connected.filter(b => b.plant.enabled);
  const ordinary = city.buildings.filter(b => b.type === 'industrial' && isBuildingConnected(city, b)).length;
  const external = city.industry?.outsidePower ?? Math.max(4, ordinary);
  const windRate = [2, 4, 6, 3, 5, 2][(hour + (city.seed >>> 0)) % 6];
  let wind = 0, hydro = 0, thermal = 0, expires = Infinity, demand = ordinary;
  for (const b of online) {
    demand += PLANTS[b.type].load ?? 0;
    if (b.type === 'wind') wind += windRate;
    if (b.type === 'hydro') hydro += 6;
    if (b.type === 'thermal' && b.plant.burnUntil > city.step) {
      thermal += 8;
      expires = Math.min(expires, b.plant.burnUntil);
    }
  }
  const supply = external + wind + hydro + thermal;
  const grid = { plants, connected, online, external, wind, windRate, hydro, thermal, demand, supply, factor: demand ? Math.min(1, supply / demand) : 1 };
  gridCache.set(city, { roads: city.roads, buildings: city.buildings, hour, expires, grid });
  return grid;
}

export function factoryPower(city, factory) {
  if (!city.industry) return 1;
  return isBuildingConnected(city, factory) ? industryGrid(city).factor : 0;
}

function dispatch(city, grid, transact) {
  const { shipments } = city.industry;
  const outside = getOutsideEntry(city);
  function send(from, to, good, quantity) {
    const origin = from?.roadCell ?? outside;
    const destination = to?.roadCell ?? outside;
    const route = getFreightRoute(city, origin, destination).route;
    if (!quantity || !route) return false;
    if (!from && city.money < quantity * IMPORT[good]) return false;
    if (from) from.plant.stock[good] -= quantity;
    else transact(city, { category: 'operating', label: '工业原料采购', amount: -quantity * IMPORT[good] });
    const truck = { id: city.industry.nextShipment++, from: from?.id ?? null, to: to?.id ?? null, good, quantity,
      position: origin, trip: { mode: 'truck', kind: 'cargo', origin, target: destination, route, index: 0, history: [], startedStep: city.step, nextMoveStep: city.step + 1, onRoad: false, waiting: false } };
    shipments.push(truck);

    return true;
  }

  const refineries = grid.online.filter(b => b.type === 'refinery');
  for (const plant of grid.online) {
    const inputs = plant.type === 'thermal' ? { fuel: 1 } : PLANTS[plant.type].inputs ?? {};
    for (const good of Object.keys(inputs)) {
      const stock = plant.plant.stock[good] ?? 0;
      if (stock >= 4 || shipments.some(t => t.to === plant.id && t.good === good)) continue;
      if (good === 'fuel' && refineries.length) {
        const sources = refineries.filter(b => b.plant.stock.fuel > 0).sort((a, b) =>
          getFreightRoute(city, a.roadCell, plant.roadCell).steps - getFreightRoute(city, b.roadCell, plant.roadCell).steps || a.id - b.id);
        if (sources.some(source => send(source, plant, good, Math.min(4, source.plant.stock.fuel)))) continue;
      }
      send(null, plant, good, Math.min(4, Math.max(0, Math.floor(city.money / IMPORT[good]))));
    }
  }
  for (const plant of grid.online) {
    const good = PLANTS[plant.type].output?.[0];
    if (!good || shipments.some(t => t.from === plant.id && t.to === null)) continue;
    const surplus = (plant.plant.stock[good] ?? 0) - (good === 'fuel' ? 4 : 0);
    if (surplus > 0) send(plant, null, good, Math.min(4, surplus));
  }
}

export function deliverCargo(city, truck, transact) {
  const dest = city.buildings.find(b => b.id === truck.to);
  if (dest) dest.plant.stock[truck.good] = (dest.plant.stock[truck.good] ?? 0) + truck.quantity;
  else if (truck.to === null) {
    city.industry.exported += truck.quantity;
    transact(city, { category: 'income', label: '工业品出口', amount: EXPORT[truck.good] * truck.quantity });
  }
  city.industry.shipments = city.industry.shipments.filter(item => item !== truck);
}

function batchLimit(rule, stock) {
  const [product, quantity] = rule.output;
  if ((stock[product] ?? 0) + quantity > CAPACITY) return product;
  return Object.keys(rule.inputs).find(good => (stock[good] ?? 0) < rule.inputs[good]);
}

export function plantStatus(city, building, grid = industryGrid(city)) {
  const { type, plant } = building;
  if (!plant.enabled) return '已停机';
  if (!grid.connected.includes(building)) return '道路中断，等待接回城外';
  const rule = PLANTS[type];
  if (rule.output) {
    const limit = batchLimit(rule, plant.stock);
    if (limit === rule.output[0]) return `${GOODS[limit]}仓位不足，等待发货`;
    if (!limit) return grid.factor < 1 ? `限电生产，出力 ${Math.round(grid.factor * 100)}%` : '生产中';
    return supplyStatus(city, building, limit, rule.inputs[limit] - (plant.stock[limit] ?? 0));
  }
  if (type === 'thermal') {
    if (plant.burnUntil > city.step) return '燃料发电中';
    if (grid.demand <= grid.supply) return '供电充足，机组待命';
    if (!(plant.stock.fuel > 0)) return supplyStatus(city, building, 'fuel', 1);
    return '准备点火';
  }
  return `发电中 · 当前出力 ${type === 'wind' ? grid.windRate : 6}`;
}

function supplyStatus(city, building, good, needed) {
  const shipment = city.industry.shipments.find(t => t.to === building.id && t.good === good);
  const waiting = shipment ? `货车 ${shipment.id} ${shipment.trip.waiting ? '等待道路恢复' : '在途'}（${shipment.quantity} 单位）` : '等待补货';
  return `缺${GOODS[good]} ${needed} 单位 · ${waiting}`;
}

export function advanceIndustry(city, transact) {
  if (!city.industry) return;
  let grid = industryGrid(city);
  if (grid.demand > grid.supply) {
    for (const b of grid.online) {
      if (b.type !== 'thermal' || b.plant.burnUntil > city.step || !(b.plant.stock.fuel > 0)) continue;
      b.plant.stock.fuel--;
      b.plant.burnUntil = city.step + 120;
      gridCache.delete(city);
      grid = industryGrid(city);
      if (grid.supply >= grid.demand) break;
    }
  }
  for (const b of grid.online) {
    const rules = PLANTS[b.type];
    if (!rules.output) continue;
    const p = b.plant, [good, quantity] = rules.output;
    if (batchLimit(rules, p.stock)) continue;
    p.progress += grid.factor;
    if (p.progress + 1e-9 < CYCLE) continue;
    for (const [input, count] of Object.entries(rules.inputs)) p.stock[input] -= count;
    p.stock[good] = (p.stock[good] ?? 0) + quantity;
    p.made += quantity;
    p.progress = Math.max(0, p.progress - CYCLE);
  }
  if (city.step % 30 === 1) dispatch(city, grid, transact);
}

export function plantDetails(city, b) {
  const rule = PLANTS[b.type];
  const grid = industryGrid(city);
  const connected = grid.connected.includes(b);
  const active = connected && b.plant.enabled;
  const lines = [plantStatus(city, b, grid)];
  if (rule.output) {
    const [good, count] = rule.output;
    const recipe = Object.entries(rule.inputs).map(([name, n]) => GOODS[name] + ' ×' + n).join(' + ');
    lines.push(`${recipe} → ${GOODS[good]} ×${count} · 满电每 30 分钟一批`,
      `获得电力 ${active ? (rule.load * grid.factor).toFixed(1) : 0}/${rule.load} · 本批 ${Math.floor(b.plant.progress / CYCLE * 100)}% · 累计产出 ${b.plant.made}`);
  } else if (b.type === 'thermal') {
    lines.push(active && b.plant.burnUntil > city.step ? `机组燃烧中，剩余 ${Math.ceil((b.plant.burnUntil - city.step) / 2)} 分钟` : '供电不足且有燃料时启动，每份燃料发电一小时');
  }
  const goods = new Set([...Object.keys(rule.inputs ?? {}), ...(rule.output ? [rule.output[0]] : []), ...(b.type === 'thermal' ? ['fuel'] : [])]);
  if (goods.size) lines.push([...goods].map(g => `${GOODS[g]} ${b.plant.stock[g] ?? 0}/${CAPACITY}`).join(' · '));
  return lines;
}

export function validIndustry(city, buildings) {
  const state = city.industry;
  const plants = [];
  for (const b of buildings.values()) {
    if (Object.hasOwn(PLANTS, b.type)) plants.push(b);
    else if (b.plant != null) return false;
  }
  if (!state) return !plants.length && state == null;
  const count = n => Number.isSafeInteger(n) && n >= 0;
  const point = p => p && isMapCell(p.x, p.y);
  if (!count(state.outsidePower) || state.outsidePower < 4 || !count(state.nextShipment) || !state.nextShipment ||
      !count(state.exported) || !Array.isArray(state.shipments)) return false;
  for (const b of plants) {
    const p = b.plant, rule = PLANTS[b.type];
    const goods = new Set([...Object.keys(rule.inputs ?? {}), ...(rule.output ? [rule.output[0]] : []), ...(b.type === 'thermal' ? ['fuel'] : [])]);
    if (!p || typeof p.enabled !== 'boolean' || !Number.isFinite(p.progress) || p.progress < 0 || p.progress >= CYCLE || !count(p.made) || !count(p.burnUntil) ||
        !p.stock || typeof p.stock !== 'object' || Array.isArray(p.stock) ||
        Object.entries(p.stock).some(([k, n]) => !goods.has(k) || !count(n) || n > CAPACITY)) return false;
  }
  const ids = new Set(), inbound = new Map();
  return state.shipments.every(t => {
    if (!t || !count(t.id) || t.id < 1 || t.id >= state.nextShipment || ids.has(t.id) ||
        !Object.hasOwn(GOODS, t.good) || !count(t.quantity) || t.quantity < 1 || t.quantity > 4 || !point(t.position)) return false;
    ids.add(t.id);
    const source = buildings.get(t.from), dest = buildings.get(t.to);
    if (t.from === null ? !Object.hasOwn(IMPORT, t.good) || !dest : PLANTS[source?.type]?.output?.[0] !== t.good) return false;
    if (t.to === null ? !Object.hasOwn(EXPORT, t.good) || !source : !(PLANTS[dest?.type]?.inputs?.[t.good] || dest?.type === 'thermal' && t.good === 'fuel')) return false;
    const trip = t.trip, end = dest?.roadCell ?? getOutsideEntry(city);
    if (!trip || trip.mode !== 'truck' || trip.kind !== 'cargo' || !point(trip.origin) || !point(trip.target) ||
        !Array.isArray(trip.history) || !trip.history.every(point) || !count(trip.startedStep) || !count(trip.nextMoveStep) ||
        typeof trip.onRoad !== 'boolean' || typeof trip.waiting !== 'boolean' || !count(trip.index) || !Array.isArray(trip.route)) return false;
    if (trip.lane != null && ![0, 1].includes(trip.lane)) return false;
    if (trip.noticedHomes !== undefined && !(Array.isArray(trip.noticedHomes) && trip.noticedHomes.every(count))) return false;
    if (trip.target.x !== end.x || trip.target.y !== end.y) return false;
    for (const [i, p] of trip.route.entries()) {
      if (!point(p) || !trip.waiting && i >= trip.index && !hasRoad(city.roads, p)) return false;
      const prev = trip.route[i - 1];
      if (prev && Math.abs(p.x - prev.x) + Math.abs(p.y - prev.y) !== 1) return false;
    }
    if (trip.route.length) {
      const current = trip.route[trip.index];
      if (!current || current.x !== t.position.x || current.y !== t.position.y || Boolean(current.deck) !== Boolean(t.position.deck)) return false;
      const last = trip.route.at(-1);
      if (!trip.waiting && (last.x !== end.x || last.y !== end.y)) return false;
    } else if (!trip.waiting || trip.index !== 0) return false;
    if (dest) {
      const key = dest.id + '/' + t.good;
      const n = (inbound.get(key) ?? dest.plant.stock[t.good] ?? 0) + t.quantity;
      inbound.set(key, n);
      if (n > CAPACITY) return false;
    }
    return true;
  });
}
