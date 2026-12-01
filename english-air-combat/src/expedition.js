import { deepChapters } from './campaign.js';
// 六关组成一段航线；站点按通关数定位，重玩同一关仍停靠原站。
export const ROUTE_LENGTH = 6;
const routes = [
  ['地球启航港', '晨光轨道', '静海入口', '月球中继站', '环形山口', '黎明船坞', '月背观测站'],
  ['月背观测站', '火星航标', '红沙平原', '峡谷电台', '暮色山脊', '极冠营地', '火星港'],
  ['火星港', '星带入口', '碎石哨站', '深空天线', '蓝冰航标', '星环码头', '远望前哨'],
  ['远望前哨', '木星引力门', '云带灯塔', '雷暴边缘', '红斑观测台', '极光跑道', '木卫二冰港'],
  ['木卫二冰港', '冰晶航道', '牧羊卫星', '星环渡口', '环缝信标', '货运中转站', '土星船坞'],
  ['土星船坞', '彗尾入口', '尘埃回廊', '冰核测站', '长夜电台', '归航灯阵', '晨星母港'],
];
const chapters = ['月球启航', '火星补给', '星带抢修', '木星风暴', '土星货运', '彗尾归航'];
export function chapterName(sector) {
  return chapters[sector] ?? deepChapters[sector-chapters.length]?.name ?? ('深空第 '+(sector+1)+' 航段');
}
export function stationName(level) {
  if (level === 0) return routes[0][0];
  const sector = Math.floor((level - 1) / ROUTE_LENGTH);
  const index = (level - 1) % ROUTE_LENGTH + 1;
  return routes[sector]?.[index] ?? deepChapters[sector-routes.length]?.stations[index-1] ?? ('深空 ' + (sector + 1) + ' 区 · ' + index + ' 号站');
}

export const campaignLevels=(routes.length+deepChapters.length)*ROUTE_LENGTH;
export function stationWord(level) {
  const sector=Math.floor((level-1)/ROUTE_LENGTH);
  const earlyWords=[
    ['morning','sea','moon','circle','boat','earth'],['red','sand','valley','hill','camp','port'],
    ['stone','dust','radio','ice','ring','space'],['cloud','light','storm','eye','runway','land'],
    ['crystal','satellite','ferry','signal','cargo','dock'],['tail','dust','ice','night','lamp','home'],
  ];
  const words=earlyWords[sector]??deepChapters[sector-routes.length]?.words;
  return words?.[(level-1)%ROUTE_LENGTH];
}
export const craft = [
  {id:'crescent', name:'月牙', level:3, hull:'M32 6 Q36 10 38 29 Q48 41 59 21 Q62 48 39 49 L37 57 L27 57 L25 49 Q2 48 5 21 Q16 41 26 29 Q28 10 32 6Z',
    panel:'M8 30Q14 44 25 38Q17 48 10 42Z',
    clue:'Meet me under the bridge.', targets:['灯塔','桥梁','车站'], answer:1},
  {id:'swift', name:'雨燕', level:5, hull:'M32 3 L38 27 L61 47 L59 52 L38 43 L42 58 L32 53 L22 58 L26 43 L5 52 L3 47 L26 27Z',
    panel:'M6 47 26 30 21 39Z M15 46 25 39 23 43Z',
    clue:'My plane is beside the lighthouse.', targets:['港口','隧道','灯塔'], answer:2},
  {id:'manta', name:'星鳐', level:6, hull:'M32 9 Q41 20 46 25 L61 37 L62 51 Q49 46 37 45 L34 60 L30 60 L27 45 Q15 46 2 51 L3 37 L18 25 Q23 20 32 9Z',
    panel:'M5 38 22 26 16 38 5 47Z',
    clue:'Find me at the railway station.', targets:['车站','桥梁','机场'], answer:0},
  {id:'kestrel', name:'红隼', level:12, hull:'M32 4 38 26 58 19 49 36 43 39 46 54 32 48 18 54 21 39 15 36 6 19 26 26Z',
    panel:'M10 23 25 29 20 32Z M15 30 22 33 20 36Z',
    clue:'I landed near the tunnel.', targets:['桥梁','隧道','机场'], answer:1,
    request:{clue:'My tank is empty. Bring me some fuel.',targets:['送水','送燃料','开灯'],answer:1}},
  {id:'hammer', name:'锤头', level:18, hull:'M20 6 44 6 46 15 36 18 39 33 58 38 57 48 38 44 37 57 27 57 26 44 7 48 6 38 25 33 28 18 18 15Z',
    panel:'M21 9H30L27 14H20Z M9 39 24 35 23 40 9 44Z',
    clue:'Meet the repair ship at the port.', targets:['车站','机场','港口'], answer:2,
    request:{clue:'The radio is broken. Bring the spare radio.',targets:['取备用电台','送燃料','打开舱门'],answer:0}},
  {id:'petrel', name:'海燕', level:24, hull:'M32 4 39 25 54 19 60 8 59 35 40 43 36 54 28 54 24 43 5 35 4 8 10 19 25 25Z',
    panel:'M7 16 12 24 23 28 16 33 8 30Z',
    clue:'Find the airport beyond the bridge.', targets:['机场','桥梁','港口'], answer:0,
    request:{clue:'It is too dark to land. Turn on the runway lights.',targets:['关舱门','启动电台','打开跑道灯'],answer:2}},
  {id:'beetle', name:'金甲', level:30, hull:'M32 5Q49 9 50 26L59 33 56 49 43 46 41 56 23 56 21 46 8 49 5 33 14 26Q15 9 32 5Z',
    panel:'M16 26Q18 13 26 11L23 31 15 39 9 36Z',
    clue:'The boxes are at the station next to the port.', targets:['隧道','车站','港口'], answer:1,
    request:{clue:'Leave the empty boxes. Load the box marked food.',targets:['装空箱','装工具箱','装食品箱'],answer:2}},
  {id:'albatross', name:'信天翁', level:36, hull:'M32 2 37 25 62 31 62 38 39 36 38 48 45 53 44 58 32 54 20 58 19 53 26 48 25 36 2 38 2 31 27 25Z',
    panel:'M4 32 23 28 23 32 5 35Z M22 52 26 50 25 54 22 55Z',
    clue:'Follow the coast to the lighthouse. I will wait there.', targets:['港口','机场','灯塔'], answer:2,
    request:{clue:'The radio works again. Send our position to the crew.',targets:['发送位置','关闭电台','打开舱门'],answer:0}},
];
export const missions=[...craft,...deepChapters.map(chapter=>chapter.mission)];
export const finishes = [
  {id:'silver', slot:'paint', name:'月银', color:'#c9dfe9', price:0},
  {id:'coral', slot:'paint', name:'珊瑚红', color:'#ff967e', price:6},
  {id:'jade', slot:'paint', name:'孔雀青', color:'#62e2c8', price:9},
  {id:'blue', slot:'trail', name:'离子蓝', color:'#7bd8ff', price:0},
  {id:'amber', slot:'trail', name:'琥珀火', color:'#ffbd61', price:8},
  {id:'voyager', slot:'paint', name:'远航金', color:'#edbf69', level:200},
  {id:'aurora', slot:'trail', name:'月海极光', color:'#cc94ff', level:6},
];
export function hasFinish(state, item) {
  return item.level ? state.distance >= item.level : item.price === 0 || state.purchases.includes(item.id);
}
export function loadExpedition(value, completed) {
  const saved = value || {};
  const rescued = craft.filter(ship => Array.isArray(saved.rescued) && saved.rescued.includes(ship.id)).map(ship => ship.id);
  const state = {
    distance:Math.max(completed, Number.isSafeInteger(saved.distance) ? saved.distance : 0),
    stars:Number.isSafeInteger(saved.stars) && saved.stars >= 0 ? saved.stars : 0,
    badges:deepChapters.map(chapter=>chapter.mission.id).filter(id=>Array.isArray(saved.badges)&&saved.badges.includes(id)),
    rescued, active:rescued.includes(saved.active) ? saved.active : rescued[0] || null,
    purchases:finishes.filter(item => item.price > 0 && Array.isArray(saved.purchases) && saved.purchases.includes(item.id)).map(item => item.id),
    paint:'silver', trail:'blue', credited:Array.isArray(saved.credited) ? saved.credited : [],
  };
  for (const item of finishes) {
    if (saved[item.slot] === item.id && hasFinish(state,item)) state[item.slot] = item.id;
  }
  return state;
}
export function flightStars(result) {
  return (Number.isSafeInteger(result.collected?.star) ? Math.max(0,result.collected.star) : 0) +
    (result.mode === 'assembly' && Number.isSafeInteger(result.correct) ? Math.max(0,Math.floor(result.correct / 3)) : 0);
}
export function creditFlight(state,result) {
  if (!result.id || !Number.isSafeInteger(result.level) || result.level < 1) return;
  state.distance = Math.max(state.distance,result.level);
  const stars = flightStars(result);
  if (stars && !state.credited.includes(result.id)) {
    state.credited.push(result.id);
    state.stars += stars;
  }
}
export function completeMission(state,ship) {
  if (!ship.hull) {
    if (state.distance >= ship.level && !state.badges.includes(ship.id)) state.badges.push(ship.id);
    return;
  }
  if (state.distance < ship.level || state.rescued.includes(ship.id)) return;
  state.rescued.push(ship.id);
  state.active = ship.id;
}
export function fitFinish(state,item) {
  if (!state.active) return;
  if (!hasFinish(state,item)) {
    if (item.level || state.stars < item.price) return;
    state.stars -= item.price;
    state.purchases.push(item.id);
  }
  state[item.slot] = item.id;
}
export function shipArt(ship, state) {
  const color = id => finishes.find(item => item.id === id).color;
  return `<svg class="wing-art" viewBox="0 0 64 80" aria-hidden="true">
    <path d="M26 49Q23 64 32 78Q41 64 38 49Z" fill="${color(state.trail)}"/>
    <path d="M29 51 32 69 35 51Z" fill="#f3ffff"/>
    <path d="${ship.hull}" fill="${color(state.paint)}" stroke="#24455e" stroke-width="1.8" stroke-linejoin="round"/>
    <path d="${ship.panel}" fill="#f5ffff" opacity=".88"/>
    <path d="${ship.panel}" transform="translate(64) scale(-1 1)" fill="#365a76" opacity=".82"/>
    <path d="M32 13Q40 25 36 36L32 40 28 36Q24 25 32 13Z" fill="#214459" stroke="#e6fffb" stroke-width="1.3"/>
    <path d="M31 17Q27 24 29 29L33 22Z" fill="#93f3ec"/>
    <path d="m32 41 4 5-4 5-4-5Z" fill="#31536a"/>
  </svg>`;
}
