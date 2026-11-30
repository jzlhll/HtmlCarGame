import { applyBuild, cellKey, createCity, getOutsideEntry, getRoadConnections, getWaterConnection, inspectCell, previewBuild } from './world.js';
import { advanceStep, advanceStepInSlices, citySummary, initializeSimulation, simulationDetails, synchronizeCity } from './simulation.js';
import { exportCitySnapshot, importCitySnapshot, openCityStore } from './storage.js';
import { getUtilityOverview } from './utilities.js';
import { getTransitOverview } from './transit.js';
import { createTransitUi } from './transit-ui.js';
import { createTownScene } from './scene.js';
import { getRoadHistory, getRoadTraffic } from './traffic.js';
import { replaceTrafficReports, trafficReport } from './traffic-ui.js';

const TOOLS = [
  { id: 'inspect', label: '浏览', icon: 'pointer' },
  { id: 'road', label: '道路', icon: 'road' },
  { id: 'residential', label: '住宅区', icon: 'home', color: '#4e7e4f', size: 2 },
  { id: 'commercial', label: '商业区', icon: 'shop', color: '#3f7488', size: 2 },
  { id: 'industrial', label: '工业区', icon: 'factory', color: '#9a6438', size: 3 },
  { id: 'pump', label: '泵站', icon: 'pump', color: '#46787e', size: 2, facility: true },
  { id: 'pipe', label: '水管', icon: 'pipe', color: '#347890' },
  { id: 'demolish', label: '拆除', icon: 'remove', color: '#9c5343' },
];
const FACILITIES = [
  { id: 'school', label: '小学', icon: 'school', size: 3, facility: true, description: '为学龄儿童提供学位' },
  { id: 'park', label: '街区公园', icon: 'park', size: 2, facility: true, description: '服务可步行到访的家庭' },
  { id: 'funeral', label: '殡仪服务站', icon: 'service', size: 3, facility: true, description: '派车处理接运事项' },
  { id: 'treatment', label: '污水处理站', icon: 'tank', size: 2, facility: true, description: '处理所接管网的污水' },
  { id: 'restriction', label: '货车限穿', icon: 'truck', description: '设置街道的货车通行规则' },
];
const TOOL_BY_ID = new Map([...TOOLS, ...FACILITIES, { id: 'rescue', label: '市政救助' }].map(tool => [tool.id, tool]));
const SPAN_TOOLS = ['road', 'pipe', 'restriction'];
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
const DEFAULT_PUMP = { x: 42, y: 23 };
const numberFormat = new Intl.NumberFormat('zh-CN');
const elements = Object.fromEntries([...document.querySelectorAll('[id]')].map(element => [element.id, element]));
const viewport = elements.viewport;

let city;
let scene;
let transitUi;
let store;
let speed = 0;
let tool = 'inspect';
let underground = false;
let sewage = false;
let rescueMode = null;
let command = null;
let preview = null;
let selected = null;
let trackedTruck = null;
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
const touchInput = matchMedia('(any-pointer: coarse)');
function mapGestureHint() {
  return touchInput.matches ? '拖动平移 · 双指缩放' : '拖动平移 · 滚轮缩放';
}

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

function setSpeed(next) {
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
  underground = next;
  sewage = showSewage;
  for (const button of elements.layers.querySelectorAll('button')) {
    button.setAttribute('aria-pressed', String(button.dataset.layer === (sewage ? 'sewage' : underground ? 'underground' : 'surface')));
  }
  elements['pipe-legend'].hidden = !underground || sewage;
  elements['sewage-legend'].hidden = !sewage;
  if (!maintainTool && (tool === 'pipe' && !underground || !['inspect', 'demolish', 'pipe', 'rescue'].includes(tool) && underground)) {
    setTool('inspect');
  } else if (command) {
    command.underground = underground;
  }
  scene.setView({ below: underground, grid: tool !== 'inspect', sewage });
  updatePreview();
  updateDetails();
}

function setTool(next) {
  tool = next;
  transitUi?.close();
  cancelBuild();
  for (const button of elements.tools.querySelectorAll('button')) {
    button.setAttribute('aria-pressed', String(button.dataset.tool === tool));
  }
  viewport.classList.toggle('building', tool !== 'inspect');
  if (tool !== 'inspect') {
    trackedTruck = null;
    selected = null;
    updateDetails();
  }
  if (tool === 'pipe') setLayer(true, true);
  else if (!['inspect', 'demolish', 'rescue'].includes(tool)) setLayer(false, true);
  else scene.setView({ below: underground, grid: tool !== 'inspect', sewage });
  updatePreview();
}

function updatePreview() {
  if (!city || !scene) return;
  elements.preview.hidden = tool === 'inspect';
  preview = command ? previewBuild(city, command) : null;
  const ghost = !command && hoverCell && tool !== 'inspect' && tool !== 'demolish'
    ? previewBuild(city, createCommand(hoverCell))
    : null;
  scene.setHighlights(preview ?? ghost, selectedPlace, preview ? !preview.ok : Boolean(ghost && !ghost.ok));
  if (tool === 'inspect') return;

  const current = TOOL_BY_ID.get(tool);
  const endpoint = command?.fixed === true;
  const ready = Boolean(preview?.ok);
  const text = [];
  elements.preview.classList.toggle('invalid', Boolean(preview && !preview.ok && (endpoint || tool === 'pump')));
  elements['preview-title'].textContent = current.label;
  elements['preview-cost'].textContent = preview ? preview.cost < 0 ? `回收 ${formatMoney(-preview.cost)}` : formatMoney(preview.cost) : '';
  elements['cancel-build'].disabled = !command;
  elements['confirm-build'].disabled = !ready || (!endpoint && SPAN_TOOLS.includes(tool)) || busy;
  elements['confirm-build'].lastChild.textContent = preview?.requiresOccupiedConfirmation
    ? `确认迁出并拆除`
    : tool === 'demolish' ? '确认拆除' : tool === 'restriction' ? '确认货车规则' : '确认建造';

  if (!command) {
    text.push({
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
    }[tool]);
  } else if (preview) {
    if (SPAN_TOOLS.includes(tool) && !endpoint) text.push(tool === 'restriction' ? '已选起点，再点同一格或终点。' : '已选起点，点选终点后确认整段建设。');
    if (!preview.ok && (endpoint || !SPAN_TOOLS.includes(tool))) text.push(preview.reason);
    if (tool === 'restriction' && endpoint && preview.ok) {
      text.push(`将${command.enabled ? '限制' : '恢复'} ${preview.changedCells.length} 格道路的货车穿行`);
      if (preview.advisory) text.push(preview.advisory);
      if (preview.impacts.trucks.length) text.push(`涉及在途货车 ${preview.impacts.trucks.length} 辆`);
    }
    if (['road', 'pipe'].includes(tool) && endpoint) {
      const length = preview.cells.length;
      const extra = preview.newCells?.length ?? 0;
      text.push(`${length} 格 · 新建 ${extra} 格${tool === 'road' ? ` · 最大纵坡 ${preview.maxSlope ?? 0}%` : ''}`);
      if (preview.gaps?.length) text.push(`附近道路缺口 ${preview.gaps.length} 格`);
      if (preview.connected === false) text.push('这段道路尚未接通城外公路。');
    }
    if (preview.lots) {
      text.push(`可建 ${preview.buildableLots} 栋 · 已通路 ${preview.roadLots} 栋 · 开工补助每栋 ${formatMoney(preview.subsidy)}`);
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
    if (preview.impacts?.lostRoad?.length) text.push(`${preview.impacts.lostRoad.length} 栋建筑将失去道路入口。`);
    if (preview.impacts?.lostWater?.length) text.push(`${preview.impacts.lostWater.length} 栋建筑将断供。`);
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
  if (command && current.size) {
    for (const [direction, label] of DIRECTIONS) choices.push(['direction', direction, `门朝${label}`]);
    const offset = command.entranceOffset ?? 0;
    choices.push(['entranceOffset', (offset + 1) % current.size, `门位 ${offset + 1}/${current.size}`]);
  } else if (command && SPAN_TOOLS.includes(tool)) {
    choices.push(['axis', 'x', '先横后纵'], ['axis', 'y', '先纵后横']);
    if (tool === 'restriction') choices.push(['enabled', true, '限制穿行'], ['enabled', false, '恢复穿行']);
  }
  const html = choices.map(([key, value, text]) => {
    const pressed = command[key] === value;
    return `<button type="button" data-option="${key}" data-value="${value}" aria-pressed="${pressed}">${text}</button>`;
  }).join('');
  if (html === activePreviewText) return;
  activePreviewText = html;
  elements['preview-options'].innerHTML = html;
}

function createCommand(start) {
  return {
    tool, start, end: start, axis: 'x', underground,
    direction: tool === 'pump' || start.y < getOutsideEntry(city).y ? 'south' : 'north',
    enabled: tool === 'restriction' ? true : undefined,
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
    const removesLine = tool === 'demolish' && Boolean((underground ? city.pipes : city.roads)[cellKey(cell.x, cell.y)]);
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
  if (tool === 'rescue') setTool('inspect');
  else cancelBuild();
  refreshUi(performance.now(), true);
}

function selectCell(cell) {
  selected = cell;
  trackedTruck = null;
  updateDetails();
}

function currentTruck() {
  return city.simulation.trucks?.find(truck => truck.id === trackedTruck);
}

function updateDetails() {
  if (!city || !scene) return;
  const truck = currentTruck();
  const cell = truck?.position ?? selected;
  elements.details.hidden = !cell;
  if (!cell) {
    selectedPlace = null;
    scene.setHighlights(preview, selectedPlace, Boolean(preview && !preview.ok));
    return;
  }
  const { x, y } = cell;
  elements['details-location'].textContent = `${sewage ? '排污' : underground ? '地下' : '地图'}地块 · ${x}，${y}`;
  const data = inspectCell(city, x, y);
  const lot = data.building ?? data.zone;
  let title = data.title;
  let lines = [...data.lines, ...simulationDetails(city, x, y)];
  if (underground && data.pipe && !lot) {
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
  if (lot?.entrance) lines.push(`入口 (${lot.entrance.x}, ${lot.entrance.y}) · 朝${DIRECTION_LABEL.get(lot.direction)}`);
  if (truck) {
    const order = city.simulation.orders.find(order => order.id === truck.shipment?.orderId);
    const factory = city.buildings.find(item => item.id === truck.factoryId);
    const shop = city.buildings.find(item => item.id === order?.storeId);
    title = `货车 ${truck.id}`;
    lines = [
      truck.trip?.waiting ? '前方道路受阻，等待改道' : ({ delivery: '前往商店', return: '返回工厂', unload: '返回工厂卸货' }[truck.trip?.kind] ?? (truck.shipment ? '载货待命' : '等待装货')),
      `载货 ${truck.shipment?.quantity ?? 0} 件`,
      factory ? `发货 ${factory.address}` : '',
      shop ? `目的地 ${shop.address}` : '',
    ].filter(Boolean);
  }
  elements['details-title'].textContent = title;
  elements['detail-focus'].querySelector('span').textContent = lot?.entrance && !truck ? '定位入口' : '拉近查看';
  rescueMode = null;
  if (data.building && !truck) {
    for (const below of [false, true]) {
      if (previewBuild(city, { tool: 'rescue', start: cell, underground: below }).ok) {
        rescueMode = below ? 'pipe' : 'road';
        break;
      }
    }
  }
  elements['detail-rescue'].hidden = rescueMode === null;
  elements['detail-layer'].hidden = Boolean(truck);
  elements['detail-layer'].querySelector('span').textContent = underground ? '返回地面' : '查看管网';
  elements['detail-vehicle'].hidden = Boolean(truck || data.building?.type !== 'industrial' || !city.simulation.trucks.some(truck => truck.factoryId === data.building?.id));
  const uniqueLines = [...new Set(lines)];
  const oldLines = Array.from(elements['details-lines'].children, child => child.textContent);
  if (oldLines.join('\n') !== uniqueLines.join('\n')) {
    elements['details-lines'].replaceChildren(...uniqueLines.map(text => {
      const item = document.createElement('li');
      item.textContent = text;
      return item;
    }));
  }
  const roadTraffic = !underground && !truck ? getRoadTraffic(city, x, y) : null;
  const oldRoads = !underground && !truck ? getRoadHistory(city, x, y) : [];
  const trafficHtml = trafficReport(roadTraffic?.retiredDay === null ? roadTraffic : null, '道路日报与改造对照')
    + oldRoads.map((record) => trafficReport(record, `已拆道路 ${record.id}`)).join('');
  if (activeTrafficReport !== trafficHtml) {
    activeTrafficReport = trafficHtml;
    replaceTrafficReports(elements['traffic-reports'], trafficHtml);
  }

  const cells = [cell];
  if (lot && !truck) {
    cells.length = 0;
    for (let row = 0; row < lot.height; row++) {
      for (let column = 0; column < lot.width; column++) cells.push({ x: lot.x + column, y: lot.y + row });
    }
  }
  selectedPlace = { x, y, cells, vehicleId: truck?.id, label: truck ? title : lot?.address ?? title };
  scene.setHighlights(preview, selectedPlace, Boolean(preview && !preview.ok));
}

function updateGuide(summary) {
  if (!city || busy && !scene) return;
  const hidden = city.guideHidden === true;
  elements.guide.hidden = hidden;
  elements['show-guide'].hidden = !hidden;

  const roads = getRoadConnections(city);
  const street = Object.values(city.roads).find(road => !road.external && roads.has(cellKey(road.x, road.y)));
  const home = city.zones.find(zone => zone.complete && zone.type === 'residential' && roads.has(cellKey(zone.roadCell.x, zone.roadCell.y)));
  const pump = city.buildings.find(building => building.type === 'pump');
  const wateredHome = home && getWaterConnection(city, home.entrance)?.capacity;
  let title, message, action, focus, actionTool;
  if (!street) {
    title = '接通城外公路';
    message = '从西侧公路末端往东铺一条街，延伸到淡水湖的南岸。';
    action = '定位到公路末端';
    focus = getOutsideEntry(city);
    actionTool = 'road';
  } else if (!home && !summary.households) {
    title = '留出临街住宅';
    message = '在新街北侧选一块两格见方的用地，让房门朝南接到街上。';
    action = '定位到第一片住宅用地';
    focus = { x: Math.min(street.x + 2, 53), y: street.y - 2 };
    actionTool = 'residential';
  } else if (!pump && !summary.households) {
    title = '在湖岸建泵站';
    message = '选湖南岸贴着水的地块，进水口朝北，维护门朝南接到街上。';
    action = '定位到湖南岸';
    focus = DEFAULT_PUMP;
    actionTool = 'pump';
  } else if (!wateredHome && !summary.households) {
    title = '沿街接入水管';
    message = '从泵站维护门前沿街铺管，淡水能覆盖到两格以内的住宅入口。';
    action = '定位到泵站接管点';
    focus = pump?.roadCell ?? DEFAULT_PUMP;
    actionTool = 'pipe';
  } else if (!summary.households) {
    title = '等待第一户入住';
    message = speed ? '首批家庭正在办理入住。选中住宅地块可查看施工和入住进度。' : '道路、住宅用地和供水已齐。开启时间，等待住宅完工和首户搬入。';
    action = speed ? '查看住宅' : '开启 1× 时间';
    focus = home?.entrance;
  } else if (!city.zones.some(zone => zone.type === 'industrial' && zone.complete) && !summary.delivered) {
    title = '为居民安排岗位';
    message = '在有供水的街道旁划出三格见方的工业区，让居民开始上班。';
    action = '定位到工业用地';
    focus = { x: 38, y: 26 };
    actionTool = 'industrial';
  } else if (!city.zones.some(zone => zone.type === 'commercial' && zone.complete) && !summary.delivered) {
    title = '开出第一家商店';
    message = '在有供水的街道旁划出两格见方的商业区，商店会向工厂订货。';
    action = '定位到商业用地';
    focus = { x: 34, y: 26 };
    actionTool = 'commercial';
  } else {
    title = summary.sold ? '继续经营小镇' : summary.delivered ? '等居民买下第一件商品' : '跟着第一批货到店';
    message = summary.hint;
    action = summary.focus ? '定位查看' : '';
    focus = summary.focus;
  }
  guideTarget = { focus, tool: actionTool, run: !speed && title === '等待第一户入住' };
  elements['guide-heading'].textContent = title;
  elements['guide-description'].textContent = message;
  elements['guide-focus'].hidden = !(focus || guideTarget.run);
  elements['guide-focus'].querySelector('span').textContent = action;
}

function refreshUi(now, force = false) {
  const { day, time } = cityTime(city.step);
  elements.money.textContent = formatMoney(city.money);
  elements.population.textContent = `${numberFormat.format(city.population)} 人`;
  elements.day.textContent = `第 ${day} 天`;
  elements.clock.textContent = time;
  elements.clock.dataset.step = String(city.step);
  const cameraTier = { overview: '全城视角', district: '街区视角', near: '门牌视角' }[scene.tier];
  elements['map-scale'].textContent = `${sewage ? '排污 · ' : underground ? '地下 · ' : ''}${cameraTier}`;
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
  updateDetails();
  if (elements['notice-dialog'].open) updateNotices();
  if (elements['ledger-dialog'].open) updateLedger();
  if (queuedPreviewState()) updatePreview();
}

function queuedPreviewState() {
  return Boolean(command && speed > 0);
}

function updateLedger() {
  const summary = lastSummary ?? citySummary(city);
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
    city = next;
    trackedTruck = null;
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
        renderWarning = bindStore || lastSavedStep !== null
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
    const nextStore = await openCityStore(nextId);
    if (await nextStore.load()) throw new Error('副本名称已占用，请重试。');
    await nextStore.save(next);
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
  const description = `${sewage ? '排污 · ' : underground ? '地下 · ' : ''}${tier}`;
  if (elements['map-scale'].textContent !== description) elements['map-scale'].textContent = description;
  requestAnimationFrame(runFrame);
}

function attachMapGestures() {
  const pointers = new Map();
  let multi = false;
  let drag = null;

  function selectAt(event) {
    const cell = scene.cellAt(event.clientX, event.clientY);
    if (transitUi?.chooseCell(cell)) return;
    if (tool === 'inspect') {
      const truck = scene.pickVehicle(event.clientX, event.clientY);
      if (truck !== null) {
        trackedTruck = truck;
        selected = currentTruck()?.position ?? null;
        updateDetails();
        return;
      }
    }
    chooseCell(cell);
  }

  function metrics() {
    const [a, b] = pointers.values();
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, distance: Math.hypot(a.x - b.x, a.y - b.y) };
  }

  viewport.addEventListener('pointerdown', event => {
    if (event.button !== 0 && event.button !== 2) return;
    event.preventDefault();
    if (event.pointerType === 'mouse') viewport.focus({ preventScroll: true });
    viewport.setPointerCapture(event.pointerId);
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (pointers.size > 1) {
      multi = true;
      drag = null;
      cancelBuild();
      return;
    }
    drag = {
      x: event.clientX, y: event.clientY, time: performance.now(), moved: false,
      rotate: event.button === 2,
      stamp: event.pointerType === 'mouse' && !event.shiftKey && Boolean(TOOL_BY_ID.get(tool).size) && !TOOL_BY_ID.get(tool).facility,
      start: scene.cellAt(event.clientX, event.clientY),
    };
  });

  viewport.addEventListener('pointermove', event => {
    const pointer = pointers.get(event.pointerId);
    if (!pointer) {
      if (event.pointerType === 'mouse') {
        const cell = scene.cellAt(event.clientX, event.clientY);
        if (cell?.x !== hoverCell?.x || cell?.y !== hoverCell?.y) {
          hoverCell = cell;
          const coords = cell ? `地块 ${cell.x}，${cell.y}` : mapGestureHint();
          elements['map-position'].textContent = coords;
          if (!command && tool !== 'inspect') updatePreview();
        }
      }
      return;
    }
    const before = multi && pointers.size === 2 ? metrics() : null;
    const dx = event.clientX - pointer.x;
    const dy = event.clientY - pointer.y;
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (multi) {
      if (before) {
        const after = metrics();
        scene.pan(after.x - before.x, after.y - before.y);
        if (after.distance > 0 && before.distance > 0) scene.zoom(before.distance / after.distance, after.x, after.y);
      }
      return;
    }
    if (!drag) return;
    if (!drag.moved && Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 8) return;
    drag.moved = true;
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
    if (!pointers.has(event.pointerId)) return;
    pointers.delete(event.pointerId);
    if (event.type !== 'pointerup') {
      multi = true;
      cancelBuild();
    }
    if (!multi && drag && !drag.rotate) {
      if (!drag.moved && performance.now() - drag.time < 250) selectAt(event);
      else if (drag.moved && drag.stamp && command) {
        command.fixed = true;
        updatePreview();
      }
    }
    if (!pointers.size) {
      multi = false;
      drag = null;
      viewport.classList.remove('grabbing');
    }
  }

  viewport.addEventListener('pointerup', release);
  viewport.addEventListener('pointercancel', release);
  viewport.addEventListener('lostpointercapture', release);
  viewport.addEventListener('contextmenu', event => event.preventDefault());
  viewport.addEventListener('pointerleave', () => {
    if (pointers.size) return;
    hoverCell = null;
    elements['map-position'].textContent = mapGestureHint();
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
  elements['facility-options'].hidden = !open;
  elements['facility-button'].setAttribute('aria-expanded', String(open));
  if (open) updateFacilities();
}

function updateFacilities() {
  if (elements['facility-options'].hidden) return;
  const unlocked = getUtilityOverview(city).unlocked;
  const transit = getTransitOverview(city).unlocked;
  const html = FACILITIES.map(facility => {
    const disabled = facility.id === 'treatment' && !unlocked;
    return `<button data-facility="${facility.id}" type="button"${disabled ? ' disabled' : ''}>${svg(facility.icon)}<span>${facility.label}</span><small>${disabled ? '24 人解锁' : facility.description}</small></button>`;
  }).join('') + `<button data-facility="transit" type="button"${transit ? '' : ' disabled'}>${svg('bus')}<span>街区公交</span><small>${transit ? '管理线路、站点与班次' : '48 人解锁'}</small></button>
    <button data-facility="notices" type="button">${svg('book')}<span>市政公告</span><small>查阅经营进度和处理记录</small></button>`;
  if (elements['facility-options'].innerHTML !== html) elements['facility-options'].innerHTML = html;
}

function locateAt(focus) {
  if (!focus) return;
  setTool('inspect');
  setLayer(false);
  selectCell(focus);
  scene.focus(focus.x, focus.y, 18);
}

let lastNotices = '';

function updateNotices() {
  const summary = lastSummary ?? citySummary(city);
  const reports = [...(summary.complaints ?? []).map(message => ({ ...message, status: '待处理' })),
    ...(summary.resolved ?? []).map(message => ({ ...message, status: '已解除' }))];
  const sale = summary.firstSale;
  const districts = getUtilityOverview(city).districts.filter(item => item.warning);
  const fingerprint = JSON.stringify([reports, sale, districts.map(item => [item.id, item.backlog.toFixed(1)])]);
  if (fingerprint === lastNotices) return;
  lastNotices = fingerprint;
  const list = elements['notice-lines'];
  list.replaceChildren();
  if (sale) {
    const { day, time } = cityTime(sale.saleStep);
    const delivery = cityTime(sale.deliveryStep);
    appendNotice('首笔本地零售', `第 ${day} 天 ${time} · 第 ${sale.familyId} 户购买 1 件商品，${sale.factoryAddress}于第 ${delivery.day} 天 ${delivery.time}送达${sale.storeAddress}。`, sale.storePosition);
  }
  for (const report of reports) {
    const opened = cityTime(report.firstStep ?? city.step);
    const day = `第 ${opened.day} 天 ${opened.time}`;
    const done = report.resolvedStep != null ? cityTime(report.resolvedStep) : null;
    const date = done ? `${day}发现 · 第 ${done.day} 天 ${done.time}解除` : `${day}发现`;
    appendNotice(report.status, `${report.text} · ${date}`, report.focus);
  }
  for (const district of districts) {
    appendNotice('污水积压', `该片区积压 ${district.backlog.toFixed(1)} 单位。`, district.cells[0]);
  }
  if (!list.children.length) appendNotice('暂无公告', '小镇出现经营事项或完成首笔本地销售后，会在这里记录。');

  function appendNotice(title, text, focus) {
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
        locateAt(focus);
      });
      entry.append(button);
    }
    list.append(entry);
  }
}

function attachControls() {
  transitUi = createTransitUi({
    elements, scene, getCity: () => city, notice, formatMoney, cityTime,
    beforeOpen() {
      setTool('inspect');
      setLayer(false);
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
  elements.tools.innerHTML = TOOLS.map(tool => `<button class="tool" data-tool="${tool.id}" aria-pressed="false" type="button"${tool.color ? ` style="--tool-color:${tool.color}"` : ''}>${svg(tool.icon)}${tool.label}</button>`).join('');
  elements['facility-button'].addEventListener('click', () => toggleFacilities(elements['facility-options'].hidden));
  elements['facility-options'].addEventListener('click', event => {
    const button = event.target.closest('[data-facility]');
    if (!button || button.disabled) return;
    toggleFacilities(false);
    const facility = button.dataset.facility;
    if (facility === 'transit') transitUi.open();
    else if (facility === 'notices') {
      updateNotices();
      elements['notice-dialog'].showModal();
    } else setTool(facility);
  });
  document.addEventListener('pointerdown', event => {
    if (!event.target.closest('.facilities')) toggleFacilities(false);
  });
  elements.tools.addEventListener('click', event => {
    const button = event.target.closest('[data-tool]');
    if (button) setTool(button.dataset.tool);
  });
  elements.layers.addEventListener('click', event => {
    const button = event.target.closest('[data-layer]');
    if (button) setLayer(button.dataset.layer !== 'surface', false, button.dataset.layer === 'sewage');
  });
  elements['preview-options'].addEventListener('click', event => {
    const button = event.target.closest('[data-option]');
    if (!button || !command) return;
    const key = button.dataset.option;
    command[key] = key === 'entranceOffset' ? Number(button.dataset.value)
      : key === 'enabled' ? button.dataset.value === 'true' : button.dataset.value;
    updatePreview();
  });
  elements['confirm-build'].addEventListener('click', commitBuild);
  elements['cancel-build'].addEventListener('click', cancelBuild);
  elements['close-details'].addEventListener('click', () => selectCell(null));
  elements['detail-focus'].addEventListener('click', () => {
    const cell = currentTruck()?.position ?? selected;
    if (!cell) return;
    const data = inspectCell(city, cell.x, cell.y);
    const target = !trackedTruck ? (data.building ?? data.zone)?.entrance ?? cell : cell;
    scene.focus(target.x, target.y, 12);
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
    trackedTruck = truck.id;
    scene.focus(truck.position.x, truck.position.y);
    updateDetails();
  });
  elements.north.addEventListener('click', () => scene.north());
  elements['zoom-in'].addEventListener('click', () => scene.zoom(0.78));
  elements['zoom-out'].addEventListener('click', () => scene.zoom(1.28));
  elements['reset-view'].addEventListener('click', () => scene.reset());
  elements.minimap.addEventListener('click', event => {
    const rect = elements.minimap.getBoundingClientRect();
    const x = Math.floor((event.clientX - rect.left) / rect.width * 64);
    const y = Math.floor((event.clientY - rect.top) / rect.height * 64);
    scene.focus(x, y, scene.width);
  });
  for (const button of document.querySelectorAll('[data-speed]')) {
    button.addEventListener('click', () => { if (!busy && !document.hidden) setSpeed(Number(button.dataset.speed)); });
  }
  function toggleGuide(hidden) {
    city.guideHidden = hidden;
    if (pendingDawn) pendingDawn.city.guideHidden = hidden;
    markDirty(true);
    updateGuide(lastSummary);
  }
  elements['hide-guide'].addEventListener('click', () => toggleGuide(true));
  elements['show-guide'].addEventListener('click', () => toggleGuide(false));
  elements['guide-focus'].addEventListener('click', () => {
    if (guideTarget.run) {
      setSpeed(1);
      return;
    }
    const { focus, tool } = guideTarget;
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
  const updateGestureHint = () => { elements['map-position'].textContent = mapGestureHint(); };
  updateGestureHint();
  touchInput.addEventListener('change', updateGestureHint);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) return;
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
    attachMapGestures();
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
