import { fleetArt } from './fleet-art.js';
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
  {id:'crescent', name:'月牙', level:3, hull:'M8 16Q3 61 48 70Q93 61 88 16Q75 48 55 46L48 36 41 46Q21 48 8 16Z',
    clue:'Meet me under the bridge.', targets:['灯塔','桥梁','车站'], answer:1},
  {id:'swift', name:'雨燕', level:5, hull:'M48 3 55 42 86 79 59 66 57 80 49 70 39 86 40 62 10 76 39 39Z',
    clue:'My plane is beside the lighthouse.', targets:['港口','隧道','灯塔'], answer:2},
  {id:'manta', name:'星鳐', level:6, hull:'M48 14Q58 14 69 29Q83 39 94 39L82 58Q65 60 57 70L50 83 44 70Q31 61 14 64L2 40Q16 36 27 25Q39 14 48 14Z',
    clue:'Find me at the railway station.', targets:['车站','桥梁','机场'], answer:0},
  {id:'kestrel', name:'红隼', level:12, hull:'M16 16 29 23 31 50 40 45 48 25 56 45 65 50 67 23 80 16 85 30 76 74 63 85 64 64 51 59 48 68 45 59 32 64 33 85 20 74 11 30Z',
    clue:'I landed near the tunnel.', targets:['桥梁','隧道','机场'], answer:1,
    request:{clue:'My tank is empty. Bring me some fuel.',targets:['送水','送燃料','开灯'],answer:1}},
  {id:'hammer', name:'锤头', level:18, hull:'M7 16 18 8 78 8 89 16 84 36 60 39 60 53 68 58 68 77 58 86 38 86 28 77 28 58 36 53 36 39 12 36Z',
    clue:'Meet the repair ship at the port.', targets:['车站','机场','港口'], answer:2,
    request:{clue:'The radio is broken. Bring the spare radio.',targets:['取备用电台','送燃料','打开舱门'],answer:0}},
  {id:'petrel', name:'海燕', level:24, hull:'M46 17 54 22 57 36 74 29 89 33 92 47 80 58 60 55 55 64 54 78 64 85 53 86 48 81 42 87 31 86 41 77 39 56 18 60 4 51 6 36 16 27 36 36Z',
    clue:'Find the airport beyond the bridge.', targets:['机场','桥梁','港口'], answer:0,
    request:{clue:'It is too dark to land. Turn on the runway lights.',targets:['关舱门','启动电台','打开跑道灯'],answer:2}},
  {id:'beetle', name:'金甲', level:30, hull:'M43 20 44 9 48 3 52 9 53 20Q72 19 82 44L90 51 86 66 77 71Q69 88 50 87Q29 88 18 69L9 66 6 51 14 43Q24 21 43 20Z',
    clue:'The boxes are at the station next to the port.', targets:['隧道','车站','港口'], answer:1,
    request:{clue:'Leave the empty boxes. Load the box marked food.',targets:['装空箱','装工具箱','装食品箱'],answer:2}},
  {id:'albatross', name:'信天翁', level:36, hull:'M48 13 53 29 57 38 88 27 95 37 85 46 57 57 53 74 69 70 65 81 50 86 32 83 27 75 43 73 39 56 11 47 1 38 9 30 39 38Z',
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
  const color=id=>finishes.find(item=>item.id===id).color;
  return fleetArt(ship,color(state.paint),color(state.trail));
}
