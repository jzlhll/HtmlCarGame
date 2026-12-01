import { CELL_METERS, CORRIDORS, isBridge } from './infrastructure.js';
import { applyBuild, cellKey, createCity, demolitionLayers, findGuideSite, getOutsideEntry, getRoadConnections, getWaterConnection, inspectCell, previewBuild } from './world.js';
import { advanceStep, advanceStepInSlices, citySummary, initializeSimulation, simulationDetails, synchronizeCity } from './simulation.js';
import { exportCitySnapshot, importCitySnapshot, openCityStore } from './storage.js';
import { getUtilityOverview } from './utilities.js';
import { entranceOptions } from './transit-routes.js';
import { getTransitOverview, TRANSIT_NAMES } from './transit.js';
import { createTransitUi } from './transit-ui.js';
import { createTownScene } from './scene.js';
import { getRoadHistory, getRoadTraffic } from './traffic.js';
import { replaceTrafficReports, trafficReport } from './traffic-ui.js';

import { GOODS, PLANTS } from './industry.js';
import { createTownUi } from './town-ui.js';
import { SIGN_COLORS, STREET_ITEMS, TREE_NAMES } from './streetscape.js';

const TOOLS = [
  { id: 'inspect', label: '浏览', icon: 'pointer' },
  ...Object.entries(CORRIDORS).map(([id, item]) => ({ id, ...item })),
  { id: 'signal', label: '路口信号灯', icon: 'signal', facility: true, description: '在丁字或十字路口启用或撤去信号灯' },
  { id: 'residential', label: '住宅区', icon: 'home', color: '#4e7e4f', size: 2 },
  { id: 'commercial', label: '商业区', icon: 'shop', color: '#3f7488', size: 2 },
  { id: 'industrial', label: '工业区', icon: 'factory', color: '#9a6438', size: 3 },
  { id: 'pump', label: '泵站', icon: 'pump', color: '#46787e', size: 2, facility: true },
  { id: 'pipe', label: '水管', icon: 'pipe', color: '#347890' },
  { id: 'demolish', label: '拆除', icon: 'remove', color: '#9c5343' },
];
const FACILITIES = [
  ...Object.entries(PLANTS).map(([id, item]) => ({ ...item, id, label: item.name, facility: true })),
  ...Object.entries(STREET_ITEMS).map(([id, item]) => ({ id, ...item, facility: true })),
  { id: 'school', label: '小学', icon: 'school', size: 3, depth: 2, facility: true, description: '为学龄儿童提供学位' },
  { id: 'park', label: '街区公园', icon: 'park', size: 2, facility: true, description: '服务可步行到访的家庭' },
  { id: 'funeral', label: '殡仪服务站', icon: 'service', size: 3, depth: 2, facility: true, description: '派车处理接运事项' },
  { id: 'treatment', label: '污水处理站', icon: 'tank', size: 2, facility: true, description: '处理所接管网的污水' },
  { id: 'restriction', label: '货车限穿', icon: 'truck', description: '设置街道的货车通行规则' },
];
const TOOL_BY_ID = new Map([...TOOLS, ...FACILITIES, { id: 'rescue', label: '市政救助' }].map(tool => [tool.id, tool]));
// 图集按行排列，同一住宅和树木工具的其他造型也保留在图集中。
const MODEL_TILES = [
  'residential', 'veranda', 'terrace', 'commercial', 'school', 'park', 'funeral',
  'industrial', 'machine', 'food', 'refinery', 'thermal', 'hydro', 'wind',
  'pump', 'treatment', 'billboard', 'landmark', 'tree', 'pine', 'blossom',
];
const SPAN_TOOLS = [...Object.keys(CORRIDORS), 'pipe', 'restriction'];
const BELOW_TOOLS = ['pipe', 'metro'];
const GROUPS = {
  roads: ['道路', 'road', ['road', 'avenue', 'bridge', 'viaduct', 'signal', 'restriction']],
  zoning: ['分区', 'home', ['residential', 'commercial', 'industrial']],
  water: ['水务', 'pump', ['canal', 'pump', 'pipe', 'treatment']],
  transport: ['公共交通', 'rail', ['transit', 'rail', 'rail-line', 'metro', 'metro-line']],
  industry: ['工业电力', 'factory', ['industry-overview', ...Object.keys(PLANTS)]],
  services: ['公共服务', 'school', ['education', 'school', 'park', 'funeral', 'notices']],
  streets: ['街景', 'board', [...Object.keys(STREET_ITEMS), 'places']],
};
const MENU_ACTIONS = {
  'industry-overview': ['工业与电力', 'wind', '供需、库存与在途货车'],
  education: ['教育总览', 'school', '学位、入学和候补'],
  notices: ['市政公告', 'book', '经营进度与市政记录'],
  places: ['查找地点', 'pin', '按贴牌或地址定位'],
  transit: ['公交线路', 'bus', '在地面道路选择站点'],
  'rail-line': ['铁路客运线路', 'rail', '在临街铁路格选择站台和入口'],
  'metro-line': ['地铁运营线路', 'rail', '在临街隧道格选择站台和入口'],
};
const DIRECTIONS = [['north', '北'], ['east', '东'], ['south', '南'], ['west', '西']];
const DIRECTION_LABEL = new Map(DIRECTIONS);
const OPPOSITE = { north: 'south', east: 'west', south: 'north', west: 'east' };
const STEPS_PER_DAY = 2880;
const STEP_MS = 240_000 / STEPS_PER_DAY;
const STEP_BUDGET_MS = 4;
const MAX_ACCUMULATED_MS = 12 * STEP_MS;
const DEFAULT_CITY_ID = 'coastal-town';
const requestedCity = new URL(location.href).searchParams.get('city');
let cityId = /^city-[a-f0-9-]{8,50}$/.test(requestedCity ?? '') ? requestedCity : DEFAULT_CITY_ID;
const numberFormat = new Intl.NumberFormat('zh-CN');
const elements = Object.fromEntries([...document.querySelectorAll('[id]')].map(element => [element.id, element]));
const viewport = elements.viewport;

let city;
let scene;
let transitUi;
let townUi;
let resumeAfterLettering = null;
let pipeReturnLayer;
let treeSpecies = 'broadleaf';
let facilityCategory = 'services';
let hoverPreview;
let store;
let speed = 0;
let tool = 'inspect';
let underground = false;
let sewage = false;
let rescueMode = null;
let command = null;
let preview = null;
let selected = null;
let trackedVehicle = null;
let selectedPlace = null;
let activePreviewText = '';
let activeTrafficReport = '';
let noticeTimer;
let saveTimer;
let savePending = Promise.resolve();
let busy = false;
let hasChanges = false;
let saveWarning = '';
let saveConflict = false;
let lastSavedStep = null;
let lastTime;
let accumulated = 0;
let pendingDawn = null;
let lastUi = -Infinity;
let lastSummary;
let guideTarget;
let hoverCell;
let readArmed = false;
const MAP_MOUSE_HINT = '左键拖动平移 · 右键旋转 · 滚轮缩放';

function svg(name) {
  return `<svg aria-hidden="true"><use href="#icon-${name}"/></svg>`;
}

function formatMoney(amount) {
  return `${numberFormat.format(amount)} 元`;
}

function cityTime(step) {
  const steps = step + 720;
  const day = Math.floor(steps / STEPS_PER_DAY) + 1;
  const minute = Math.floor((steps % STEPS_PER_DAY) / 2);
  const hours = String(Math.floor(minute / 60)).padStart(2, '0');
  return { day, time: `${hours}:${String(minute % 60).padStart(2, '0')}` };
}

function notice(message) {
  clearTimeout(noticeTimer);
  elements.notice.textContent = message;
  elements.notice.hidden = !message;
  if (message) noticeTimer = setTimeout(() => { elements.notice.hidden = true; }, 4600);
}

function syncLetteringClock() {
  const active = Boolean(townUi?.editing || tool === 'billboard' || tool === 'landmark');
  if (active === (resumeAfterLettering !== null)) return;
  if (active) {
    resumeAfterLettering = speed;
    setSpeed(0);
  } else {
    const next = resumeAfterLettering;
    resumeAfterLettering = null;
    if (!busy && !document.hidden) setSpeed(next);
  }
  for (const button of document.querySelectorAll('[data-speed]')) button.disabled = active;
}

function setSpeed(next) {
  if (resumeAfterLettering !== null && next > 0) {
    resumeAfterLettering = next;
    return;
  }
  const changed = speed !== next;
  speed = next;
  if (changed && next > 0) accumulated = 0;
  lastTime = undefined;
  for (const button of document.querySelectorAll('[data-speed]')) {
    button.setAttribute('aria-pressed', String(Number(button.dataset.speed) === speed));
  }
  if (city) updateGuide(lastSummary ?? citySummary(city));
}

function setLayer(next, maintainTool = false, showSewage = false) {
  if (!maintainTool) pipeReturnLayer = null;
  underground = next;
  sewage = showSewage;
  for (const button of elements.layers.querySelectorAll('button')) {
    button.setAttribute('aria-pressed', String(button.dataset.layer === (sewage ? 'sewage' : underground ? 'underground' : 'surface')));
  }
  elements['pipe-legend'].hidden = !underground || sewage;
  elements['sewage-legend'].hidden = !sewage;
  if (!maintainTool && (BELOW_TOOLS.includes(tool) && !underground || !['inspect', 'demolish', ...BELOW_TOOLS, 'rescue'].includes(tool) && underground)) {
    setTool('inspect');
  } else if (command) {
    command.underground = underground;
  }
  scene.setView({ below: underground, grid: tool !== 'inspect', sewage });
  updatePreview();
  updateDetails();
}

function setTool(next) {
  const previous = tool;
  const restore = BELOW_TOOLS.includes(previous) && !BELOW_TOOLS.includes(next) ? pipeReturnLayer : null;
  if (BELOW_TOOLS.includes(next) && !BELOW_TOOLS.includes(previous)) pipeReturnLayer = { underground, sewage };
  if (!BELOW_TOOLS.includes(next)) pipeReturnLayer = null;
  tool = next;
  syncLetteringClock();
  toggleBuildMenu(false);
  const current = TOOL_BY_ID.get(tool);
  elements['build-button'].innerHTML = svg(current.icon ?? 'road') + `<span>${tool === 'inspect' ? '建造' : current.label}</span>`;
  elements['finish-tool'].hidden = tool === 'inspect';
  if (tool !== 'inspect' && city.guideHidden === false) toggleGuide(true);
  transitUi?.close();
  cancelBuild();
  for (const button of elements.tools.querySelectorAll('[data-tool]')) {
    button.setAttribute('aria-pressed', String(button.dataset.tool === tool));
  }
  viewport.classList.toggle('building', tool !== 'inspect');
  if (tool !== 'inspect') {
    trackedVehicle = null;
    selected = null;
    updateDetails();
  }
  if (BELOW_TOOLS.includes(tool)) setLayer(true, true);
  else if (restore && ['inspect', 'demolish', 'rescue'].includes(tool)) setLayer(restore.underground, true, restore.sewage);
  else if (!['inspect', 'demolish', 'rescue'].includes(tool)) setLayer(false, true);
  else scene.setView({ below: underground, grid: tool !== 'inspect', sewage });
  updatePreview();
}

function updatePreview() {
  if (!city || !scene) return;
  elements.preview.hidden = tool === 'inspect';
  elements.preview.classList.toggle('awaiting-cell', !command);
  preview = command ? previewBuild(city, command) : null;
  hoverPreview = !command && hoverCell && tool !== 'inspect' && tool !== 'demolish'
    ? previewBuild(city, createCommand(hoverCell))
    : null;
  scene.setHighlights(preview ?? hoverPreview, selectedPlace, preview ? !preview.ok : Boolean(hoverPreview && !hoverPreview.ok));
  const zoning = command && ['residential', 'commercial', 'industrial'].includes(tool);
  elements['zone-limit'].hidden = !zoning;
  const limit = elements['zone-limit-input'];
  if (!zoning || document.activeElement !== limit) limit.value = zoning ? (command.maxLots ?? '') : '';
  const lettering = command && ['billboard', 'landmark'].includes(tool);
  elements['street-lettering'].hidden = !lettering;
  if (lettering && document.activeElement !== elements['street-text']) elements['street-text'].value = command.plaque.text;
  if (tool === 'inspect') return;

  const current = TOOL_BY_ID.get(tool);
  const endpoint = command?.fixed === true;
  const span = SPAN_TOOLS.includes(tool);
  const measuring = span && command && (endpoint || command.end.x !== command.start.x || command.end.y !== command.start.y);
  const ready = Boolean(preview?.ok);
  const text = [];
  elements.preview.classList.toggle('invalid', Boolean(preview && !preview.ok && (endpoint || measuring || tool === 'pump')));
  elements['preview-title'].textContent = current.label;
  elements['preview-cost'].textContent = preview ? preview.cost < 0 ? `回收 ${formatMoney(-preview.cost)}` : formatMoney(preview.cost) : '';
  elements['cancel-build'].disabled = !command;
  elements['confirm-build'].disabled = !ready || (!endpoint && SPAN_TOOLS.includes(tool)) || busy;
  elements['confirm-build'].lastChild.textContent = preview?.requiresOccupiedConfirmation
    ? `确认迁出并拆除`
    : tool === 'demolish' ? '确认拆除' : tool === 'restriction' ? '确认货车规则' : '确认建造';

  if (!command) {
    text.push({
      tree: '点一格空地，选择树种后确认栽种。',
      billboard: '点一格空地，输入标语并选择牌面朝向。',
      landmark: '点一格空地放置城市灯塔，可在塔前的牌面写下城名。',
      road: '点选起点，再点选终点。拖动地图可寻找落点。',
      restriction: '点选道路两端。设置后穿行货车优先绕行，本街装卸仍可通行。',
      pipe: '点选起点和终点，水管可以铺在道路和建筑下方。',
      residential: '点选临街用地。再点一处或用鼠标框选，可一次划出多栋住宅。',
      commercial: '点选临街用地。再点一处或用鼠标框选，可扩大分区。',
      industrial: '点选临街用地。再点一处或用鼠标框选，可扩大分区。',
      pump: '点选泵站占地的西北角，再检查进水口和维护门。',
      demolish: '点选要拆除的地块，再确认拆除。道路和水管可选第二个落点。',
      rescue: '选择需要恢复道路或清水供应的现有建筑。',
      school: '点选占地西北角，学校为三格长、两格深，校门须临街。',
      park: '点选占地西北角，入口须临街。',
      funeral: '点选占地西北角，服务站为三格长、两格深，车道出口须临街。',
      treatment: '点选占地西北角。处理站要接通道路和需要处理的管网。',
    }[tool] ?? current.description);
  } else if (preview) {
    if (span && !endpoint) text.push('已选起点，点选终点锁定这段线路。');
    if (!preview.ok && (measuring || !span)) text.push(preview.reason);
    if (tool === 'restriction' && measuring && preview.ok) {
      text.push(`将${command.enabled ? '限制' : '恢复'} ${preview.changedCells.length} 格道路的货车穿行`);
      if (preview.advisory) text.push(preview.advisory);
      if (preview.impacts.trucks.length) text.push(`涉及在途货车 ${preview.impacts.trucks.length} 辆`);
    }
    if (measuring && tool !== 'restriction') {
      const length = preview.cells.length;
      const extra = preview.newCells?.length ?? 0;
      text.push(`中心线 ${Math.max(0, length - 1) * CELL_METERS} 米 · 施工 ${extra} 格${(['road', 'avenue'].includes(tool) || isBridge(tool)) && preview.ok ? ` · 最大纵坡 ${preview.maxSlope ?? 0}%` : ''}`);
      if (preview.gaps?.length) text.push(`附近道路缺口 ${preview.gaps.length} 格`);
      if (preview.connected === false) text.push('这段道路尚未接通城外公路。');
    }
    if (tool === 'signal' && preview.ok) text.push(preview.enabled ? '启用信号灯，东西与南北交替放行。' : '撤去信号控制，恢复入口轮流放行。');
    if (tool === 'demolish' && preview.collection === 'bridge') text.push('将整座高架连同引坡拆除，桥下原有道路保留。');
    if (tool === 'canal' && measuring && preview.ok) text.push(preview.watered ? '这段水渠会接通淡水湖。' : '暂为干渠，接通湖岸后引水。');
    if (preview.scenery && preview.ok) text.push(tool === 'tree' ? '确认后种下这棵树。' : '牌面限十二个字符，建成后仍可编辑。');
    if (preview.lots) {
      text.push(`可建 ${preview.buildableLots} 栋 · 已通路 ${preview.roadLots} 栋 · 开工补助每栋 ${formatMoney(preview.subsidy)}`);
      if (preview.maxLots != null) {
        const funded = Math.min(preview.buildableLots, preview.maxLots);
        text.push(`本批最多资助 ${funded} 栋，按当前补助合计 ${formatMoney(funded * preview.subsidy)}。`);
      }
      if (preview.conflicts.length > 0 && preview.ok) text.push(`已剔除 ${preview.conflicts.length} 格 · ${preview.conflicts[0].reason}`);
    }
    if (tool === 'pump' && preview.building && preview.ok) {
      const pipe = getWaterConnection(city, preview.building.entrance);
      text.push(pipe ? '接到现有管段后可供水 48 单位。' : '沿维护门侧接管后可供水 48 单位。');
    }
    if (tool === 'treatment' && preview.building && preview.ok) {
      const water = getWaterConnection(city, preview.building.entrance);
      text.push(water ? '已找到可接管网，处理能力 48 单位/小时。' : '入口两格内尚无管网，接管后可处理 48 单位/小时。');
    }
    if (tool === 'pump') {
      text.push(`进水面朝${DIRECTION_LABEL.get(OPPOSITE[command.direction])} · 维护门朝${DIRECTION_LABEL.get(command.direction)}`);
    }
    if (preview.businessLoss) {
      const { stock, employees, orders, reserved, shoppers, retained } = preview.businessLoss;
      text.push(`拆除将清理库存 ${stock} 件，${employees} 名员工将失去岗位。`);
      if (orders) text.push(`取消待收货订单 ${orders} 件，其中 ${reserved} 件已配车。`);
      if (shoppers) text.push(`${shoppers} 户的采购预留将取消。`);
      if (retained) text.push(`已装车的 ${retained} 件货物随车保留。`);
    }
    if (preview.removedCargo) text.push(`拆除将清理库存和关联运单中的 ${preview.removedCargo} 单位货物。`);
    if (preview.impacts?.lostRoad?.length) text.push(`${preview.impacts.lostRoad.length} 栋建筑将失去道路入口。`);
    if (preview.impacts?.lostWater?.length) text.push(`${preview.impacts.lostWater.length} 栋建筑将断供。`);
    if (preview.impacts?.dryPumps?.length) text.push(`${preview.impacts.dryPumps.length} 座泵站的进水口将失去淡水来源。`);
    if (preview.impacts?.interruptedLines?.length) {
      const names = preview.impacts.interruptedLines.map(line => `${TRANSIT_NAMES[line.mode ?? 'bus']} ${line.id} 号线`);
      text.push(`拆除后将中断：${names.join('、')}。`);
    }
    if (preview.impacts?.residents) text.push(`确认后 ${preview.impacts.residents} 位居民将迁出。`);
    if (tool === 'rescue' && preview.ok) text.push(`一次性救助承担 ${formatMoney(preview.nominalCost)}，恢复 ${preview.newCells.length} 格。`);
    if (preview.maintenanceDelta) {
      const delta = preview.maintenanceDelta;
      text.push(`每日维护 ${delta > 0 ? '增加' : '减少'} ${formatMoney(Math.abs(delta))}`);
    }
  }
  const message = text.filter(Boolean).join('\n');
  if (elements['preview-message'].textContent !== message) elements['preview-message'].textContent = message;
  updateOptions(current);
}

function updateOptions(current) {
  const choices = [];
  if (command && tool === 'demolish') {
    const options = demolitionLayers(city, command.start, underground);
    if (options.length > 1) for (const [id, name] of options) choices.push(['targetLayer', id, name]);
  } else if (command && tool === 'tree') {
    for (const [value, name] of Object.entries(TREE_NAMES)) choices.push(['species', value, name]);
  } else if (command && ['billboard', 'landmark'].includes(tool)) {
    for (const [direction, label] of DIRECTIONS) choices.push(['direction', direction, `面朝${label}`]);
    for (const [value, [label]] of Object.entries(SIGN_COLORS)) choices.push(['color', value, label]);
  } else if (command && current.size) {
    for (const [direction, label] of DIRECTIONS) choices.push(['direction', direction, `门朝${label}`]);
    const offset = command.entranceOffset ?? 0;
    choices.push(['entranceOffset', (offset + 1) % current.size, `门位 ${offset + 1}/${current.size}`]);
  } else if (command && SPAN_TOOLS.includes(tool)) {
    if (!isBridge(tool)) choices.push(['axis', 'x', '先横后纵'], ['axis', 'y', '先纵后横']);
    if (tool === 'restriction') choices.push(['enabled', true, '限制穿行'], ['enabled', false, '恢复穿行']);
  }
  const html = choices.map(([key, value, text]) => {
    const pressed = (key === 'color' ? command.plaque.color : command[key]) === value;
    return `<button type="button" data-option="${key}" data-value="${value}" aria-pressed="${pressed}">${text}</button>`;
  }).join('');
  if (html === activePreviewText) return;
  activePreviewText = html;
  elements['preview-options'].innerHTML = html;
}

function createCommand(start) {
  return {
    tool, start, end: start, axis: 'x', underground,
    targetLayer: tool === 'demolish' ? demolitionLayers(city, start, underground)[0]?.[0] : undefined,
    direction: tool === 'pump' || start.y < getOutsideEntry(city).y ? 'south' : 'north',
    enabled: tool === 'restriction' ? true : undefined,
    species: tool === 'tree' ? treeSpecies : undefined,
    plaque: ['billboard', 'landmark'].includes(tool) ? { text: tool === 'landmark' ? '沿海小镇' : '欢迎来到小镇', color: 'green' } : undefined,
    fixed: false,
  };
}

function chooseCell(cell) {
  if (tool === 'inspect') {
    selectCell(cell);
    return;
  }
  if (!cell || busy) return;
  const direct = TOOL_BY_ID.get(tool).facility || tool === 'rescue';
  if (!command || command.fixed || direct) {
    command = createCommand(cell);
    const removesLine = tool === 'demolish' && demolitionLayers(city, cell, underground).length > 0;
    command.fixed = direct || (tool === 'demolish' && !removesLine);
  } else {
    command.end = cell;
    command.fixed = true;
  }
  updatePreview();
}

function cancelBuild() {
  hoverCell = null;
  command = null;
  preview = null;
  updatePreview();
}

function commitBuild() {
  if (!command || busy || !preview?.ok || elements['confirm-build'].disabled) return;
  const result = applyBuild(city, { ...command, confirmOccupied: preview.requiresOccupiedConfirmation === true });
  if (!result.ok) {
    notice(result.reason);
    updatePreview();
    return;
  }
  discardDawn();
  synchronizeCity(city);
  scene.setCity(city);
  scene.stepVehicles();
  markDirty(true);
  notice(tool === 'demolish' ? '拆除完成' : tool === 'restriction' ? '货车规则已更新' : `已确认${TOOL_BY_ID.get(tool).label}`);
  if (result.scenery && result.scenery.type !== 'tree') {
    setTool('inspect');
    selectCell({ x: result.scenery.x, y: result.scenery.y });
  } else if (tool === 'rescue') setTool('inspect');
  else cancelBuild();
  refreshUi(performance.now(), true);
}

function selectCell(cell) {
  selected = cell;
  trackedVehicle = null;
  updateDetails();
}

function currentVehicle() {
  if (typeof trackedVehicle === 'string' && trackedVehicle.startsWith('car-')) {
    const family = city.simulation.families.find(family => `car-${family.id}` === trackedVehicle && family.state === 'resident');
    if (!family?.car?.position) return null;
    const driver = family.members.find(member => member.id === family.car.memberId);
    return { family, driver, position: driver?.position ?? family.car.position };
  }
  if (typeof trackedVehicle === 'string') return city.industry?.shipments.find(t => `cargo-${t.id}` === trackedVehicle);
  return city.simulation.trucks?.find(truck => truck.id === trackedVehicle);
}

function updateDetails() {
  if (!city || !scene) return;
  const vehicle = currentVehicle();
  if (trackedVehicle != null && !vehicle) {
    trackedVehicle = null;
    selected = null;
  }
  const cell = vehicle?.position ?? selected;
  elements.details.hidden = !cell;
  if (!cell) {
    townUi?.choose(null, underground);
    selectedPlace = null;
    scene.setHighlights(preview ?? hoverPreview, selectedPlace, Boolean((preview ?? hoverPreview)?.ok === false));
    return;
  }
  const { x, y } = cell;
  elements['details-location'].textContent = `${sewage ? '排污' : underground ? '地下' : '地图'}地块 · ${x}，${y}`;
  const data = vehicle ? {} : inspectCell(city, x, y);
  const lot = data.building ?? data.zone;
  elements['detail-sale'].hidden = Boolean(vehicle || !data.building || data.building.id !== city.simulation.firstSale?.storeId);
  townUi?.choose(vehicle ? null : data.building ?? data.scenery, underground);
  let title = data.building?.plaque?.text || data.title;
  let lines = vehicle ? [] : [...data.lines, ...simulationDetails(city, x, y)];
  if (underground && data.metro) {
    title = '地铁隧道';
    lines = [entranceOptions(city, cell).length ? '可以设地铁站，在线路面板选择站台和临街入口。' : '轨道区间，附近缺少地面街道。', ...lines];
  }
  if (underground && data.pipe && !lot && !data.metro) {
    title = '地下管道';
    lines = lines.filter(line => !line.includes('城外公路'));
  }
  if (sewage) {
    const district = getUtilityOverview(city).districts.find(item => item.cells.some(point => point.x === x && point.y === y));
    if (district) {
      title = lot ? title : '排污管网';
      lines.push(`实排 ${district.inflow.toFixed(1)} 单位/小时 · 积压 ${district.backlog.toFixed(1)} 单位`);
      lines.push(`基础处理 ${district.basicShare.toFixed(1)} · 站点处理 ${district.stationShare.toFixed(1)} 单位/小时`);
      if (district.warning) lines.unshift('本片区污水积压告警');
    }
  }
  if (data.building?.plaque?.text) lines.unshift(data.title);
  if (lot?.entrance) lines.push(`入口 (${lot.entrance.x}, ${lot.entrance.y}) · 朝${DIRECTION_LABEL.get(lot.direction)}`);
  elements['detail-car-home'].hidden = !vehicle?.family;
  elements['detail-car-target'].hidden = !vehicle?.driver?.trip;
  const cells = [cell];
  if (vehicle?.family) {
    const { family, driver } = vehicle;
    const home = city.buildings.find(building => building.id === family.buildingId);
    const destination = city.buildings.find(building => building.id === driver?.trip?.targetId);
    title = `第 ${family.id} 户的私家车`;
    lines = [`所属住址 · ${home?.address ?? '待定'}`];
    if (driver?.trip) {
      if (home?.entrance) cells.push(home.entrance);
      if (destination?.entrance) cells.push(destination.entrance);
      lines.push(`驾驶人 · 居民 ${driver.id}`, `出发地块 · （${driver.trip.origin.x}，${driver.trip.origin.y}）`, `目的地 · ${destination?.address ?? '城外'}`,
        driver.trip.waiting ? '正在等待道路恢复' : '行驶中');
    } else {
      const atCar = building => building?.roadCell?.x === x && building.roadCell.y === y;
      const parkedAt = atCar(home) ? home : city.buildings.find(atCar);
      lines.push(`已停放 · ${parkedAt?.address ?? '道路'}（${x}，${y}）`);
    }
  } else if (vehicle?.good) {
    const origin = city.buildings.find(b => b.id === vehicle.from);
    const dest = city.buildings.find(b => b.id === vehicle.to);
    title = `工业货车 ${vehicle.id}`;
    lines = [`${GOODS[vehicle.good]} ×${vehicle.quantity}`, `发货：${origin?.plaque?.text || origin?.address || '城外货站'}`,
      `目的地：${dest?.plaque?.text || dest?.address || '城外货站'}`, vehicle.trip.waiting ? '道路中断，货物随车等待' : '运输中'];
  } else if (vehicle) {
    const order = city.simulation.orders.find(order => order.id === vehicle.shipment?.orderId);
    const factory = city.buildings.find(item => item.id === vehicle.factoryId);
    const shop = city.buildings.find(item => item.id === order?.storeId);
    title = `货车 ${vehicle.id}`;
    lines = [
      vehicle.trip?.waiting ? '前方道路受阻，等待改道' : ({ delivery: '前往商店', return: '返回工厂', unload: '返回工厂卸货' }[vehicle.trip?.kind] ?? (vehicle.shipment ? '载货待命' : '等待装货')),
      `载货 ${vehicle.shipment?.quantity ?? 0} 件`,
      factory ? `发货 ${factory.plaque?.text ? factory.plaque.text + ' · ' : ''}${factory.address}` : '',
      shop ? `目的地 ${shop.plaque?.text ? shop.plaque.text + ' · ' : ''}${shop.address}` : '',
    ].filter(Boolean);
  }
  elements['details-title'].textContent = title;
  elements['detail-focus'].querySelector('span').textContent = lot?.entrance && !vehicle ? '定位入口' : '拉近查看';
  rescueMode = null;
  if (data.building && !vehicle) {
    for (const below of [false, true]) {
      if (previewBuild(city, { tool: 'rescue', start: cell, underground: below }).ok) {
        rescueMode = below ? 'pipe' : 'road';
        break;
      }
    }
  }
  elements['detail-rescue'].hidden = rescueMode === null;
  elements['detail-layer'].hidden = Boolean(vehicle);
  elements['detail-layer'].querySelector('span').textContent = underground ? '返回地面' : '查看管网';
  elements['detail-vehicle'].hidden = Boolean(vehicle || data.building?.type !== 'industrial' || !city.simulation.trucks.some(item => item.factoryId === data.building?.id));
  const uniqueLines = [...new Set(lines)];
  const oldLines = Array.from(elements['details-lines'].children, child => child.textContent);
  if (oldLines.join('\n') !== uniqueLines.join('\n')) {
    elements['details-lines'].replaceChildren(...uniqueLines.map(text => {
      const item = document.createElement('li');
      item.textContent = text;
      return item;
    }));
  }
  const roadTraffic = !underground && !vehicle ? getRoadTraffic(city, x, y) : null;
  const oldRoads = !underground && !vehicle ? getRoadHistory(city, x, y) : [];
  const trafficHtml = trafficReport(roadTraffic?.retiredDay === null ? roadTraffic : null, '道路日报与改造对照')
    + oldRoads.map((record) => trafficReport(record, `已拆道路 ${record.id}`)).join('');
  if (activeTrafficReport !== trafficHtml) {
    activeTrafficReport = trafficHtml;
    replaceTrafficReports(elements['traffic-reports'], trafficHtml);
  }

  if (lot && !vehicle) {
    cells.length = 0;
    for (let row = 0; row < lot.height; row++) {
      for (let column = 0; column < lot.width; column++) cells.push({ x: lot.x + column, y: lot.y + row });
    }
  }
  selectedPlace = { x, y, cells, vehicleId: vehicle ? trackedVehicle : null, label: vehicle ? title : (lot?.plaque?.text || lot?.address || title) };
  scene.setHighlights(preview ?? hoverPreview, selectedPlace, Boolean((preview ?? hoverPreview)?.ok === false));
}

function updateGuide(summary) {
  if (!city || busy && !scene) return;
  const hidden = city.guideHidden !== false;
  elements.guide.hidden = hidden;
  elements['show-guide'].hidden = !hidden;
  elements['show-guide'].setAttribute('aria-expanded', String(!hidden));

  const roads = getRoadConnections(city);
  const street = Object.values(city.roads).find(road => !road.external && roads.has(cellKey(road.x, road.y)));
  const homes = summary.households ? [] : city.zones.filter(zone => zone.complete && zone.type === 'residential' && roads.has(cellKey(zone.roadCell.x, zone.roadCell.y)));
  const wateredHome = homes.find(zone => getWaterConnection(city, zone.entrance)?.capacity);
  const home = wateredHome ?? homes[0];
  const pump = city.buildings.find(building => building.type === 'pump');
  let blockedZone;
  let needsRoad;
  if (summary.households && !summary.delivered) {
    for (const type of ['industrial', 'commercial']) {
      const zones = city.zones.filter(zone => zone.complete && zone.type === type);
      if (!zones.length) break;
      const connected = zones.filter(zone => roads.has(cellKey(zone.roadCell.x, zone.roadCell.y)));
      if (connected.some(zone => getWaterConnection(city, zone.entrance)?.capacity)) continue;
      blockedZone = connected[0] ?? zones[0];
      needsRoad = !connected.length;
      break;
    }
  }
  let title, message, action, focus, actionTool;
  if (!street) {
    title = '接通城外公路';
    message = '从西侧公路末端往东铺一条街，延伸到淡水湖的南岸。';
    action = '定位到公路末端';
    focus = getOutsideEntry(city);
    actionTool = 'road';
  } else if (!home && !summary.households) {
    title = '留出临街住宅';
    message = '沿已接通的街道留出两格见方的住宅用地，让房门朝向道路。';
    action = '预览临街住宅用地';
    actionTool = 'residential';
  } else if (!pump && !summary.households) {
    title = '在湖岸建泵站';
    message = '将道路接到淡水湖附近，留出两格见方的泵站用地。维护门临街，另一侧取水。';
    action = '查找临湖泵站用地';
    actionTool = 'pump';
  } else if (!wateredHome && !summary.households) {
    title = '沿街接入水管';
    message = `从泵站维护门前沿街铺管，接近住宅入口（${home.entrance.x}，${home.entrance.y}）两格以内。`;
    action = '定位到泵站接管点';
    focus = pump.roadCell;
    actionTool = 'pipe';
  } else if (!summary.households) {
    const rebuilding = city.simulation.families.some(family => family.arrivedStep != null);
    title = rebuilding ? '恢复小镇人口' : '等待第一户入住';
    message = rebuilding ? '保留一套接通城外且供水充足的住房。城外每天 06:00 登记新家庭，有劳动成员的家庭可率先迁入。' : speed ? '首批家庭正在办理入住。选中住宅地块可查看施工和入住进度。' : '道路、住宅用地和供水已齐。开启时间，等待住宅完工和首户搬入。';
    action = speed ? '查看住宅' : '开启 1× 时间';
    focus = home?.entrance;
  } else if (blockedZone) {
    const label = TOOL_BY_ID.get(blockedZone.type).label;
    title = `给${label}${needsRoad ? '接通道路' : '接入供水'}`;
    message = needsRoad ? '从门前把道路接回已通往城外的街道。' : '从泵站管网向这片用地延伸水管，覆盖入口后才能供水。';
    action = '定位到入口';
    focus = needsRoad ? blockedZone.roadCell : blockedZone.entrance;
    actionTool = needsRoad ? 'road' : 'pipe';
  } else if (!summary.delivered && !city.zones.some(zone => zone.type === 'industrial' && zone.complete)) {
    title = '为居民安排岗位';
    message = '在有供水的街道旁划出三格见方的工业区，让居民开始上班。';
    action = '预览临街工业用地';
    actionTool = 'industrial';
  } else if (!summary.delivered && !city.zones.some(zone => zone.type === 'commercial' && zone.complete)) {
    title = '开出第一家商店';
    message = '在有供水的街道旁划出两格见方的商业区，商店会向工厂订货。';
    action = '预览临街商业用地';
    actionTool = 'commercial';
  } else {
    title = summary.sold ? '继续经营小镇' : summary.delivered ? '等居民买下第一件商品' : '跟着第一批货到店';
    message = summary.hint;
    action = summary.focus ? '定位查看' : '';
    focus = summary.focus;
  }
  guideTarget = { focus, tool: actionTool, run: !speed && ['等待第一户入住', '恢复小镇人口'].includes(title) };
  elements['guide-heading'].textContent = title;
  elements['show-guide'].querySelector('span').textContent = title;
  elements['guide-description'].textContent = message;
  elements['guide-focus'].hidden = !(focus || actionTool || guideTarget.run);
  elements['guide-focus'].querySelector('span').textContent = action;
}

function toggleGuide(hidden) {
  city.guideHidden = hidden;
  if (pendingDawn) pendingDawn.city.guideHidden = hidden;
  markDirty(true);
  updateGuide(lastSummary ?? citySummary(city));
}

function refreshUi(now, force = false) {
  const { day, time } = cityTime(city.step);
  elements.money.textContent = formatMoney(city.money);
  elements.population.textContent = `${numberFormat.format(city.population)} 人`;
  elements.day.textContent = `第 ${day} 天`;
  elements.clock.textContent = time;
  elements.clock.dataset.step = String(city.step);
  if (!force && now - lastUi < 275) return;
  lastUi = now;
  lastSummary = citySummary(city);
  const net = lastSummary.days.at(-1)?.net;
  elements['net-stat'].hidden = net === undefined;
  if (net !== undefined) elements['previous-net'].textContent = `${net >= 0 ? '+' : '−'}${formatMoney(Math.abs(net))}`;
  updateGuide(lastSummary);
  const utility = getUtilityOverview(city);
  elements.layers.querySelector('[data-layer="sewage"]').hidden = !utility.unlocked;
  if (sewage) scene.setSewage(utility);
  updateFacilities();
  transitUi?.render();
  townUi?.refresh();
  updateDetails();
  if (elements['notice-dialog'].open) updateNotices();
  if (elements['ledger-dialog'].open) updateLedger();
  if (command && speed > 0) updatePreview();
}

function updateLedger() {
  const summary = lastSummary ?? citySummary(city);
  elements['ledger-sale'].hidden = city.simulation.firstSaleStep == null;
  elements['ledger-summary'].textContent = `余额 ${formatMoney(city.money)} · ${summary.households} 户入住 · ${summary.sold} 件本地商品已售出`;
  const utility = getUtilityOverview(city);
  const rows = [
    ...summary.ledger,
    ...(utility.unlocked ? [utility.active
      ? `排污量 ${utility.inflow.toFixed(1)} / 处理能力 ${utility.capacity} 单位/小时 · 积压 ${utility.backlog.toFixed(1)} 单位`
      : '排污处理已解锁，下一模拟日零点开始记录积压。'] : []),
    ...city.ledger.slice(-18).reverse().map(entry => {
      const { day, time } = cityTime(entry.step);
      return `第 ${day} 天 ${time} · ${entry.label} · ${entry.amount > 0 ? '+' : '−'}${formatMoney(Math.abs(entry.amount))}`;
    }),
  ];
  if (elements['ledger-lines'].textContent === rows.join('')) return;
  elements['ledger-lines'].replaceChildren(...rows.map(text => {
    const item = document.createElement('li');
    item.textContent = text;
    return item;
  }));
}

function updateSaveStatus() {
  const saved = lastSavedStep === null ? '还没有本地进度。' : (() => {
    const { day, time } = cityTime(lastSavedStep);
    return `上次保存于第 ${day} 天 ${time}。`;
  })();
  elements['save-status'].textContent = saveWarning ? `${saveWarning} ${saved}` : saved;
  elements['save-now'].disabled = busy || !store || saveConflict;
  elements['load-now'].disabled = busy || !store;
  elements['save-copy'].disabled = busy;
  elements['export-now'].disabled = busy;
  elements['import-file'].disabled = busy;
  elements['primary-city-link'].hidden = cityId === DEFAULT_CITY_ID;
}

function markDirty(autoSave = false) {
  hasChanges = true;
  readArmed = false;
  if (!autoSave || !store || busy || saveConflict) return;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => { void saveCity(); }, 450);
}

function afterSave(step) {
  lastSavedStep = step;
  saveWarning = '';
  saveConflict = false;
  updateSaveStatus();
}

function saveCity(show = false) {
  clearTimeout(saveTimer);
  if (!store || saveConflict) return Promise.resolve();
  const pending = savePending.then(async () => {
    if (busy && !show) return;
    const step = city.step;
    hasChanges = false;
    try {
      await store.save(city);
      afterSave(step);
      if (show) notice('城市进度已保存');
    } catch (error) {
      hasChanges = true;
      saveWarning = error.message ?? '未能保存城市进度。';
      saveConflict = ['conflict', 'newer-format', 'damaged', 'not-loaded'].includes(error.code);
      updateSaveStatus();
      notice(saveWarning);
      console.warn('City save failed', error);
    }
  });
  savePending = pending;
  return pending;
}

async function adoptCity(next, bindStore) {
  initializeSimulation(next);
  synchronizeCity(next);
  const status = elements['start-status'];
  try {
    const prepared = await scene.prepareMap(next, (message) => {
      status.hidden = false;
      status.querySelector('strong').textContent = message;
      status.querySelector('small').textContent = '正在准备地图';
    });
    bindStore?.();
    pendingDawn = null;
    if (resumeAfterLettering !== null) resumeAfterLettering = 0;
    townUi?.cancelEdit();
    pipeReturnLayer = null;
    city = next;
    trackedVehicle = null;
    selected = selectedPlace = null;
    hoverCell = null;
    activeTrafficReport = '';
    elements['traffic-reports'].replaceChildren();
    hasChanges = false;
    setSpeed(0);
    setTool('inspect');
    setLayer(false);
    scene.clearVehicles();
    scene.setCity(city);
    scene.stepVehicles();
    let renderWarning = '';
    if (prepared) {
      try {
        await scene.prewarm();
      } catch (error) {
        renderWarning = store && (bindStore || lastSavedStep !== null)
          ? '地图图形预热失败。刷新后可恢复已保存的城市。'
          : '地图图形预热失败，请刷新后再试。';
        console.warn('City scene prewarm failed', error);
      }
    }
    refreshUi(performance.now(), true);
    return renderWarning;
  } finally {
    status.hidden = true;
  }
}

function discardDawn() {
  if (!pendingDawn) return;
  pendingDawn = null;
  accumulated = Math.min(MAX_ACCUMULATED_MS, accumulated + STEP_MS);
}

async function loadCity() {
  if (!store || busy) return;
  if (hasChanges && !readArmed) {
    readArmed = true;
    elements['save-status'].textContent = '当前有未保存的进度。再次点击读取将回到上次存档。';
    setSpeed(0);
    return;
  }
  clearTimeout(saveTimer);
  setSpeed(0);
  busy = true;
  readArmed = false;
  updateSaveStatus();
  try {
    await savePending;
    const previous = await store.load();
    if (!previous) {
      saveWarning = '还没有可读取的存档。';
      return;
    }
    const renderWarning = await adoptCity(previous);
    afterSave(store.lastSavedStep ?? previous.step);
    if (store.recovered) saveWarning = '已恢复上一份完整存档。';
    notice(renderWarning || (store.recovered ? saveWarning : '已读取城市进度'));
    elements['save-dialog'].close();
  } catch (error) {
    saveWarning = error.message ?? '未能读取城市存档。';
    console.warn('City load failed', error);
  } finally {
    busy = false;
    updateSaveStatus();
  }
}

function createCityId() {
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  return 'city-' + [...bytes].map(byte => byte.toString(16).padStart(2, '0')).join('');
}

async function saveIndependentCity(file) {
  if (busy) return;
  clearTimeout(saveTimer);
  setSpeed(0);
  busy = true;
  updateSaveStatus();
  try {
    const next = file ? importCitySnapshot(JSON.parse(await file.text())) : city;
    await savePending;
    const nextId = createCityId();
    let nextStore;
    try {
      nextStore = await openCityStore(nextId);
      if (await nextStore.load()) throw new Error('副本名称已占用，请重试。');
      await nextStore.save(next);
    } catch (error) {
      const unavailable = ['unavailable', 'read-failed', 'no-space', 'write-failed'].includes(error.code)
        || ['SecurityError', 'InvalidStateError'].includes(error.name);
      if (!file || !unavailable) throw error;
      const warning = await adoptCity(next, () => {
        store = null;
        lastSavedStep = null;
        saveConflict = false;
      });
      hasChanges = true;
      saveWarning = '已在内存中打开快照。本地存储不可用，请导出快照保存后续进度。';
      notice([saveWarning, warning].filter(Boolean).join(' '));
      elements['save-dialog'].close();
      return;
    }
    const bindStore = () => {
      const url = new URL(location.href);
      url.searchParams.set('city', nextId);
      history.replaceState(null, '', url);
      store = nextStore;
      cityId = nextId;
    };
    let renderWarning = '';
    if (file) renderWarning = await adoptCity(next, bindStore);
    else bindStore();
    hasChanges = false;
    afterSave(next.step);
    notice(renderWarning || (file ? '独立小镇导入成功' : '已另存并打开城市副本'));
    elements['save-dialog'].close();
  } catch (error) {
    saveWarning = error instanceof SyntaxError ? '文件不是有效的城市快照 JSON。'
      : error.message ?? '未能创建城市副本。';
    console.warn('Independent city save failed', error);
  } finally {
    busy = false;
    updateSaveStatus();
  }
}

function downloadSnapshot() {
  try {
    const snapshot = exportCitySnapshot(city);
    const blob = new Blob([JSON.stringify(snapshot, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const download = document.createElement('a');
    download.href = url;
    download.download = `coastal-town-${city.step}.json`;
    download.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch (error) {
    saveWarning = error.message ?? '未能导出城市快照。';
    updateSaveStatus();
    console.warn('City export failed', error);
  }
}

function runFrame(now) {
  if (!city || !scene) return;
  const delta = Math.min(320, now - (lastTime ?? now));
  lastTime = now;
  if (speed && !document.hidden && !busy) {
    accumulated = Math.min(MAX_ACCUMULATED_MS, accumulated + delta * speed);
    const deadline = performance.now() + STEP_BUDGET_MS;
    let count = 0;
    let changed = false;
    while ((pendingDawn || accumulated >= STEP_MS) && (count === 0 || performance.now() < deadline)) {
      const previousDay = cityTime(city.step).day;
      const previousBuildings = city.buildings;
      const hasCompletion = previousBuildings.some(building => building.status === 'construction' && building.finishStep === city.step + 1);
      if (pendingDawn || (city.population >= 48 && (city.step + 1) % STEPS_PER_DAY === 0)) {
        if (!pendingDawn) {
          accumulated -= STEP_MS;
          // 在下一完整步可提交前，地图交互、暂停和存档继续使用当前城市。
          const { roads, pipes, ...state } = city;
          const next = { ...structuredClone(state), roads, pipes };
          pendingDawn = { city: next, work: advanceStepInSlices(next) };
        }
        let complete = false;
        while (performance.now() < deadline && !complete) complete = pendingDawn.work.next().done;
        if (!complete) break;
        city = pendingDawn.city;
        pendingDawn = null;
        scene.setCity(city, !changed && !hasCompletion && previousBuildings.length === city.buildings.length);
        changed = false;
      } else {
        accumulated -= STEP_MS;
        advanceStep(city);
        changed ||= hasCompletion || previousBuildings !== city.buildings;
      }
      count++;
      scene.stepVehicles();
      markDirty(cityTime(city.step).day !== previousDay);
    }
    if (changed) scene.setCity(city);
    if (count) refreshUi(now);
  }
  scene.draw(Math.min(1, accumulated / STEP_MS), speed > 0);
  const tier = { overview: '全城视角', district: '街区视角', near: '门牌视角' }[scene.tier];
  const ppm = scene.pixelsPerMeter;
  const unit = 10 ** Math.floor(Math.log10(96 / ppm));
  const meters = [5, 2, 1].find(n => n * unit * ppm <= 96) * unit;
  const description = `${tier} · ${meters >= 1000 ? meters / 1000 + ' 公里' : meters + ' 米'}`;
  const barWidth = Math.round(meters * ppm) + 'px';
  if (elements['scale-bar'].style.width !== barWidth) elements['scale-bar'].style.width = barWidth;
  if (elements['map-scale'].textContent !== description) elements['map-scale'].textContent = description;
  requestAnimationFrame(runFrame);
}

function attachMapControls() {
  let drag = null;

  function selectAt(event) {
    const cell = scene.cellAt(event.clientX, event.clientY);
    if (transitUi?.chooseCell(cell)) return;
    if (tool === 'inspect') {
      const vehicleId = scene.pickVehicle(event.clientX, event.clientY);
      if (vehicleId !== null) {
        trackedVehicle = vehicleId;
        selected = currentVehicle()?.position ?? null;
        updateDetails();
        return;
      }
    }
    chooseCell(cell);
  }

  viewport.addEventListener('pointerdown', event => {
    if (event.pointerType !== 'mouse' || drag || (event.button !== 0 && event.button !== 2)) return;
    event.preventDefault();
    viewport.focus({ preventScroll: true });
    viewport.setPointerCapture(event.pointerId);
    const item = TOOL_BY_ID.get(tool);
    drag = {
      id: event.pointerId, x: event.clientX, y: event.clientY, lastX: event.clientX, lastY: event.clientY,
      rotate: event.button === 2, stamp: event.button === 0 && !event.shiftKey && item.size && !item.facility,
      moved: false, previous: command && { ...command }, start: scene.cellAt(event.clientX, event.clientY),
    };
  });

  viewport.addEventListener('pointermove', event => {
    if (event.pointerType !== 'mouse') return;
    if (!drag) {
      const cell = scene.cellAt(event.clientX, event.clientY);
      if (cell?.x === hoverCell?.x && cell?.y === hoverCell?.y) return;
      hoverCell = cell;
      elements['map-position'].textContent = cell ? `地块 ${cell.x}，${cell.y}` : MAP_MOUSE_HINT;
      if (command && !command.fixed && SPAN_TOOLS.includes(tool) && cell) {
        command.end = cell;
        updatePreview();
      } else if (!command && tool !== 'inspect') updatePreview();
      return;
    }
    if (!drag.moved && Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 8) return;
    drag.moved = true;
    const dx = event.clientX - drag.lastX, dy = event.clientY - drag.lastY;
    drag.lastX = event.clientX;
    drag.lastY = event.clientY;
    viewport.classList.add('grabbing');
    if (drag.rotate) scene.rotate(dx);
    else if (drag.stamp && drag.start) {
      const endpoint = scene.cellAt(event.clientX, event.clientY);
      if (endpoint) {
        if (!command || command.fixed) command = createCommand(drag.start);
        command.end = endpoint;
        updatePreview();
      }
    } else scene.pan(dx, dy);
  });

  function release(event) {
    if (!drag || drag.id !== event.pointerId) return;
    const finished = drag;
    drag = null;
    viewport.classList.remove('grabbing');
    if (event.type !== 'pointerup') {
      if (finished.stamp && finished.moved) {
        command = finished.previous;
        updatePreview();
      }
    } else if (!finished.rotate) {
      if (!finished.moved) selectAt(event);
      else if (finished.stamp && command) {
        command.fixed = true;
        updatePreview();
      }
    }
  }

  viewport.addEventListener('pointerup', release);
  viewport.addEventListener('pointercancel', release);
  viewport.addEventListener('lostpointercapture', release);
  viewport.addEventListener('contextmenu', event => event.preventDefault());
  viewport.addEventListener('pointerleave', event => {
    if (event.pointerType !== 'mouse' || drag) return;
    hoverCell = null;
    elements['map-position'].textContent = MAP_MOUSE_HINT;
    if (!command && tool !== 'inspect') updatePreview();
  });
  viewport.addEventListener('wheel', event => {
    event.preventDefault();
    const delta = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 180 : 1);
    scene.zoom(Math.exp(Math.min(260, Math.max(-260, delta)) * 0.0021), event.clientX, event.clientY);
  }, { passive: false });
  viewport.addEventListener('keydown', event => {
    const keyboard = {
      ArrowLeft: () => scene.pan(40, 0), ArrowRight: () => scene.pan(-40, 0),
      ArrowUp: () => scene.pan(0, 40), ArrowDown: () => scene.pan(0, -40),
      '+': () => scene.zoom(0.78), '=': () => scene.zoom(0.78), '-': () => scene.zoom(1.28),
      Escape: () => { cancelBuild(); selectCell(null); }, Enter: commitBuild,
    };
    const action = keyboard[event.key];
    if (!action) return;
    event.preventDefault();
    action();
  });
}

function toggleFacilities(open) {
  if (open) toggleBuildMenu(false);
  elements['facility-options'].hidden = !open;
  elements['facility-button'].setAttribute('aria-expanded', String(open));
  if (open) updateFacilities();
}

function toggleBuildMenu(open) {
  elements.tools.hidden = !open;
  elements['build-button'].setAttribute('aria-expanded', String(open));
  if (open) toggleFacilities(false);
}

function updateFacilities() {
  if (elements['facility-options'].hidden) return;
  const unlocked = getUtilityOverview(city).unlocked;
  const transit = getTransitOverview(city).unlocked;
  const [name, , ids] = GROUPS[facilityCategory];
  const buttons = ids.map(id => {
    const item = TOOL_BY_ID.get(id);
    const [label, icon, description] = MENU_ACTIONS[id] ?? [item.label, item.icon, item.description];
    const price = CORRIDORS[id]?.price;
    const lock = id === 'treatment' && !unlocked ? '24 人解锁' :
      ['transit', 'rail-line', 'metro-line'].includes(id) && !transit ? '48 人解锁' : '';
    const tile = MODEL_TILES.indexOf(id === 'tree' && treeSpecies !== 'broadleaf' ? treeSpecies : id);
    const artwork = tile >= 0
      ? `<span class="model-sample" aria-hidden="true" style="background-position:${tile % 7 * 100 / 6}% ${Math.floor(tile / 7) * 50}%"></span>`
      : svg(icon);
    const detail = lock || [price ? price + ' 元/格' : '', description].filter(Boolean).join(' · ');
    return `<button type="button" data-facility="${id}"${item ? ' data-tool="' + id + '"' : ''}${lock ? ' disabled' : ''}>${artwork}<span>${label}</span>${detail ? '<small>' + detail + '</small>' : ''}</button>`;
  }).join('');
  const html = `<div class="module-heading"><button data-back type="button" aria-label="返回建造分类">‹ 分类</button><strong>${name}</strong></div>${buttons}`;
  if (elements['facility-options'].innerHTML !== html) elements['facility-options'].innerHTML = html;
}

function locateAt(focus, sewageLayer = false) {
  if (!focus) return;
  setTool('inspect');
  setLayer(sewageLayer, false, sewageLayer);
  selectCell(focus);
  scene.focus(focus.x, focus.y, 10);
}

function saleTime(step) {
  const { day, time } = cityTime(step);
  return `第 ${day} 天 ${time}`;
}

function openSale() {
  const { firstSale: sale, firstSaleStep, families } = city.simulation;
  if (firstSaleStep == null) return;
  const record = elements['sale-record'];
  record.replaceChildren();
  const time = document.createElement('p');
  time.textContent = `${saleTime(firstSaleStep)} · 售出 1 件日用品`;
  record.append(time);
  if (sale) {
    const factory = city.buildings.find(building => building.id === sale.factoryId);
    const family = families.find(item => item.id === sale.familyId);
    const home = city.buildings.find(building => building.id === family?.buildingId);
    const delivery = sale.deliveryStep == null ? '未记录送达时间' : `${saleTime(sale.deliveryStep)} 送达`;
    addPlace('供货工厂', sale.factoryAddress ?? '未记录供货来源', sale.factoryPosition ?? factory?.entrance);
    addPlace('收货商店', `${sale.storeAddress} · ${delivery}`, sale.storePosition);
    const address = sale.homeAddress ?? (home ? `现住 ${home.address}` : '未记录住址');
    addPlace(`买家 · 第 ${sale.familyId} 户`, `居民 ${sale.memberId} · ${address}`, sale.homePosition ?? home?.entrance);
  } else {
    const note = document.createElement('p');
    note.textContent = '这份存档仅记录了成交时间。';
    record.append(note);
  }
  elements['sale-dialog'].showModal();

  function addPlace(title, description, position) {
    const row = document.createElement('section');
    const name = document.createElement('strong');
    name.textContent = title;
    const detail = document.createElement('p');
    detail.textContent = description;
    row.append(name, detail);
    if (position) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'text-button';
      button.textContent = '地图定位';
      button.setAttribute('aria-label', `定位${title}`);
      button.addEventListener('click', () => {
        elements['sale-dialog'].close();
        for (const dialog of [elements['ledger-dialog'], elements['notice-dialog']]) {
          if (dialog.open) dialog.close();
        }
        locateAt(position);
      });
      row.append(button);
    }
    record.append(row);
  }
}

let lastNotices = '';

function updateNotices() {
  const summary = lastSummary ?? citySummary(city);
  const reports = [...(summary.complaints ?? []).map(message => ({ ...message, status: '待处理' })),
    ...(summary.resolved ?? []).map(message => ({ ...message, status: '已解除' }))];
  const sale = summary.firstSale;
  const activeReports = new Set((summary.complaints ?? []).map(report => report.id));
  const districts = getUtilityOverview(city).districts.filter(item => item.warning || activeReports.has(`sewage:${item.id}`));
  const saleStep = city.simulation.firstSaleStep;
  const fingerprint = JSON.stringify([reports, saleStep, sale, districts.map(item => [item.id, item.backlog.toFixed(1)])]);
  if (fingerprint === lastNotices) return;
  lastNotices = fingerprint;
  const list = elements['notice-lines'];
  const expanded = new Set([...list.querySelectorAll('details[open]')].map(item => item.dataset.report));
  list.replaceChildren();
  if (saleStep != null) {
    const entry = appendNotice('首笔本地零售', sale ? `${saleTime(saleStep)} · 第 ${sale.familyId} 户在${sale.storeAddress}购买 1 件日用品。` : saleTime(saleStep));
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'text-button';
    button.textContent = '查看成交记录';
    button.addEventListener('click', openSale);
    entry.append(button);
  }
  for (const report of reports) {
    const opened = cityTime(report.firstStep ?? city.step);
    const day = `第 ${opened.day} 天 ${opened.time}`;
    const done = report.resolvedStep != null ? cityTime(report.resolvedStep) : null;
    const date = done ? `${day}发现 · 第 ${done.day} 天 ${done.time}解除` : `${day}发现`;
    const sewageReport = report.kind === 'sewage';
    const district = !done && districts.find(item => report.id === `sewage:${item.id}`);
    const backlog = district ? ` · 积压 ${district.backlog.toFixed(1)} 单位` : '';
    const entry = appendNotice(report.status, `${report.text}${backlog} · ${date}`, report.focus, sewageReport);
    if (!report.affected?.length) continue;
    const households = document.createElement('details');
    households.dataset.report = `${report.id}/${report.raisedStep ?? report.firstStep}`;
    households.open = expanded.has(households.dataset.report);
    const label = document.createElement('summary');
    label.textContent = `受影响的 ${report.affected.length} 户`;
    households.append(label);
    entry.append(households);
    for (const affected of report.affected) {
      const focus = affected.position ?? city.buildings.find(building => building.id === affected.homeId)?.entrance;
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'text-button';
      button.textContent = `第 ${affected.familyId} 户 · ${affected.address}`;
      button.disabled = !focus;
      button.addEventListener('click', () => {
        elements['notice-dialog'].close();
        locateAt(focus);
      });
      households.append(button);
    }
  }
  for (const district of districts) {
    if (!activeReports.has(`sewage:${district.id}`)) {
      appendNotice('污水积压', `该片区积压 ${district.backlog.toFixed(1)} 单位。`, district.cells[0], true);
    }
  }
  if (!list.children.length) appendNotice('暂无公告', '小镇出现经营事项或完成首笔本地销售后，会在这里记录。');

  function appendNotice(title, text, focus, sewageLayer = false) {
    const entry = document.createElement('article');
    entry.className = 'notice-entry';
    const heading = document.createElement('h3');
    heading.textContent = title;
    const line = document.createElement('p');
    line.textContent = text;
    entry.append(heading, line);
    if (focus) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'text-button';
      button.innerHTML = svg('pin') + '定位';
      button.addEventListener('click', () => {
        elements['notice-dialog'].close();
        locateAt(focus, sewageLayer);
      });
      entry.append(button);
    }
    list.append(entry);
    return entry;
  }
}

function attachControls() {
  townUi = createTownUi({
    elements, scene, syncLetteringClock, getCity: () => city, locate: locateAt, buildSchool: () => setTool('school'),
    trackCargo(id) {
      const truck = city.industry?.shipments.find(t => t.id === id);
      if (!truck) return;
      locateAt(truck.position);
      trackedVehicle = `cargo-${id}`;
      updateDetails();
    },
    saveChange() {
      discardDawn();
      scene.setCity(city);
      markDirty(true);
      refreshUi(performance.now(), true);
    },
  });
  elements['street-text'].addEventListener('input', event => {
    if (!command?.plaque) return;
    command.plaque = { ...command.plaque, text: event.target.value.trim() };
    updatePreview();
  });
  transitUi = createTransitUi({
    elements, scene, getCity: () => city, notice, formatMoney, cityTime,
    beforeOpen(mode) {
      setTool('inspect');
      setLayer(mode === 'metro');
      selectCell(null);
    },
    showStation(station) { scene.focus(station.x, station.y, 17); },
    changeCity() {
      discardDawn();
      synchronizeCity(city);
      scene.setCity(city);
      scene.stepVehicles();
      markDirty(true);
      refreshUi(performance.now(), true);
    },
  });
  elements.tools.innerHTML = Object.entries(GROUPS).map(([id, [label, icon]]) =>
    `<button class="tool" type="button" data-group="${id}" aria-haspopup="true">${svg(icon)}${label}</button>`).join('') +
    `<button class="tool" data-tool="demolish" type="button">${svg('remove')}拆除</button>`;
  elements['build-button'].addEventListener('click', () => toggleBuildMenu(elements.tools.hidden));
  elements['finish-tool'].addEventListener('click', () => { setTool('inspect'); viewport.focus(); });
  elements['facility-button'].addEventListener('click', () => { facilityCategory = 'services'; toggleFacilities(elements['facility-options'].hidden); });
  elements['facility-options'].addEventListener('click', event => {
    if (event.target.closest('[data-back]')) {
      toggleBuildMenu(true);
      elements.tools.querySelector('[data-group="' + facilityCategory + '"]').focus();
      return;
    }
    const button = event.target.closest('[data-facility]');
    if (!button || button.disabled) return;
    toggleFacilities(false);
    const facility = button.dataset.facility;
    if (facility === 'industry-overview') townUi.openIndustry();
    else if (facility === 'education') townUi.openEducation();
    else if (facility === 'places') townUi.openPlaces();
    else if (['transit', 'rail-line', 'metro-line'].includes(facility)) transitUi.open({ transit: 'bus', 'rail-line': 'rail', 'metro-line': 'metro' }[facility]);
    else if (facility === 'notices') {
      updateNotices();
      elements['notice-dialog'].showModal();
    } else setTool(facility);
  });
  document.addEventListener('pointerdown', event => {
    if (!event.target.closest('.facilities')) toggleFacilities(false);
    if (!event.target.closest('.build-menu')) toggleBuildMenu(false);
  });
  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return;
    if (!elements.tools.hidden) {
      toggleBuildMenu(false);
      elements['build-button'].focus();
    } else if (!elements['facility-options'].hidden) {
      toggleFacilities(false);
      elements['facility-button'].focus();
    }
  });
  elements.tools.addEventListener('click', event => {
    const group = event.target.closest('[data-group]');
    if (group) {
      facilityCategory = group.dataset.group;
      toggleFacilities(true);
      elements['facility-options'].querySelector('[data-facility]:not(:disabled)')?.focus();
      return;
    }
    const button = event.target.closest('[data-tool]');
    if (button) {
      setTool(button.dataset.tool);
      viewport.focus({ preventScroll: true });
    }
  });
  elements.layers.addEventListener('click', event => {
    const button = event.target.closest('[data-layer]');
    if (button) setLayer(button.dataset.layer !== 'surface', false, button.dataset.layer === 'sewage');
  });
  elements['zone-limit-input'].addEventListener('input', event => {
    if (!command) return;
    const input = event.currentTarget;
    command.maxLots = input.value === '' && !input.validity.badInput ? undefined : input.valueAsNumber;
    updatePreview();
  });
  elements['preview-options'].addEventListener('click', event => {
    const button = event.target.closest('[data-option]');
    if (!button || !command) return;
    const key = button.dataset.option;
    if (key === 'species') treeSpecies = button.dataset.value;
    if (key === 'color') command.plaque = { ...command.plaque, color: button.dataset.value };
    else command[key] = key === 'entranceOffset' ? Number(button.dataset.value)
      : key === 'enabled' ? button.dataset.value === 'true' : button.dataset.value;
    updatePreview();
  });
  elements['confirm-build'].addEventListener('click', commitBuild);
  elements['cancel-build'].addEventListener('click', cancelBuild);
  elements['close-details'].addEventListener('click', () => selectCell(null));
  elements['detail-focus'].addEventListener('click', () => {
    const cell = currentVehicle()?.position ?? selected;
    if (!cell) return;
    const data = inspectCell(city, cell.x, cell.y);
    const target = !trackedVehicle ? (data.building ?? data.zone)?.entrance ?? cell : cell;
    scene.focus(target.x, target.y, 6);
  });
  elements['detail-car-home'].addEventListener('click', () => {
    const family = currentVehicle()?.family;
    if (family) locateAt(city.buildings.find(building => building.id === family.buildingId)?.entrance);
  });
  elements['detail-car-target'].addEventListener('click', () => {
    const trip = currentVehicle()?.driver?.trip;
    if (trip) locateAt(city.buildings.find(building => building.id === trip.targetId)?.entrance ?? trip.target);
  });
  elements['detail-rescue'].addEventListener('click', () => {
    if (!selected || !rescueMode) return;
    const cell = selected;
    const below = rescueMode === 'pipe';
    setTool('rescue');
    setLayer(below, true);
    chooseCell(cell);
  });
  elements['detail-layer'].addEventListener('click', () => setLayer(!underground));
  elements['detail-vehicle'].addEventListener('click', () => {
    if (!selected) return;
    const data = inspectCell(city, selected.x, selected.y);
    const truck = city.simulation.trucks.find(item => item.factoryId === data.building?.id);
    if (!truck?.position) {
      notice('货车尚待发车');
      return;
    }
    trackedVehicle = truck.id;
    scene.focus(truck.position.x, truck.position.y);
    updateDetails();
  });
  elements.north.addEventListener('click', () => scene.north());
  elements['zoom-in'].addEventListener('click', () => scene.zoom(0.78));
  elements['zoom-out'].addEventListener('click', () => scene.zoom(1.28));
  elements['reset-view'].addEventListener('click', () => scene.reset());
  elements['fit-view'].addEventListener('click', () => scene.fit());
  elements.minimap.addEventListener('click', event => {
    const rect = elements.minimap.getBoundingClientRect();
    const x = Math.floor((event.clientX - rect.left) / rect.width * 64);
    const y = Math.floor((event.clientY - rect.top) / rect.height * 64);
    scene.focus(x, y, scene.width);
  });
  for (const button of document.querySelectorAll('[data-speed]')) {
    button.addEventListener('click', () => { if (!busy && !document.hidden) setSpeed(Number(button.dataset.speed)); });
  }
  elements['detail-sale'].addEventListener('click', openSale);
  elements['ledger-sale'].addEventListener('click', openSale);
  elements['hide-guide'].addEventListener('click', () => toggleGuide(true));
  elements['show-guide'].addEventListener('click', () => toggleGuide(false));
  elements['guide-focus'].addEventListener('click', () => {
    if (guideTarget.run) {
      setSpeed(1);
      return;
    }
    const { focus, tool } = guideTarget;
    if (['residential', 'industrial', 'commercial', 'pump'].includes(tool)) {
      const site = findGuideSite(city, tool);
      if (!site) {
        notice(tool !== 'pump' ? '街边没有足够的平整空地。请延长道路，再查找用地。'
          : city.money < 1200 ? '建泵站需要 1,200 元。' : '请将道路修到淡水湖边，路与水之间留两格平地给泵站。');
        return;
      }
      setTool(tool);
      const { start } = site.command;
      scene.focus(start.x, start.y, 15);
      command = { ...createCommand(start), ...site.command, fixed: true };
      updatePreview();
      if (site.needsPipe) notice('用地已临街，开工前还需给入口接通供水。');
      return;
    }
    if (!focus) return;
    scene.focus(focus.x, focus.y, tool === 'road' || tool === 'pipe' ? 31 : 17);
    if (tool) setTool(tool);
    else {
      setTool('inspect');
      selectCell(focus);
    }
  });
  elements['ledger-button'].addEventListener('click', () => {
    updateLedger();
    elements['ledger-dialog'].showModal();
  });
  elements['save-button'].addEventListener('click', () => {
    readArmed = false;
    updateSaveStatus();
    elements['save-dialog'].showModal();
  });
  elements['save-now'].addEventListener('click', async () => {
    elements['save-now'].disabled = true;
    await saveCity(true);
    updateSaveStatus();
  });
  elements['load-now'].addEventListener('click', loadCity);
  elements['save-copy'].addEventListener('click', () => { void saveIndependentCity(); });
  elements['export-now'].addEventListener('click', downloadSnapshot);
  elements['import-file'].addEventListener('change', event => {
    const [file] = event.target.files;
    event.target.value = '';
    if (file) void saveIndependentCity(file);
  });
  elements['map-position'].textContent = MAP_MOUSE_HINT;
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) return;
    if (resumeAfterLettering !== null) resumeAfterLettering = 0;
    setSpeed(0);
    accumulated = 0;
    if (hasChanges) void saveCity();
  });
}

async function start() {
  let savedCity;
  try {
    store = await openCityStore(cityId);
    savedCity = await store.load();
    lastSavedStep = store.lastSavedStep ?? savedCity?.step ?? null;
    if (store.recovered) saveWarning = '已恢复上一份完整存档。';
  } catch (error) {
    saveWarning = error.message ?? '浏览器暂时无法访问城市存档。';
    saveConflict = ['conflict', 'newer-format', 'damaged', 'not-loaded'].includes(error.code);
    console.warn('City storage is unavailable', error);
  }
  try {
    scene = createTownScene(viewport, elements.minimap);
    const renderWarning = await adoptCity(savedCity ?? createCity());
    attachControls();
    attachMapControls();
    setTool('inspect');
    scene.draw(1, false);
    elements['start-status'].hidden = true;
    elements['map-navigation'].hidden = false;
    elements['map-overview'].hidden = false;
    elements['map-legend'].hidden = false;
    if (renderWarning || saveWarning) notice(renderWarning || saveWarning);
    requestAnimationFrame(runFrame);
  } catch (error) {
    elements['start-status'].hidden = false;
    elements['start-status'].querySelector('strong').textContent = '地图无法加载';
    elements['start-status'].querySelector('small').textContent = '请检查浏览器是否支持 WebGL 2，再刷新页面。';
    console.error('Unable to initialize town scene', error);
  }
}

void start();
