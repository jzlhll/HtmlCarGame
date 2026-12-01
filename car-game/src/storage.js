import { LEVEL_NAMES, SEASONS, MAX_RANK, RULES_VERSION, CAR_COLORS, DEFAULT_CAR_COLOR } from './config.js';
const KEY='htmlCarGame.save.v1';
const COLOR_KEY='htmlCarGame.color.v1';
const SCHEMA_VERSION=2;
const defaults=()=>({schemaVersion:SCHEMA_VERSION,rulesVersion:RULES_VERSION,updatedAt:null,unlockedLevel:1,leaderboard:[]});
const number=v=>typeof v==='number'&&Number.isFinite(v)&&v>=0;
const validRun=r=>r&&typeof r.runId==='string'&&r.runId.length<100&&number(r.runSeed)&&(SEASONS.includes(r.startSeason)||r.startSeason==='火山'||(r.level>=4&&LEVEL_NAMES[r.level-1]===r.startSeason&&typeof r.startSeason==='string'))&&r.rulesVersion===RULES_VERSION&&typeof r.endedAt==='string'&&Number.isFinite(Date.parse(r.endedAt))&&['death','quit','complete','timeout'].includes(r.endReason)&&number(r.distanceMeters)&&number(r.activeSeconds)&&Number.isInteger(r.highestRank)&&r.highestRank>=1&&r.highestRank<=MAX_RANK&&Array.isArray(r.eatenByType)&&r.eatenByType.length===MAX_RANK&&r.eatenByType.every(v=>number(v)&&Number.isInteger(v))&&(r.deathCause===null||typeof r.deathCause==='string');
const order=(a,b)=>b.score-a.score||b.distanceMeters-a.distanceMeters||Date.parse(a.endedAt)-Date.parse(b.endedAt);
// 读档与写回前采用相同的校验，旧榜单中的最高关卡也参与进度合并。
function readCurrentSave(data){
  if(data?.schemaVersion!==SCHEMA_VERSION||data.rulesVersion!==RULES_VERSION||
    !Array.isArray(data.leaderboard)||data.leaderboard.length>10||!data.leaderboard.every(validRun)){
    throw new Error('Invalid save');
  }
  let unlocked=Number.isInteger(data.unlockedLevel)?data.unlockedLevel:1;
  for(const run of data.leaderboard){
    run.score=Math.floor(run.distanceMeters);
    if(Number.isInteger(run.level)&&run.level>=1&&run.level<=LEVEL_NAMES.length){
      unlocked=Math.max(unlocked,run.level+(run.endReason==='complete'?1:0));
    }
  }
  return {...defaults(),updatedAt:data.updatedAt||null,leaderboard:data.leaderboard.sort(order),
    unlockedLevel:Math.max(1,Math.min(LEVEL_NAMES.length,unlocked))};
}
const olderRules=data=>(data?.schemaVersion===1||data?.schemaVersion===SCHEMA_VERSION)&&
  Number.isInteger(data.rulesVersion)&&data.rulesVersion>=1&&data.rulesVersion<RULES_VERSION;
export class SaveStore {
  constructor(){this.data=defaults();this.warning='';this.blocked=false;this.load();}
  load(){
    try {
      const raw=localStorage.getItem(KEY);
      if(raw===null){this.data=defaults();this.warning='';this.blocked=false;return;}
      const data=JSON.parse(raw);
      // 已知结构的旧规则成绩不混排；原子重写，新版本或未知结构继续保护原档。
      const migrate=olderRules(data);
      this.data=migrate?defaults():readCurrentSave(data);
      this.warning='';this.blocked=false;
      if(migrate)this.write();
    }catch{
      this.blocked=true;
      this.warning='本机记录暂时无法读取，本次仍可游玩。需要时可重置本游戏记录。';
    }
  }
  unlock(level){
    if(level<=this.data.unlockedLevel)return;
    this.data.unlockedLevel=level;
    this.write();
  }
  write(){
    if(this.blocked)return false;
    try{
      const raw=localStorage.getItem(KEY);
      if(raw!==null){
        const previous=JSON.parse(raw);
        if(!olderRules(previous)){
          const stored=readCurrentSave(previous),records=new Map(stored.leaderboard.map(run=>[run.runId,run]));
          for(const run of this.data.leaderboard)records.set(run.runId,run);
          this.data.leaderboard=[...records.values()].sort(order).slice(0,10);
          this.data.unlockedLevel=Math.max(this.data.unlockedLevel,stored.unlockedLevel);
        }
      }
      this.data.updatedAt=new Date().toISOString();localStorage.setItem(KEY,JSON.stringify(this.data));this.warning='';return true;}
    catch{this.warning='浏览器未能保存记录，本次成绩和解锁进度暂留在当前页面。';return false;}
  }
  record(run){
    if(this.lastRunId===run.runId||this.data.leaderboard.some(r=>r.runId===run.runId))return;
    this.lastRunId=run.runId;
    this.data.leaderboard=[...this.data.leaderboard,run].sort(order).slice(0,10);
    this.write();
  }
  reset(){
    this.data=defaults();
    try{localStorage.removeItem(KEY);localStorage.setItem(KEY,JSON.stringify(this.data));this.blocked=false;this.warning='';return true;}
    catch{this.blocked=true;this.warning='记录未能重置，浏览器存储仍不可用；可以继续游玩。';return false;}
  }
  // 座驾颜色单独存放，不进入排行榜存档校验；读取失败时回落默认绿色。
  getColor(){
    try{const id=localStorage.getItem(COLOR_KEY);return CAR_COLORS.some(c=>c.id===id)?id:DEFAULT_CAR_COLOR;}
    catch{return DEFAULT_CAR_COLOR;}
  }
  setColor(id){
    if(!CAR_COLORS.some(c=>c.id===id))return false;
    try{localStorage.setItem(COLOR_KEY,id);return true;}
    catch{return false;}
  }
  static get key(){return KEY;}
}
