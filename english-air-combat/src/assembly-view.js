import { ASSEMBLY } from './config.js';
import { AssemblyDrag } from './assembly-drag.js';
import { AssemblyFlight } from './assembly-flight.js';
import { evilSprite,machineSprite,salvageSprite,salvagePreviews,novaSprite } from './assembly-art.js';
const escape=value=>String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const time=seconds=>{const value=Math.ceil(seconds);return String(Math.floor(value/60)).padStart(2,'0')+':'+String(value%60).padStart(2,'0');};

// 所有轮次的星球、碎片、回收机、飞机和炮弹均在开局预建。
export class AssemblyView {
  constructor(root,game,onChange){
    Object.assign(this,{root,game,onChange});this.flight=new AssemblyFlight(this);this.drag=new AssemblyDrag(this);
    root.addEventListener('click',event=>{
      const round=game.assembly,button=event.target.closest('[data-puzzle]');if(game.state!=='playing'||!round||round.introRemaining||!button||button.disabled)return;
      const action=button.dataset.puzzle;
      if(action==='submit')game.submitAssembly();
      else if(action==='fire')round.fire();
      else if(['meaning','enemy','clear'].includes(action))round[action](button.dataset.id);
      this.onChange();
    });
    this.observer=new ResizeObserver(()=>this.layout());this.observer.observe(root);
  }
  prepare(round){
    this.drag.cancel();this.observer.disconnect();this.observer.observe(this.root);this.round=round;this.lastVersion=-1;this.lastRoundIndex=-1;this.lastSecond=-1;
    this.root.style.setProperty('--escort-scale',ASSEMBLY.visuals.escortScale);
    const panels=round.rounds.map((content,index)=>{
      const stage=Math.floor(index/ASSEMBLY.roundsPerStage)+1;
      if(stage===1)return '<section class="assembly-round" data-round-index="'+index+'" hidden><div class="nova-board"><div class="nova-backdrop" aria-hidden="true">'+novaSprite(content.sceneSeed,content.hue)+'</div><div class="nova-scroll"><div class="nova-field" aria-label="拖拽碎片到中文释义拼词">'+content.fragments.map((item,part)=>'<button class="metal-fragment nova-fragment" data-puzzle="fragment" data-id="'+escape(item.id)+'" aria-label="拖动碎片 '+escape(item.text)+'">'+salvageSprite(part)+'<span class="fragment-label" lang="en">'+escape(item.text)+'</span></button>').join('')+content.meanings.map(entry=>'<section class="recovery-unit" data-puzzle="meaning" role="group" data-id="'+escape(entry.id)+'" aria-label="'+escape(entry.meaning)+'"><div class="collector-heading"><span class="collector-meaning">'+escape(entry.meaning)+'</span></div><div class="collector-answer" data-empty="true"><span class="drop-marker" hidden aria-hidden="true"></span></div></section>').join('')+'</div></div></div></section>';
      return '<section class="assembly-round" data-round-index="'+index+'" hidden><div class="escort-board"><div class="enemy-scroll"><div class="enemy-sky" aria-label="十二架邪恶飞机">'+content.enemies.map(enemy=>'<button class="evil-plane" data-puzzle="enemy" data-id="'+escape(enemy.id)+'">'+evilSprite(enemy.skin)+'<span class="enemy-word" lang="en">'+escape(enemy.text)+'</span><span class="attached-meaning"></span></button>').join('')+'</div></div><div class="cannon-dock"><button class="meaning-cannon" data-puzzle="fire" aria-label="炮弹机，点击发射中文释义"><span class="ammo-caption"></span><span class="cannon-pivot">'+machineSprite(true)+'</span></button></div><svg class="aim-guide" aria-hidden="true"><line/></svg><span class="meaning-shell" hidden></span></div></section>';
    });
    this.root.innerHTML='<header class="assembly-heading"><h2 id="assembly-title"></h2><div class="assembly-clock">'+(this.wingMarkup||'')+'<strong role="timer" id="assembly-timer"></strong></div></header>'+panels.join('')+'<div class="metal-fragment nova-drag-ghost" hidden aria-hidden="true">'+salvagePreviews()+'<span class="fragment-label" lang="en"></span></div><footer class="assembly-footer"><div><span id="assembly-selection" aria-live="polite"></span><button class="text-button" data-puzzle="clear">清空拼接</button></div><button class="primary-button" data-puzzle="submit" id="assembly-submit">提交验证</button></footer>';
    this.views=[...this.root.querySelectorAll('.assembly-round')].map(element=>({element,fragments:[...element.querySelectorAll('.nova-fragment')],collectors:[...element.querySelectorAll('.recovery-unit')],enemies:[...element.querySelectorAll('.evil-plane')]}));
    for(const field of this.root.querySelectorAll('.nova-scroll,.enemy-scroll,.enemy-sky'))this.observer.observe(field);
    this.flight.prepare();
  }
  layout(){
    if(!this.round||!this.activeView||this.root.hidden)return;
    if(this.round.stage===1)this.layoutFragments();else this.layoutEnemies();
    this.flight.measure();this.flight.update();
  }
  layoutFragments(){this.drag.layout();}
  layoutEnemies(){
    const scroll=this.activeView.element.querySelector('.enemy-scroll'),field=this.activeView.element.querySelector('.enemy-sky'),width=scroll.clientWidth;if(!width)return;
    const columns=width>=720?4:3,rows=Math.ceil(this.round.enemies.length/columns),cellWidth=width/columns;
    for(const node of this.activeView.enemies)node.style.width=(cellWidth*.88)+'px';
    const wordHeight=Math.max(...this.activeView.enemies.map(node=>node.querySelector('.enemy-word').scrollHeight)),meaningFont=width>=720?14:13;
    const meaningHeight=Math.ceil(Math.max(...this.round.meanings.map(entry=>entry.meaning.length))*meaningFont/(cellWidth*.88-10))*meaningFont*1.3;
    const preferredModel=84*ASSEMBLY.visuals.escortScale,modelHeight=Math.max(ASSEMBLY.visuals.enemyMinModelHeight,Math.min(preferredModel,scroll.clientHeight/rows*.92-wordHeight-meaningHeight-8));
    const minimumRow=(wordHeight+meaningHeight+modelHeight+8)/.92,rowHeight=Math.max(minimumRow,Math.min(ASSEMBLY.visuals.enemyRowHeight,scroll.clientHeight/rows)),height=Math.max(scroll.clientHeight,rows*rowHeight);
    field.style.height=height+'px';field.style.setProperty('--enemy-model-height',modelHeight+'px');field.style.setProperty('--attachment-height',meaningHeight+'px');
    this.enemyLayout={width,height,columns,rows,cellWidth};
    this.activeView.enemies.forEach((node,index)=>{node.style.height=(height/rows*.92)+'px';});
  }
  render(){
    this.drag.check();
    const round=this.game.assembly,visible=!!round&&['playing','paused'].includes(this.game.state);this.root.hidden=!visible;if(!visible)return;
    if(this.round!==round)this.prepare(round);
    let changedRound=false;
    if(this.lastRoundIndex!==round.roundIndex){
      if(this.activeView)this.activeView.element.hidden=true;this.activeView=this.views[round.roundIndex];this.activeView.element.hidden=false;this.lastRoundIndex=round.roundIndex;this.lastVersion=-1;this.lastSecond=-1;changedRound=true;
    }
    const intro=round.introRemaining>0;
    this.root.dataset.stage=round.stage;this.root.dataset.intro=String(intro);this.root.dataset.motion=this.flight.still?'still':this.game.state==='playing'?'running':'paused';this.root.inert=this.game.state!=='playing';
    const second=Math.ceil(round.remaining);if(this.lastSecond!==second){this.root.querySelector('#assembly-timer').textContent=time(round.remaining);this.lastSecond=second;}
    if(this.lastVersion!==round.version){
      this.lastVersion=round.version;
      const title=round.stage===1?'超新星爆发':'护航编队';this.root.querySelector('#assembly-title').textContent=title+' · '+(round.roundIndex+1)+' / '+round.rounds.length;
      const parts=round.stage===1?(round.assignments.get(round.pending)||[]):[];
      if(round.stage===1)this.drag.render();
      for(const node of this.activeView.enemies){
        const id=node.dataset.id,linked=round.assignments.get(id)?.[0],meaning=linked?round.entries.find(entry=>'zh:'+entry.id===linked)?.meaning:'';
        node.hidden=round.removedMeteors.has(id);node.classList.toggle('aimed',round.pending===id);node.classList.toggle('tagged',!!linked);node.disabled=intro||!!round.shot;node.querySelector('.attached-meaning').textContent=meaning||'';node.setAttribute('aria-pressed',String(round.pending===id));
        node.setAttribute('aria-label',node.querySelector('.enemy-word').textContent+(meaning?'，已贴中文 '+meaning+'，点击回收':'，点击瞄准'));
      }
      const cannon=this.activeView.element.querySelector('.meaning-cannon');
      if(cannon){
        cannon.classList.toggle('locked',!!round.pending||!!round.shot);
        const ammo=round.shot?.meaning||round.ammunition;cannon.disabled=intro||!!round.shot||!ammo;cannon.querySelector('.ammo-caption').textContent=ammo?.meaning||'';
        this.activeView.element.querySelector('.meaning-shell').textContent=round.shot?.meaning.meaning||'';
      }
      const submit=this.root.querySelector('#assembly-submit');submit.disabled=!round.allAssigned;submit.textContent='提交验证 · '+round.checksLeft+'次';
      this.root.querySelector('#assembly-selection').textContent=!intro&&round.stage===2?(round.assignments.size+round.solved.size)+' / '+round.entries.length:'';
      const clear=this.root.querySelector('[data-puzzle="clear"]');clear.textContent=round.stage===1?'清空拼接':'取消瞄准';clear.disabled=intro||!!round.shot||(round.stage===1?!parts.length:!round.pending);
    }
    if(changedRound)this.layout();this.flight.update();
  }
}
