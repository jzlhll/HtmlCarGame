import { ROUTE_LENGTH,campaignLevels,missions,chapterName,stationName,craft,finishes,hasFinish,shipArt,completeMission,fitFinish,flightStars } from './expedition.js';

const points = [[26,86],[77,59],[129,74],[180,33],[231,55],[282,36],[334,62]];
const lastSector = distance => Math.max(0,Math.ceil(distance / ROUTE_LENGTH)-1);
const button = (action,label,attributes='') => '<button class="secondary-button" data-action="voyage-'+action+'" '+attributes+'>'+label+'</button>';

const landmarks = {
  '桥梁':'M3 28h42M9 28V12m30 16V12M4 23q5-2 5-11 15 18 30 0 0 9 6 11M17 21v7m14-7v7M3 34q5-3 10 0t10 0 10 0 12 0',
  '灯塔':'M14 34h20l-4-20H18zM17 14V8h14v6M15 8l9-5 9 5M19 24h10M6 10l7 1m22 0 7-2',
  '车站':'M12 25V12q0-5 5-5h14q5 0 5 5v13q0 3-3 3H15q-3 0-3-3zM13 17h22M24 9v8M17 23h2m10 0h2M17 29l-6 7m20-7 6 7M15 32h18',
  '港口':'M4 23h36l-6 7H11zM15 22v-7h15v7M24 14V6l9 4-9 2M3 34q5-3 10 0t10 0 10 0 12 0',
  '隧道':'M4 30l10-17 9-9 12 11 9 15zM17 30V22a7 7 0 0 1 14 0v8M21 26l-5 10m11-10 5 10',
  '机场':'M3 32h42M7 34v2m32-2v2M21 22l-11-8 3-2 13 5 11-9q4-3 5 0L29 23l-9 4-6-3 1-2z',
};
// 航段徽章的中心图案来自该段委托，外圈和绶带统一，便于收藏时辨认。
const badgeMarks={
  云海邮路:'M-9-6H9V6H-9ZM-9-5 0 2 9-5', 冰川救护:'M-3-9H3V-3H9V3H3V9H-3V3H-9V-3H-3Z',
  潮汐观测:'M-10-4Q-5-9 0-4T10-4M-10 3Q-5-2 0 3T10 3M-9 9H9', 夜航测绘:'M0-10 4-2 0 8-4 2ZM-8 8 8-8',
  温室播种:'M0 9V0M0 3Q-10 3-9-7 0-6 0 3ZM1 0Q1-8 10-8 10 0 1 0Z', 轨道修桥:'M-10 5H10M-8 5V-7Q0 5 8-7V5M0 0V5',
  风筝探空:'M0-10 8-4 1 4-7-4ZM1 4Q6 8 3 10', 森林巡护:'M-1-10-8 0H-5L-10 6H7L2 0H5ZM-1 6V10',
  光谱测量:'M-4-8 4 6H-10ZM-11-1H-7M2-1 10-6M4 2 11 2M4 5 10 9', 云港供水:'M0-10Q-6-2-7 2a7 7 0 0 0 14 0Q6-2 0-10Z',
  极夜接力:'M-3 1H4L1 10ZM-5-2Q-7-6-1-10-2-5 2-4L5-7Q8-1 3 0H-2Z', 浮岛架线:'M-8 8-5-8-1 8M3 8 6-8 10 8M-5-6Q0 2 6-6',
  鲸歌寻声:'M-10-1Q0-6 5 0L10-4 9 2 4 4Q-4 10-10-1ZM-4-5V-8M-1-6 1-9', 钟塔校时:'M0-9A9 9 0 1 1-.1-9ZM0-6V0L4 3',
  飞行医送:'M-9-4 0-1 9-4 5 3H-5ZM0-8V-3M-3-6H3', 古迹勘察:'M-9-4 0-9 9-4ZM-8 7H8M-5-2V5M0-2V5M5-2V5',
  海上导航:'M0-10V7M-7 0A7 7 0 0 0 7 0M-8 0l1 3 3-2M8 0 7 3 4 1M-3-6H3', 气象追云:'M-7 3Q-12-2-6-4 -3-12 4-6 12-6 9 2ZM-5 6-7 9M2 6 0 9',
  沙海取样:'M-5-9H5M-3-8V-2L-8 7Q0 11 8 7L3-2V-8M-5 4H5', 山间电台:'M-5 8 0-4 5 8ZM-7-2Q-10-5-7-8M7-2Q10-5 7-8',
  群岛送粮:'M-5 9 5-9M-2 4Q-8 3-7-2 0 0-2 4ZM2-2Q8-5 9-2 5 3 0 2', 寒星除霜:'M-8-5 8 5M-8 5 8-5M0-10V10M-3-8 0-5 3-8M-3 8 0 5 3 8',
  珊瑚护航:'M0 9V-8M0 3-6-1-7-6M0-1 6-4 7-9M-5 0-9 0M4-3 4-8', 山火预警:'M-8 4Q-9-1-4-5L-3 0Q2-3 1-10 11-3 8 4Q5 12-3 9Z',
  曙光供电:'M-9 5H9M-6 3a6 6 0 0 1 12 0M0-7V-10M-7-5-9-7M7-5 9-7M-5 9H5',
  流星记录:'M-10 5 0-5M-6 9 3 0M5-8 7-4 11-3 8 0 8 4 4 2 0 3 1-1-1-4 3-5Z',
  深空接驳:'M-9-6H-5V-2H5V-6H9V6H5V2H-5V6H-9Z', 群星归队:'M0-9 3-3 9-2 4 2 5 8 0 5-5 8-4 2-9-2-3-3Z'
};
function badgeArt(mission){
  return `<svg viewBox="-18 -19 36 42" aria-hidden="true" class="voyage-badge"><path d="m-11 7 2 15 9-6 8 6 3-15Z" fill="#d47c70"/><path d="m0-17 13 6 3 14-8 10H-8L-16 3l3-14Z" fill="#ad8248" stroke="#ffdc8d" stroke-width="2"/><circle r="11.8" fill="#294e68"/><path d="${badgeMarks[mission.name]}" fill="none" stroke="#c1fff1" stroke-width="1.9" stroke-linejoin="round" stroke-linecap="round"/></svg>`;
}

function landmark(name){
  return '<svg viewBox="0 0 48 40" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><path d="'+landmarks[name]+'"/></svg>';
}

// 航段端点是带船坞的空间站，中继点使用双翼卫星，其余保留轻量航标。
const outpost='<path d="m-13 3 6-5h14l6 5-7 3H-6Z" fill="#789ab1" stroke="#bdeee8"/><path d="M-6 0a6 6 0 0 1 12 0Z" fill="#80e4df"/><path d="M-8 5v4m16-4v4M0-6v-4" stroke="#ffd183" stroke-width="2"/>';
const relay='<path d="m-14-4 9-2v7l-9 2Zm19-2 9-2v7L5 1Z" fill="#7a9bcf" stroke="#a6e8ea"/><path d="m-5-2 4-4 6 3v6L0 6l-5-3Z" fill="#ffd080" stroke="#554962"/>';
function chart(sector,distance,arrival,reducedMotion,extend=false) {
  const start = sector * ROUTE_LENGTH;
  let lines = '', nodes = '', flight = '';
  points.forEach(([x,y],i) => {
    const level = start+i, reached = level <= distance, arriving = level === arrival && i > 0;
    if (i > 0) {
      const [px,py] = points[i-1];
      lines += '<path class="route-line '+(reached?'charted ':'')+(arriving&&extend&&!reducedMotion?'arriving':'')+'" pathLength="1" d="M'+px+' '+py+' L'+x+' '+y+'"/>';
      if (arriving && !reducedMotion) {
        flight = '<g class="arrival-plane" transform="translate('+x+' '+y+')"><animateTransform attributeName="transform" type="translate" from="'+px+' '+py+'" to="'+x+' '+y+'" dur="1.7s" fill="freeze"/><path d="m0 -8 3 7 4 5 -7 -2 -7 2 4 -5Z"/></g>';
      }
    }
    const building=i===0||i===ROUTE_LENGTH?outpost:i===3?relay:'';
    const marker=building?`<g class="station-building" transform="translate(${x} ${y})">${building}</g>`:
      `<circle cx="${x}" cy="${y}" r="3.5"/>`;
    const here=level===distance?`<path d="m${x-4} ${y-15} 4 5 4-5Z" fill="#ffe09a"/>`:'';
    nodes += '<g class="star-node '+(reached?'charted ':'')+(level===distance?'current':'')+'"><title>'+stationName(level)+'</title>'+marker+here+'<text x="'+x+'" y="'+(y+21)+'">'+(level||'起点')+'</text></g>';
  });
  return '<svg class="route-chart" viewBox="0 0 360 117" role="img" aria-label="第 '+(start+1)+' 至 '+(start+6)+' 关航线，已抵达'+stationName(distance)+'">'+lines+nodes+flight+'</svg>';
}

export function homeChart(distance) {
  return chart(lastSector(distance),distance,null,true);
}

export function arrivalMarkup(result,settings) {
  const level=result.level,ship=missions.find(item=>item.level===level),stars=flightStars(result);
  const reward=result.newStation&&finishes.find(item=>item.level===level);
  const rewards=[stars?'★ +'+stars:'',reward?'解锁'+(reward.slot==='paint'?'涂装':'尾焰')+' · '+reward.name:''].filter(Boolean).join('　');
  return '<button class="arrival-chart-link" data-action="voyage-arrival-map" aria-label="查看远征星图">'+
    chart(lastSector(level),level,level,settings.reducedMotion,result.newStation)+'<small>查看远征星图 ↗</small></button>'+
    '<p class="arrival-name">'+(result.newStation?'首次抵达':'再次抵达')+' · '+stationName(level)+'</p>'+
    (rewards?'<p class="voyage-reward">'+rewards+'</p>':'')+
    (ship?button('signal','接听黑匣子 · '+ship.name,'data-id="'+ship.id+'"'):'');
}

export class ExpeditionView {
  constructor(ui) {
    this.ui=ui;
    this.sector=0;
    this.busy=false;
    this.signal=null;
  }
  get state(){return this.ui.storage.expedition;}
  get reducedMotion(){return this.ui.storage.settings.reducedMotion;}
  show(mode,html){
    this.ui.dialog(mode,html);
    this.ui.render();
  }
  open(page) {
    if(!this.state || !['menu','won'].includes(this.ui.game.state))return;
    this.sector=lastSector(this.state.distance);
    if(page==='map')this.map();else this.hangar();
  }
  leave(){
    this.ui.speech.stop();
    if(this.ui.game.state==='won')this.ui.result();else this.ui.home();
  }
  navigation(other,label) {
    const back=this.ui.game.state==='won'?'返回通关页':'返回首页';
    return '<div class="voyage-nav">'+button(other,label)+button('exit',back)+'</div>';
  }
  map(){
    this.ui.speech.stop();
    const distance=this.state.distance,start=this.sector*ROUTE_LENGTH;
    const signals=missions.filter(ship=>ship.level>start&&ship.level<=start+ROUTE_LENGTH);
    const stations=signals.map(ship=>{
      const label=stationName(ship.level)+' · '+ship.name;
      if(distance<ship.level)return '<span class="signal-locked">第 '+ship.level+' 关　'+label+'</span>';
      return button('signal',((ship.hull?this.state.rescued:this.state.badges).includes(ship.id)?'重听信号':'接听求救')+' · '+label,'data-id="'+ship.id+'"');
    }).join('');
    const stops=Array.from({length:ROUTE_LENGTH},(_,i)=>{
      const level=start+i+1;
      return '<li class="'+(level<=distance?'reached':'')+'"><small>'+level+'</small>'+stationName(level)+'</li>';
    }).join('');
    const sectorCount=Math.max(campaignLevels/ROUTE_LENGTH,Math.floor(distance/ROUTE_LENGTH)+1);
    const directory=Array.from({length:sectorCount},(_,sector)=>'<option value="'+sector+'" '+(sector===this.sector?'selected':'')+'>'+ (sector*ROUTE_LENGTH+1)+'–'+((sector+1)*ROUTE_LENGTH)+' · '+chapterName(sector)+'</option>').join('');
    this.show('expedition','<label class="chart-directory">'+campaignLevels+' 关航线 <select id="chapter-select">'+directory+'</select></label><span class="eyebrow">第 '+(this.sector+1)+' 航段 · '+(start+1)+'–'+(start+6)+' 关</span><h2>'+chapterName(this.sector)+'</h2>'+
      chart(this.sector,distance,null,this.reducedMotion)+'<p class="arrival-name">当前停靠 · '+stationName(distance)+'<small>下一站 · '+stationName(distance+1)+'</small></p>'+
      '<ol class="chart-stations" aria-label="本航段目的地">'+stops+'</ol><div class="voyage-paging">'+button('previous','上一航段',this.sector===0?'disabled':'')+button('following','下一航段',this.sector>=sectorCount-1?'disabled':'')+'</div>'+
      '<div class="signal-list">'+stations+'</div>'+this.navigation('hangar','前往机库'));
    document.getElementById('chapter-select').onchange=event=>{this.sector=Number(event.target.value);this.map();};
  }
  hangar() {
    this.ui.speech.stop();
    const state=this.state;
    const fleet=craft.map(ship=>{
      const owned=state.rescued.includes(ship.id),active=state.active===ship.id;
      const appearance=owned?state:{paint:'silver',trail:'blue'};
      return '<article class="hangar-ship '+(owned?'owned':'undiscovered')+'">'+shipArt(ship,appearance)+'<h3>'+ship.name+'</h3>'+
        (owned?button('equip',active?'伴飞中':'派出伴飞','data-id="'+ship.id+'" '+(active?'disabled':'')):
        state.distance>=ship.level?button('signal','前往救援','data-id="'+ship.id+'"'):'<small>第 '+ship.level+' 关<br>'+stationName(ship.level)+'</small>')+'</article>';
    }).join('');
    const badges=missions.filter(item=>state.badges.includes(item.id)).map(item=>
      '<li>'+badgeArt(item)+'<span>'+item.name+'</span></li>').join('');
    const options=['paint','trail'].map(slot=>'<fieldset class="finish-options"><legend>'+(slot==='paint'?'机身涂装':'引擎尾焰')+'</legend>'+
      finishes.filter(item=>item.slot===slot).map(item=>{
        const owned=hasFinish(state,item),equipped=state[slot]===item.id;
        const label=equipped?'已装备':owned?'可装备':item.level?'第 '+item.level+' 关解锁':'★ '+item.price;
        const disabled=!state.active||equipped||(!owned&&(item.level||state.stars<item.price));
        return button('fit','<i style="--swatch:'+item.color+'"></i>'+item.name+'<small>'+label+'</small>','data-id="'+item.id+'" '+(disabled?'disabled':''));
      }).join('')+'</fieldset>').join('');
    this.show('hangar','<div class="voyage-heading"><h2>僚机机库</h2><strong aria-label="五角星余额">★ '+state.stars+'</strong></div>'+
      '<p class="hangar-income">空战收集五角星，碎片关每答对三题获得一颗。</p><div class="hangar-fleet '+(this.reducedMotion?'':'in-motion')+'">'+fleet+'</div>'+options+'<h3>航段纪念章 · '+state.badges.length+' / '+(missions.length-craft.length)+'</h3>'+(badges?'<ul class="badge-cabinet">'+badges+'</ul>':'<p>完成第 42 关的云海邮路委托，获得第一枚纪念章。</p>')+this.navigation('map','查看星图'));
  }
  startSignal(id) {
    const ship=missions.find(item=>item.id===id);
    if(!ship||this.state.distance<ship.level)return;
    this.sector=lastSector(ship.level);
    this.signal=ship;
    this.signalStep(ship);
  }
  signalStep(step) {
    const ship=this.signal,locating=step===ship;
    this.transmission=step;
    const title=ship.hull?(locating?'定位':'接应')+'「'+ship.name+'」':ship.name+(locating?' · 定位机组':' · 执行委托');
    const instruction=locating?'听求救信号，选择僚机所在的位置。':'已在'+ship.targets[ship.answer]+'找到僚机。听机组请求，选择接应行动。';
    this.show('rescue','<span class="eyebrow">'+stationName(ship.level)+' · 黑匣子救援</span><h2>'+title+'</h2>'+
      '<p>'+instruction+'</p><div class="radio-controls">'+button('listen','▶ 重听信号')+button('caption','显示英文字幕','aria-expanded="false"')+'</div>'+
      '<p id="signal-caption" lang="en" hidden>'+step.clue+'</p><div class="rescue-targets">'+
      step.targets.map((name,i)=>button('target',(locating?landmark(name):'')+name,'data-index="'+i+'"')).join('')+
      '</div><p class="radio-feedback" role="status"></p>'+button('map','返回星图'));
    this.ui.speech.play(step.clue);
  }
  async change(mode,apply,after) {
    if(this.busy)return;
    const profile=this.ui.storage.profileKey();
    this.busy=true;
    try{
      await this.ui.storage.updateExpedition(apply);
      if(this.ui.dialogMode===mode&&this.ui.storage.profileKey()===profile)after();
      if(this.ui.storage.warning)this.ui.notice(this.ui.storage.warning);
    }catch(error){
      console.warn('Expedition save failed',error);
      this.ui.notice('远征进度暂未保存，请重试');
    }finally{this.busy=false;}
  }
  async handle(action,data) {
    if(this.busy || !this.state || !['menu','won'].includes(this.ui.game.state))return;
    const mode=this.ui.dialogMode;
    if(action==='exit'){this.leave();return;}
    if(action==='arrival-map'&&mode==='result'){
      this.sector=lastSector(this.ui.game.result.level);
      this.map();return;
    }
    if(action==='map'){this.map();return;}
    if(action==='hangar'){this.hangar();return;}
    if(action==='signal'){this.startSignal(data.id);return;}
    if(mode==='expedition'){
      if(action==='previous'&&this.sector>0)this.sector--;
      if(action==='following'&&this.sector<Math.max(campaignLevels/ROUTE_LENGTH-1,Math.floor(this.state.distance/ROUTE_LENGTH)))this.sector++;
      this.map();
    }else if(mode==='hangar'){
      if(action==='equip')await this.change(mode,state=>{
        if(state.rescued.includes(data.id))state.active=data.id;
      },()=>this.hangar());
      const item=finishes.find(option=>option.id===data.id);
      if(action==='fit'&&item)await this.change(mode,state=>fitFinish(state,item),()=>this.hangar());
    }else if(mode==='rescue'){
      const ship=this.signal,step=this.transmission;
      if(action==='listen')this.ui.speech.play(step.clue);
      if(action==='caption'){
        const caption=document.getElementById('signal-caption');
        caption.hidden=!caption.hidden;
        const control=document.querySelector('[data-action="voyage-caption"]');
        control.textContent=caption.hidden?'显示英文字幕':'收起英文字幕';
        control.setAttribute('aria-expanded',String(!caption.hidden));
      }
      if(action!=='target')return;
      const index=Number(data.index);
      if(index!==step.answer){
        document.querySelector('[data-action="voyage-target"][data-index="'+index+'"]').disabled=true;
        document.querySelector('.radio-feedback').textContent=step===ship?ship.targets[index]+'没有收到回应，再听一次。':'机组还需要帮助，再听一次请求。';
        return;
      }
      if(step===ship&&ship.request){this.signalStep(ship.request);return;}
      this.ui.speech.stop();
      await this.change(mode,state=>completeMission(state,ship),()=>{
        if(!ship.hull){
          this.show('rescue-return','<span class="eyebrow">'+stationName(ship.level)+'</span><h2>'+ship.name+' · 委托完成</h2>'+badgeArt(ship)+'<p>航段纪念章已收入机库。</p><div class="voyage-nav">'+button('hangar','查看收藏')+button('map','返回星图')+'</div>');
          return;
        }
        const leader={paint:'silver',trail:'blue'};
        this.show('rescue-return','<span class="eyebrow">'+stationName(ship.level)+'</span><h2>编队返航</h2>'+
          '<div class="rescue-formation '+(this.reducedMotion?'still':'')+'">'+shipArt(craft[1],leader)+shipArt(ship,this.state)+'</div>'+
          '<p>在'+ship.targets[ship.answer]+'接回了「'+ship.name+'」，已安全返回机库。</p><div class="voyage-nav">'+button('hangar','进入机库')+button('map','返回星图')+'</div>');
      });
    }
  }
}
