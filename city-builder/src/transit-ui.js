import { cellKey, getRoadRoute } from './world.js';
import { applyTransit, getTransitOverview, planTransit, previewTransit } from './transit.js';
import { getLineTraffic, getRemovedLines } from './traffic.js';
import { replaceTrafficReports, trafficReport } from './traffic-ui.js';

const STATUSES = { operating: '运营中', suspended: '道路阻断', stopping: '正在疏散', stopped: '已停运' };
const ACTIONS = { purchase: '购置公交线路', edit: '改设站点', stop: '停止发车', remove: '移除线路' };

export function createTransitUi({
  elements, scene, getCity, beforeOpen, changeCity, notice, formatMoney, cityTime, showStation,
}) {
  const panel = elements['transit-panel'];
  const content = elements['transit-body'];
  let lineId = null;
  let stationId = null;
  let draft = null;
  let lastContent = '';
  let lastRoute = '';
  let commuteForecast = null;

  function selectedLine(overview) {
    return overview.lines.find(line => line.id === lineId);
  }

  function lineStations(line, overview) {
    const ids = line?.pendingStopIds ?? line?.stopIds ?? [];
    return ids.map(id => overview.stations.find(station => station.id === id)).filter(Boolean);
  }

  function routeAcross(city, stops) {
    const result = [];
    for (let index = 1; index < stops.length; index++) {
      const path = getRoadRoute(city, stops[index - 1], stops[index]);
      if (path) result.push(...path);
    }
    return result;
  }

  function showRoute(city, line, stops, forecast) {
    const route = forecast?.cells.length ? forecast.cells : routeAcross(city, stops);
    const key = [line?.id, draft?.action, forecast?.ok, ...stops.map(point => cellKey(point.x, point.y)), ...route.map(point => cellKey(point.x, point.y))].join('|');
    if (lastRoute === key) return;
    lastRoute = key;
    scene.setTransitRoute(route, stops, forecast?.ok === false && draft?.stops?.length >= 2);
  }

  function formatStep(step) {
    if (step == null) return '暂未安排';
    const { day, time } = cityTime(step);
    return `第 ${day} 天 ${time}`;
  }

  function stationRows(stations, overview) {
    if (!stations.length) return '';
    return `<ol class="transit-stops">${stations.map(({ id, x, y }, index) => {
      const waiting = overview.passengers.filter(passenger => passenger.phase === 'waiting' && passenger.plan?.fromStopId === id).length;
      return `<li><button class="text-button" type="button" data-station="${id ?? ''}" data-stop="${index}">${index + 1} 站 · (${x}，${y})${id ? ` · 候车 ${waiting} 人` : ' · 新站'}</button></li>`;
    }).join('')}</ol>`;
  }

  function describeCommutes(city, stops) {
    const key = [draft.action, draft.lineId, Math.floor(city.step / 120), ...stops.map(point => cellKey(point.x, point.y))].join('|');
    if (commuteForecast?.key === key) return commuteForecast.html;
    const projected = structuredClone(city);
    const result = applyTransit(projected, draft);
    const proposedLineId = draft.action === 'purchase' ? getTransitOverview(projected).lines.at(-1)?.id : draft.lineId;
    if (!result.ok || !proposedLineId) return '';

    const byId = new Map(city.buildings.map(building => [building.id, building]));
    const distance = (a, b) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
    const nearStops = point => Math.min(...stops.map(stop => distance(stop, point)));
    const candidates = [];
    for (const family of city.simulation.families) {
      if (family.state !== 'resident') continue;
      const home = byId.get(family.buildingId);
      if (!home?.roadCell) continue;
      for (const member of family.members) {
        const business = byId.get(member.jobId);
        if (!business?.roadCell || !['industrial', 'commercial'].includes(business.type)) continue;
        candidates.push({ member, home, business, access: nearStops(home.roadCell) + nearStops(business.roadCell) });
      }
    }
    candidates.sort((a, b) => a.access - b.access);
    const details = [];
    const today = Math.floor((city.step + 720) / 2880) * 2880 - 720;
    for (const { member, home, business } of candidates.slice(0, 24)) {
      const route = getRoadRoute(city, home.roadCell, business.roadCell);
      if (!route) continue;
      const walking = (route.length - 1) * 2 + 4;
      const opening = business.type === 'industrial' ? 960 : 840;
      const cutoff = today + opening - 4;
      const arriveBy = cutoff > city.step ? cutoff : cutoff + 2880;
      const trip = planTransit(projected, home.roadCell, business.roadCell, {
        arriveBy, groundDuration: walking,
      });
      if (!trip || trip.lineId !== proposedLineId) continue;
      const row = document.createElement('p');
      row.textContent = `居民 ${member.id} · ${home.address} → ${business.address} · 步行 ${walking / 2} 分钟，乘车含步行和候车 ${trip.duration / 2} 分钟 · ${formatStep(trip.boardAt)}上车`;
      details.push(row.outerHTML);
      if (details.length === 3) break;
    }
    const html = details.length ? details.join('') : '<p>已核对的住址和岗位中，暂无可展示的通勤缩短。</p>';
    commuteForecast = { key, html };
    return html;
  }

  function describeDraft(city, overview, line) {
    const result = previewTransit(city, draft);
    const stops = result.stations ?? draft.stops ?? lineStations(line, overview);
    showRoute(city, line, stops, result);
    const editingStops = draft.action === 'purchase' || draft.action === 'edit';
    const stationTip = editingStops ? '<p>在地图道路上依次点选 2 至 4 站。再次点站可移除。</p>' : '';
    const consequences = draft.action === 'stop' ? '<p>停止安排新班次，已上车的乘客在能够到达的站点下车。</p>'
      : draft.action === 'remove' ? '<p>移除已完成疏散的线路。</p>' : '';
    const forecast = result.ok ? `<p>本次 ${formatMoney(result.cost)}${result.maintenanceDelta ? ` · 每日维护${result.maintenanceDelta > 0 ? '增加' : '减少'} ${formatMoney(Math.abs(result.maintenanceDelta))}` : ''}</p>`
      : `<p class="transit-danger">${result.reason}</p>`;
    return `<h3>${ACTIONS[draft.action]}</h3>${stationTip}${consequences}${stationRows(stops, overview)}${forecast}${editingStops && result.ok ? describeCommutes(city, stops) : ''}
      <div class="transit-controls"><button class="secondary-button" type="button" data-bus="cancel">取消</button>
      <button class="primary-button" type="button" data-bus="confirm"${result.ok ? '' : ' disabled'}>确认${ACTIONS[draft.action]}</button></div>`;
  }

  function describeLine(city, overview, line) {
    if (!line) return '<p>选择道路上的站点，开设小镇第一条往返线路。</p>';
    const { boarded, delivered, denied, cancelled, late } = line.statistics;
    const station = overview.stations.find(item => item.id === stationId);
    const last = line.recentDepartures.at(-1);
    const buses = line.vehicles.map(vehicle => `<button class="text-button" type="button" data-bus-vehicle="${vehicle.id}"${vehicle.position ? '' : ' disabled'}>车辆 ${vehicle.id} · ${vehicle.passengers.length} 人${vehicle.status === 'blocked' ? ' · 受阻' : ''}</button>`).join('');
    return `<h3>${line.id} 路 · ${STATUSES[line.status]}</h3>
      <p>下一班 ${formatStep(line.nextDepartureStep)}${line.pendingStopIds ? ' · 新站序将在车辆回场后启用' : ''}</p>
      ${last ? `<p>最近班次 ${formatStep(last.actual ?? last.planned)} · ${last.actual == null ? '未发车' : last.actual > last.planned ? '晚点发车' : '已发车'}</p>` : ''}
      <p>累计上车 ${boarded} · 到站 ${delivered} · 满载滞站 ${denied} · 晚点 ${late} · 取消 ${cancelled}</p>
      ${trafficReport(getLineTraffic(city, line.id), '线路日报与改造对照')}
      ${stationRows(lineStations(line, overview), overview)}
      ${station ? describeStation(station, overview, line.id) : ''}
      <div class="transit-controls">${buses}</div>
      <div class="transit-controls">
        ${['operating', 'suspended'].includes(line.status) ? '<button class="secondary-button" type="button" data-bus="edit">调整站点</button><button class="secondary-button" type="button" data-bus="stop">停运</button>' : ''}
        ${line.status === 'stopped' ? '<button class="secondary-button" type="button" data-bus="remove">移除线路</button>' : ''}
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
    let body = '';
    if (!overview.unlocked) body = '<p>常住人口达到 48 人后可购置线路和设置站点。</p>';
    else if (draft) body = describeDraft(city, overview, line);
    else {
      const archivedLines = getRemovedLines(city);
      const archived = archivedLines.find(({ id }) => id === lineId);
      const lines = [...overview.lines, ...archivedLines].map(item => `<button type="button" data-line="${item.id}" aria-pressed="${lineId === item.id}">${item.id} 路${item.retiredDay ? ' · 已移除' : ''}</button>`).join('');
      const details = archived ? trafficReport(archived, `已移除的 ${archived.id} 路日报`) : describeLine(city, overview, line);
      body = `<div class="transit-lines">${lines}<button type="button" data-bus="purchase">新购线路</button></div>${details}`;
      showRoute(city, line, lineStations(line, overview), null);
    }
    if (lastContent === body) return;
    lastContent = body;
    replaceTrafficReports(content, body);
  }

  function open() {
    beforeOpen();
    panel.hidden = false;
    const city = getCity();
    lineId = getTransitOverview(city).lines[0]?.id ?? getRemovedLines(city)[0]?.id ?? null;
    stationId = null;
    draft = null;
    render();
  }

  function close() {
    panel.hidden = true;
    draft = null;
    commuteForecast = null;
    lastRoute = '';
    scene.setTransitRoute([], [], false);
  }

  function chooseCell(cell) {
    if (panel.hidden || !cell) return false;
    const city = getCity();
    const overview = getTransitOverview(city);
    if (draft && ['purchase', 'edit'].includes(draft.action)) {
      const index = draft.stops.findIndex(({ x, y }) => x === cell.x && y === cell.y);
      if (index >= 0) draft.stops.splice(index, 1);
      else if (!city.roads[cellKey(cell.x, cell.y)]) notice('公交站点需设在现有道路上');
      else if (draft.stops.length === 4) notice('一条线路最多设四站，先移除一站');
      else draft.stops.push(cell);
      render();
      return true;
    }
    const station = overview.stations.find(({ x, y }) => x === cell.x && y === cell.y);
    if (!station) return false;
    lineId = overview.lines.find(item => item.id === lineId && item.stopIds.includes(station.id))?.id
      ?? overview.lines.find(item => item.stopIds.includes(station.id))?.id ?? null;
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
      const stops = action === 'edit' ? lineStations(line, overview).map(({ x, y }) => ({ x, y })) : [];
      if (action === 'purchase') draft = { action, stops };
      else if (action === 'edit') draft = { action, lineId, stops };
      else draft = { action, lineId };
    }
    render();
  });
  elements['close-transit'].addEventListener('click', close);
  return { open, close, render, chooseCell };
}
