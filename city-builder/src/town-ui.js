import { buildingTypeName, cellKey } from './world.js';
import { GOODS, PLANTS, industryGrid, plantStatus, setPlantRunning } from './industry.js';
import { educationOverview } from './simulation.js';
import { SIGN_COLORS, STREET_ITEMS, streetName, validPlaque } from './streetscape.js';

function line(container, tag, text) {
  const element = document.createElement(tag);
  element.textContent = text;
  container.append(element);
  return element;
}

export function createTownUi({ elements, scene, syncLetteringClock, getCity, locate, trackCargo, buildSchool, saveChange }) {
  const editor = elements['plaque-editor'];
  const input = elements['plaque-text'];
  const color = elements['plaque-color'];
  const education = elements['education-dialog'];
  const places = elements['places-dialog'];
  let target = null;
  let editing = false;
  let educationText = '';
  for (const [value, [label]] of Object.entries(SIGN_COLORS)) color.add(new Option(label, value));

  function cancelEdit() {
    if (editing) scene.previewSign(null, null);
    editing = false;
    syncLetteringClock();
    editor.hidden = true;
  }

  function choose(item, below) {
    const editable = !below && item && (item.entrance || ['billboard', 'landmark'].includes(item.type));
    const key = editable ? item.id ?? cellKey(item.x, item.y) : null;
    if (target?.key !== key && editing) cancelEdit();
    target = editable ? { key, item } : null;
    elements['detail-plaque'].hidden = !editable || editing;
    elements['plant-switch'].hidden = below || !item?.plant;
    if (item?.plant) elements['plant-switch'].textContent = item.plant.enabled ? '暂停运行' : '恢复运行';
    elements['detail-industry'].hidden = below || !(item?.plant || item?.type === 'industrial');
    elements['detail-education'].hidden = below || item?.type !== 'school';
  }

  function draft() {
    return { text: input.value.trim(), color: color.value };
  }

  function preview() {
    const plaque = draft();
    const valid = validPlaque(plaque);
    elements['plaque-save'].disabled = !valid;
    elements['plaque-hint'].textContent = valid ? '编辑期间暂停。最多十二个字符，清空可移除文字。' : '文字超过十二个字符或包含换行，请缩短。';
    if (valid && target) scene.previewSign(target.key, plaque);
  }

  elements['detail-plaque'].onclick = () => {
    if (!target) return;
    const { item } = target;
    editing = true;
    syncLetteringClock();
    editor.hidden = false;
    elements['detail-plaque'].hidden = true;
    input.value = item.plaque?.text ?? '';
    color.value = item.plaque?.color ?? 'green';
    const pos = item.entrance ?? item;
    scene.focus(pos.x, pos.y, 5);
    preview();
    input.focus();
  };
  input.oninput = color.onchange = preview;
  elements['plaque-cancel'].onclick = () => {
    cancelEdit();
    elements['detail-plaque'].hidden = !target;
  };
  editor.onsubmit = event => {
    event.preventDefault();
    const plaque = draft();
    if (!target || !validPlaque(plaque)) return;
    const city = getCity();
    const item = typeof target.key === 'number' ? city.buildings.find(x => x.id === target.key) : city.scenery[target.key];
    if (item) item.plaque = plaque;
    cancelEdit();
    if (item) saveChange();
  };

  function locationButton(container, dialog, text, point) {
    const button = line(container, 'button', text);
    button.type = 'button';
    button.className = 'text-button';
    button.onclick = () => { dialog.close(); locate(point); };
  }

  function showPlaces() {
    const city = getCity();
    const query = elements['places-query'].value.trim().toLocaleLowerCase();
    const results = elements['places-results'];
    results.replaceChildren();
    for (const item of [...city.buildings, ...Object.values(city.scenery)]) {
      const name = item.entrance ? buildingTypeName(item.type) : STREET_ITEMS[item.type].label;
      const address = item.address ?? `地块 ${item.x}，${item.y}`;
      const label = [item.plaque?.text || (!item.entrance && streetName(item)), name, address].filter(Boolean);
      const display = [...new Set(label)].join(' · ');
      if (display.toLocaleLowerCase().includes(query)) locationButton(results, places, display, item.entrance ?? item);
    }
    if (!results.childElementCount) line(results, 'p', query ? '没有匹配的地点。' : '建成的建筑和街景会出现在这里。');
  }

  function renderEducation() {
    const { children, attended, upcoming, schools, queue } = educationOverview(getCity());
    const rows = schools.map(({ school, seats, enrolled, temporary, attended }) => ({
      text: `${school.plaque?.text || '小学'} · ${school.address} · 正式在籍 ${enrolled}，当前可供 ${seats}，临时 ${temporary}，今日到校 ${attended}`, point: school.entrance,
    }));
    const waiting = queue.map(({ id, home, reason }) => ({ text: `居民 ${id} · ${home?.address ?? '住址待确认'} · ${reason}`, point: home?.entrance }));
    const fingerprint = JSON.stringify([children, attended, upcoming, rows, waiting]);
    if (educationText === fingerprint) return;
    educationText = fingerprint;
    const body = elements['education-body'];
    body.replaceChildren();
    line(body, 'p', `学龄居民 ${children} 人 · 今日到校 ${attended} 人 · 已申请候补 ${queue.length} 人${upcoming ? ` · 待申请 ${upcoming} 人` : ''}`);
    line(body, 'h3', '学校与学位');
    for (const row of rows) locationButton(body, education, row.text, row.point);
    if (!rows.length) line(body, 'p', '小镇尚无小学。选一块临街用地，并给校门接通供水。');
    line(body, 'p', '每日 07:00 招生，08:00 至 15:00 上课。每校最多 12 个正式学位，助教到岗后可为候补学生提供两个临时学位。');
    if (waiting.length) line(body, 'h3', '待录取家庭');
    for (const row of waiting) {
      if (row.point) locationButton(body, education, row.text, row.point);
      else line(body, 'p', row.text);
    }
  }
  let lastIndustry = '';
  const industryDialog = elements['industry-dialog'];
  function renderIndustry() {
    const city = getCity();
    const grid = industryGrid(city);
    const power = `工业用电 ${grid.demand} · 可供 ${grid.supply} · 供电率 ${Math.round(grid.factor * 100)}%`;
    const generation = `城外 ${grid.external} · 风电 ${grid.wind} · 水电 ${grid.hydro} · 燃料发电 ${grid.thermal}`;
    const rows = grid.plants.map(b => {
      const stock = Object.entries(b.plant.stock).map(([good, count]) => GOODS[good] + ' ' + count).join('，');
      const text = [b.plaque?.text || PLANTS[b.type].name, b.address, plantStatus(city, b, grid), stock].filter(Boolean).join(' · ');
      return { pos: b.entrance, text };
    });
    const cargo = (city.industry?.shipments ?? []).map(t => ({
      id: t.id, text: `货车 ${t.id} · ${GOODS[t.good]} ×${t.quantity} · ${t.trip.waiting ? '等路' : t.to === null ? '出口中' : '送往厂区'}`,
    }));
    const exported = city.industry?.exported ?? 0;
    const signature = JSON.stringify([power, generation, rows, cargo, exported]);
    if (lastIndustry === signature) return;
    lastIndustry = signature;
    const body = elements['industry-body'];
    body.replaceChildren();
    line(body, 'p', power);
    line(body, 'p', generation);
    line(body, 'p', '沿通往城外的道路接网。供电不足时各厂按同一比例减产；货物实际抵达城外后才结算出口收入。');
    line(body, 'h3', '生产与发电设施');
    if (!rows.length) line(body, 'p', '可先建食品厂进口谷物，或建炼油厂给机械厂和燃料电厂供货。');
    for (const row of rows) locationButton(body, industryDialog, row.text, row.pos);
    line(body, 'h3', `工业货运 · 在途 ${cargo.length} 车 · 累计出口 ${exported} 单位`);
    for (const row of cargo) {
      const button = line(body, 'button', row.text);
      button.type = 'button';
      button.className = 'text-button';
      button.onclick = () => { industryDialog.close(); trackCargo(row.id); };
    }
  }
  function openIndustry() { renderIndustry(); industryDialog.showModal(); }
  elements['plant-switch'].onclick = () => {
    const city = getCity();
    const b = city.buildings.find(item => item.id === target?.key);
    if (!b?.plant) return;
    setPlantRunning(city, b, !b.plant.enabled);
    saveChange();
  };
  elements['detail-industry'].onclick = openIndustry;
  function openEducation() { renderEducation(); education.showModal(); }
  elements['detail-education'].onclick = openEducation;
  elements['build-school'].onclick = () => { education.close(); buildSchool(); };
  elements['places-query'].oninput = showPlaces;
  return {
    choose, cancelEdit, openEducation, openIndustry,
    get editing() { return editing; },
    openPlaces() { elements['places-query'].value = ''; showPlaces(); places.showModal(); },
    refresh() { if (education.open) renderEducation(); if (industryDialog.open) renderIndustry(); },
  };
}
