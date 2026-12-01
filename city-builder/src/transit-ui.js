import { getRoadRoute } from './world.js';
import { applyTransit, getTransitOverview, planTransit, previewTransit, TRANSIT_NAMES } from './transit.js';
import { entranceOptions, inspectTransitRoute, planStation, railMode, stationEntrance, stationIssue } from './transit-routes.js';
import { WORK_START } from './simulation.js';
import { getLineTraffic, getRemovedLines } from './traffic.js';
import { replaceTrafficReports, trafficReport } from './traffic-ui.js';

const STATUSES = { operating: '运营中', suspended: '线路中断', stopping: '正在疏散', stopped: '已停运' };
const ACTIONS = { purchase: '购置线路', edit: '改设站点', stop: '停止发车', resume: '恢复运营', remove: '移除线路' };

export function createTransitUi({
  elements, scene, getCity, beforeOpen, changeCity, notice, formatMoney, cityTime, showStation,
}) {
  const panel = elements['transit-panel'];
  const content = elements['transit-body'];
  let mode = 'bus';
  let lineId = null;
  let stationId = null;
  let draft = null;
  let lastContent = '';
  let lastRoute = null;
  let commuteForecast = null;

  function selectedLine(overview) {
    return overview.lines.find(line => line.id === lineId);
  }

  function lineStations(line, overview) {
    const ids = line?.pendingStopIds ?? line?.stopIds ?? [];
    return ids.map(id => overview.stations.find(station => station.id === id)).filter(Boolean);
  }

  function showRoute(city, stops) {
    const key = mode + '|' + stops.map(p => [p.x, p.y, p.entrance?.x, p.entrance?.y].join(',')).join('|');
    const tracks = mode === 'metro' ? city.metros : mode === 'rail' ? city.rails : null;
    if (lastRoute?.key === key && lastRoute.roads === city.roads && lastRoute.tracks === tracks) return lastRoute.issues;
    const { cells, issues } = inspectTransitRoute(city, stops, mode);
    lastRoute = { key, roads: city.roads, tracks, issues };
    const markStops = points => points.flatMap(p => railMode(mode) && p.entrance ? [p, p.entrance] : [p]);
    scene.setTransitRoute(cells, markStops(stops), markStops(issues.flatMap(issue => issue.stops)), mode);
    return issues;
  }

  function formatStep(step) {
    if (step == null) return '暂未安排';
    const { day, time } = cityTime(step);
    return `第 ${day} 天 ${time}`;
  }

  function stationRows(stations, overview) {
    if (!stations.length) return '';
    return `<ol class="transit-stops">${stations.map((station, index) => {
      const { id, x, y } = station;
      const entry = stationEntrance(station, mode);
      const waiting = overview.passengers.filter(passenger => passenger.phase === 'waiting' && passenger.plan?.fromStopId === id).length;
      const reorder = draft?.stops && stations.length > 1 ? [
        [index - 1, '前移'], [index + 1, '后移'],
      ].map(([to, label]) => `<button class="text-button" type="button" data-from="${index}" data-to="${to}" aria-label="第 ${index + 1} 站${label}"${to < 0 || to >= stations.length ? ' disabled' : ''}>${label}</button>`).join('') : '';
      const entryLabel = railMode(mode) ? ` · 入口 (${entry.x}，${entry.y})` : '';
      const switchEntrance = railMode(mode) && draft?.stops && !id && entranceOptions(getCity(), station).length > 1
        ? `<button class="text-button" type="button" data-entrance="${index}">换入口</button>` : '';
      return `<li><button class="text-button" type="button" data-station="${id ?? ''}" data-stop="${index}">${index + 1} 站 · (${x}，${y})${entryLabel}${id ? ` · 候车 ${waiting} 人` : ' · 新站'}</button>${switchEntrance}${reorder}</li>`;
    }).join('')}</ol>`;
  }

  function describeCommutes(city, stops) {
    const key = [mode, draft.action, draft.lineId, Math.floor(city.step / 120), ...stops.map(stop => { const p = stationEntrance(stop, mode); return [stop.x, stop.y, p.x, p.y].join(','); })].join('|');
    if (commuteForecast?.key === key) return commuteForecast.html;
    // 试排只会改动线路、账本与交通日报。共享只读路网，沿用寻路缓存。
    const projected = { ...city, transit: structuredClone(city.transit), ledger: [],
      traffic: city.traffic && { ...city.traffic, records: {} } };
    const result = applyTransit(projected, draft);
    const proposedLineId = draft.action === 'purchase' ? getTransitOverview(projected).lines.at(-1)?.id : draft.lineId;
    if (!result.ok || !proposedLineId) return '';

    const byId = new Map(city.buildings.map(building => [building.id, building]));
    const distance = (a, b) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
    const nearStops = point => Math.min(...stops.map(stop => distance(stationEntrance(stop, mode), point)));
    const candidates = [];
    for (const family of city.simulation.families) {
      if (family.state !== 'resident') continue;
      const home = byId.get(family.buildingId);
      if (!home?.roadCell) continue;
      for (const member of family.members) {
        const business = byId.get(member.jobId);
        if (!business?.roadCell || !Object.hasOwn(WORK_START, business.type)) continue;
        candidates.push({ member, home, business, access: nearStops(home.roadCell) + nearStops(business.roadCell) });
      }
    }
    candidates.sort((a, b) => a.access - b.access);
    const details = [];
    const today = Math.floor((city.step + 720) / 2880) * 2880 - 720;
    for (const { member, home, business } of candidates.slice(0, 24)) {
      const route = getRoadRoute(city, home.roadCell, business.roadCell);
      const walking = route ? (route.length - 1) * 2 + 4 : Infinity;
      const opening = WORK_START[business.type];
      const cutoff = today + opening - 4;
      const arriveBy = cutoff > city.step ? cutoff : cutoff + 2880;
      const trip = planTransit(projected, home.roadCell, business.roadCell, {
        arriveBy, groundDuration: walking,
      });
      if (!trip || trip.lineId !== proposedLineId) continue;
      const row = document.createElement('p');
      row.textContent = `居民 ${member.id} · ${home.address} → ${business.address} · ${route ? `步行 ${walking / 2} 分钟` : '两地道路不连通'}，乘车含步行和候车 ${trip.duration / 2} 分钟 · ${formatStep(trip.boardAt)}上车`;
      details.push(row.outerHTML);
      if (details.length === 3) break;
    }
    const html = details.length ? details.join('') : '<p>已核对的住址和岗位中，暂无可展示的通勤缩短。</p>';
    commuteForecast = { key, html };
    return html;
  }

  function describeDraft(city, overview, line) {
    const result = previewTransit(city, draft);
    const stops = result.stations ?? draft.stops?.map(stop => planStation(city, stop, mode)) ?? lineStations(line, overview);
    showRoute(city, stops);
    const editingStops = Array.isArray(draft.stops);
    const location = mode === 'bus' ? '道路' : '同格或相邻有街道的轨道格';
    const stationTip = editingStops ? `<p>在${location}上依次点选 2 至 4 站，再点同一站可移除。</p>` : '';
    const consequences = draft.action === 'stop' ? '<p>停止安排新班次，已上车的乘客在能够到达的站点下车。</p>'
      : draft.action === 'resume' ? '<p>沿用原车队，从下一个班次恢复发车。可在地图上调整站点，仅新站收费。</p>'
      : draft.action === 'remove' ? '<p>移除已完成疏散的线路。</p>' : '';
    const forecast = result.ok ? `<p>本次 ${formatMoney(result.cost)}${result.maintenanceDelta ? ` · 每日维护${result.maintenanceDelta > 0 ? '增加' : '减少'} ${formatMoney(Math.abs(result.maintenanceDelta))}` : ''}</p>`
      : `<p class="transit-danger">${result.reason}</p>`;
    return `<h3>${ACTIONS[draft.action]}</h3>${stationTip}${consequences}${stationRows(stops, overview)}${forecast}${editingStops && result.ok ? describeCommutes(city, stops) : ''}
      <div class="transit-controls"><button class="secondary-button" type="button" data-bus="cancel">取消</button>
      <button class="primary-button" type="button" data-bus="confirm"${result.ok ? '' : ' disabled'}>确认${ACTIONS[draft.action]}</button></div>`;
  }

  function describeLine(city, overview, line) {
    if (!line) return '<p>点「新购线路」，在地图上依次选站。</p>';
    const stops = lineStations(line, overview);
    const issues = showRoute(city, stops);
    const disruption = issues.length ? `<p class="transit-danger">${issues.map(issue => issue.reason).join('；')}。点下方站点可定位。${line.status === 'suspended' ? '接通后自动恢复排班。' : ''}</p>` : '';
    const { boarded, delivered, denied, cancelled, late } = line.statistics;
    const station = overview.stations.find(item => item.id === stationId);
    const last = line.recentDepartures.at(-1);
    const buses = line.vehicles.map(vehicle => `<button class="text-button" type="button" data-bus-vehicle="${vehicle.id}"${vehicle.position ? '' : ' disabled'}>车辆 ${vehicle.id} · ${vehicle.passengers.length} 人${vehicle.status === 'blocked' ? ' · 受阻' : ''}</button>`).join('');
    return `<h3>${TRANSIT_NAMES[mode]} ${line.id} 号线 · ${STATUSES[line.status]}</h3>
      ${disruption}<p>下一班 ${formatStep(line.nextDepartureStep)}${line.pendingStopIds ? ' · 新站序将在车辆回场后启用' : ''}</p>
      ${last ? `<p>最近班次 ${formatStep(last.actual ?? last.planned)} · ${last.actual == null ? '未发车' : last.actual > last.planned ? '晚点发车' : '已发车'}</p>` : ''}
      <p>累计上车 ${boarded} · 到站 ${delivered} · 满载滞站 ${denied} · 晚点 ${late} · 取消 ${cancelled}</p>
      ${trafficReport(getLineTraffic(city, line.id), '线路日报与改造对照')}
      ${stationRows(stops, overview)}
      ${station ? describeStation(station, overview, line.id) : ''}
      <div class="transit-controls">${buses}</div>
      <div class="transit-controls">
        ${['operating', 'suspended'].includes(line.status) ? '<button class="secondary-button" type="button" data-bus="edit">调整站点</button><button class="secondary-button" type="button" data-bus="stop">停运</button>' : ''}
        ${line.status === 'stopped' ? '<button class="secondary-button" type="button" data-bus="resume">恢复运营</button><button class="secondary-button" type="button" data-bus="remove">移除线路</button>' : ''}
      </div>`;
  }

  function describeStation(station, overview, currentLineId) {
    const waiting = overview.passengers.filter(passenger => passenger.phase === 'waiting' && passenger.plan?.fromStopId === station.id
      && (currentLineId === null || passenger.plan.lineId === currentLineId));
    return `<p>站点 ${station.id} · 候车 ${waiting.length} 人${waiting.length ? ` · 居民 ${waiting.slice(0, 8).map(passenger => passenger.memberId).join('、')}` : ''}</p>`;
  }

  function render() {
    if (panel.hidden) return;
    const city = getCity();
    const overview = getTransitOverview(city);
    const line = selectedLine(overview);
    elements['transit-title'].textContent = TRANSIT_NAMES[mode] + '线路';
    let body = '';
    if (!overview.unlocked) body = '<p>常住人口达到 48 人后可购置线路和设置站点。</p>';
    else if (draft) body = describeDraft(city, overview, line);
    else {
      const archivedLines = getRemovedLines(city).filter(l => (l.mode ?? 'bus') === mode);
      const archived = archivedLines.find(({ id }) => id === lineId);
      const lines = [...overview.lines.filter(l => (l.mode ?? 'bus') === mode), ...archivedLines].map(item => `<button type="button" data-line="${item.id}" aria-pressed="${lineId === item.id}">${item.id} 号线${item.retiredDay ? ' · 已移除' : ''}</button>`).join('');
      const details = archived ? trafficReport(archived, `已移除的 ${archived.id} 号线日报`) : describeLine(city, overview, line);
      body = `<div class="transit-lines">${lines}<button type="button" data-bus="purchase">新购线路</button></div>${details}`;
      if (!line || archived) showRoute(city, []);
    }
    if (lastContent === body) return;
    lastContent = body;
    replaceTrafficReports(content, body);
  }

  function open(nextMode = 'bus') {
    mode = nextMode;
    beforeOpen(mode);
    panel.hidden = false;
    const city = getCity();
    lineId = getTransitOverview(city).lines.find(l => (l.mode ?? 'bus') === mode)?.id ?? null;
    stationId = null;
    draft = null;
    render();
  }

  function close() {
    panel.hidden = true;
    draft = null;
    commuteForecast = null;
    lastRoute = null;
    scene.setTransitRoute([], [], [], mode);
  }

  function chooseCell(cell) {
    if (panel.hidden || !cell) return false;
    const city = getCity();
    const overview = getTransitOverview(city);
    if (Array.isArray(draft?.stops)) {
      const index = draft.stops.findIndex(({ x, y }) => x === cell.x && y === cell.y);
      if (index >= 0) draft.stops.splice(index, 1);
      else {
        const station = planStation(city, cell, mode);
        const issue = stationIssue(city, station, mode);
        if (issue) notice(`此处${issue}`);
        else if (draft.stops.length === 4) notice('一条线路最多设四站，先移除一站');
        else draft.stops.push(station);
      }
      render();
      return true;
    }
    const activeLines = overview.lines.filter(item => (item.mode ?? 'bus') === mode);
    const serves = (line, id) => line.stopIds.includes(id) || line.pendingStopIds?.includes(id);
    const candidates = overview.stations.filter(station => activeLines.some(line => serves(line, station.id)));
    const atCell = p => p.x === cell.x && p.y === cell.y;
    const station = candidates.find(atCell) ?? candidates.find(s => atCell(stationEntrance(s, mode)));
    if (!station) return false;
    const serving = activeLines.filter(line => serves(line, station.id));
    lineId = serving.find(item => item.id === lineId)?.id ?? serving[0].id;
    stationId = station.id;
    render();
    return true;
  }

  content.addEventListener('click', event => {
    const button = event.target.closest('button');
    if (!button || button.disabled) return;
    const city = getCity();
    const overview = getTransitOverview(city);
    const line = selectedLine(overview);
    if (button.dataset.line) {
      lineId = Number(button.dataset.line);
      stationId = null;
    } else if (button.dataset.busVehicle) {
      const vehicle = line?.vehicles.find(vehicle => vehicle.id === button.dataset.busVehicle);
      if (vehicle?.position) showStation(vehicle.position);
    } else if (button.dataset.entrance !== undefined && draft?.stops) {
      const index = Number(button.dataset.entrance);
      const station = planStation(city, draft.stops[index], mode);
      const options = entranceOptions(city, station);
      if (station.id || options.length < 2) return;
      const entry = stationEntrance(station, mode);
      const current = options.findIndex(p => p.x === entry.x && p.y === entry.y);
      draft.stops[index] = { x: station.x, y: station.y, entrance: options[(current + 1) % options.length] };
    } else if (button.dataset.from !== undefined && draft?.stops) {
      const from = Number(button.dataset.from), to = Number(button.dataset.to);
      if (!draft.stops[from] || !draft.stops[to]) return;
      [draft.stops[from], draft.stops[to]] = [draft.stops[to], draft.stops[from]];
      render();
      content.querySelector(`[data-stop="${to}"]`)?.focus();
      return;
    } else if (button.dataset.stop !== undefined) {
      const station = (draft?.stops ?? lineStations(line, overview))[Number(button.dataset.stop)];
      if (station) {
        stationId = station.id ?? null;
        showStation(station);
      }
    } else if (button.dataset.bus === 'cancel') {
      draft = null;
    } else if (button.dataset.bus === 'confirm') {
      if (!draft) return;
      const action = draft.action;
      const result = applyTransit(city, draft);
      if (!result.ok) {
        notice(result.reason);
        return;
      }
      if (action === 'purchase') lineId = getTransitOverview(city).lines.at(-1)?.id ?? null;
      draft = null;
      changeCity();
      notice(`已确认${ACTIONS[action]}`);
    } else if (Object.hasOwn(ACTIONS, button.dataset.bus)) {
      const action = button.dataset.bus;
      commuteForecast = null;
      if (action === 'purchase') draft = { action, stops: [], mode };
      else if (action === 'edit' || action === 'resume') draft = { action, lineId, stops: lineStations(line, overview).map(({ x, y }) => ({ x, y })) };
      else draft = { action, lineId };
    }
    render();
  });
  elements['close-transit'].addEventListener('click', close);
  return { open, close, render, chooseCell };
}
