import { PORT, MOUNTAIN, LIGHTHOUSE, clamp, lerp } from './config.js';

// 任务关使用道路里程定位；行驶评分仍按玩家在所选路线实际经过的弧长累计。
export function planCourse(level,add){
  const straight=length=>add('straight',length,{lanes:3});
  const curve=(length,angle)=>add('curve',length,{lanes:3,angle:angle*Math.PI/180,advisory:level===5&&Math.abs(angle)>40});
  if(level===4){straight(PORT.finish+800);return;}
  if(level===5){
    for(let block=0;block<MOUNTAIN.finish/MOUNTAIN.block;block++){
      const side=block%2?-1:1;
      straight(165);curve(155,side*32);straight(55);
      curve(135,-side*47);curve(115,side*47);curve(125,-side*32);
    }
    straight(800);return;
  }
  for(let i=0;i<4;i++){straight(520);curve(240,18);curve(240,-18);}
  straight(1600);
}

export function mountainElevation(s,out){
  const phase=2*Math.PI*clamp(s,0,MOUNTAIN.finish)/MOUNTAIN.block;
  out.y=MOUNTAIN.rise*(1-Math.cos(phase))/2;
  out.grade=Math.PI*MOUNTAIN.rise/MOUNTAIN.block*Math.sin(phase);
  return out;
}

export class DrivingCourse {
  constructor(level){
    this.level=level;
    this.finish=level===4?PORT.finish:level===5?MOUNTAIN.finish:LIGHTHOUSE.finish;
    this.loaded=false;
    this.checked=0;
    this.delayDistance=0;
  }
  get nextStation(){return LIGHTHOUSE.stations[this.checked]+this.delayDistance;}
  advance(game,start=game.player){
    const p=game.player;
    if(this.level===4&&!this.loaded&&p.s>=PORT.loadingGate){
      this.loaded=true;game.notify('货箱已装车，开往码头');
    }
    if(this.level===6&&this.checked<LIGHTHOUSE.stations.length&&p.s>=this.nextStation){
      // 在检查线处插值，防止斜向驶入或驶出光门时用步末位置误判。
      const station=this.nextStation;
      const lateral=start.s<station?lerp(start.d,p.d,(station-start.s)/(p.s-start.s)):p.d;
      if(Math.abs(lateral-LIGHTHOUSE.offsets[this.checked])<=LIGHTHOUSE.gateWidth/2){
        this.checked++;
        game.notify(this.checked===LIGHTHOUSE.stations.length?'三站已点亮，开往灯塔':'检查通过，下一站已亮灯');
      }else{
        this.delayDistance+=LIGHTHOUSE.retryDistance;
        this.finish+=LIGHTHOUSE.retryDistance;
        game.notify('错过检查门，前方可补过');
      }
    }
    return p.s>=this.finish&&(this.level!==6||this.checked===LIGHTHOUSE.stations.length);
  }
  instruction(game){
    const s=game.player.s;
    if(this.level===4){
      if(!this.loaded)return '穿过装货门';
      for(const start of PORT.forks){
        if(s>=start-220&&s<start+100)return '← 仓库宽路　｜　装卸区近路 →';
        if(s>=start+100&&s<start+PORT.forkSpan)return game.player.route?'装卸区 · 留意慢车队':'仓库区 · 吞吃补气';
      }
      return this.finish-s<500?'穿过码头卸货门':'货箱在车上 · 开往码头';
    }
    if(this.level===5){
      const now=game.road.segment(s),ahead=game.road.segment(s+MOUNTAIN.warningDistance);
      if(now.advisory||ahead.advisory)return '连续弯 · 建议 '+MOUNTAIN.advisorySpeed+' km/h 以下';
      return game.road.elevation(s+80).grade>0?'前方上坡 · 加速爬坡':'前方下坡 · 控制车速';
    }
    if(this.checked===LIGHTHOUSE.stations.length)return '三站已点亮 · 驶向灯塔';
    return '检查站 '+(this.checked+1)+'/3 · '+['靠右','靠左','居中'][this.checked]+' · '+Math.max(0,Math.ceil((this.nextStation-s)/10)*10)+' 米';
  }
}
