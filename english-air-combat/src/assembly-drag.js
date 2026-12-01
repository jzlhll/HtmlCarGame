import { ASSEMBLY } from './config.js';
import { createRandom } from './random.js';

// 复用预建碎片进行拖拽；松手前只显示预览，不改写拼词。
export class AssemblyDrag {
  constructor(view){
    this.view=view;this.root=view.root;this.game=view.game;this.active=null;this.frame=null;
    this.root.addEventListener('pointerdown',event=>this.start(event));
    this.root.addEventListener('pointermove',event=>this.move(event));
    this.root.addEventListener('pointerup',event=>this.end(event));
    this.root.addEventListener('pointercancel',()=>this.cancel());
    this.root.addEventListener('lostpointercapture',()=>this.cancel());
    window.addEventListener('blur',()=>this.cancel());
    document.addEventListener('visibilitychange',()=>{if(document.hidden)this.cancel();});
  }
  check(){
    const drag=this.active,round=this.game.assembly;
    if(drag&&(this.game.state!=='playing'||round!==drag.round||round.roundIndex!==drag.roundIndex||round.version!==drag.version||round.done))this.cancel();
  }
  layout(){
    const view=this.view.activeView,round=this.game.assembly,scroll=view.element.querySelector('.nova-scroll'),field=view.element.querySelector('.nova-field'),width=scroll.clientWidth,viewport=scroll.clientHeight;
    if(!width||!viewport)return;
    const key=width+':'+viewport+':'+this.game.touchMode;if(view.scatterKey===key)return;view.scatterKey=key;this.cancel();
    const options=ASSEMBLY.scatter,preferred=this.game.touchMode?ASSEMBLY.visuals.touchFragmentFont:ASSEMBLY.visuals.fragmentFont;
    const collectorWidth=Math.min(width-options.gap*2,Math.max(options.collectorWidth[0],Math.min(options.collectorWidth[1],width*options.collectorWidthRatio)));
    this.root.style.setProperty('--assembled-height',options.assembledHeight+'px');this.root.style.setProperty('--assembled-font',(this.game.touchMode?ASSEMBLY.visuals.touchAssembledFont:ASSEMBLY.visuals.assembledFont)+'px');
    const boxes=view.collectors.map(node=>{
      node.style.width=collectorWidth+'px';
      const height=node.querySelector('.collector-heading').offsetHeight+options.assembledHeight+12;node.style.height=height+'px';return {node,w:collectorWidth,h:height};
    });
    const fragments=view.fragments.map(node=>{
      const length=node.querySelector('.fragment-label').textContent.length,w=Math.min(options.fragmentWidth[1],Math.max(options.fragmentWidth[0],length*preferred*.62+20)),h=options.fragmentHeight;
      const font=Math.min(preferred,(w-16)/Math.max(1,length)/.62);node.style.setProperty('--loose-width',w+'px');node.style.setProperty('--loose-height',h+'px');node.style.setProperty('--loose-font',font+'px');
      return {node,w,h};
    });
    boxes.push(...fragments);
    let height=Math.max(viewport,boxes.reduce((sum,box)=>sum+(box.w+options.gap)*(box.h+options.gap),0)/(width*options.fillRatio)),positions;
    // 空间不足时只增大局部滚动区，不允许释义或碎片互相遮挡。
    for(let pass=0;pass<12;pass++){
      const random=createRandom(round.sceneSeed),placed=[];positions=new Map();
      for(const box of boxes){
        let point=null;
        for(let attempt=0;attempt<options.attempts;attempt++){
          const x=options.gap+random()*Math.max(0,width-box.w-options.gap*2),y=options.gap+random()*Math.max(0,height-box.h-options.gap*2);
          if(placed.some(other=>x<other.x+other.w+options.gap&&x+box.w+options.gap>other.x&&y<other.y+other.h+options.gap&&y+box.h+options.gap>other.y))continue;
          point={x,y,w:box.w,h:box.h};break;
        }
        if(!point)break;placed.push(point);positions.set(box.node,point);
      }
      if(positions.size===boxes.length)break;height*=1.2;
    }
    // 极窄窗口保留有界退路，仍使用种子决定横向位置。
    if(positions.size!==boxes.length){
      const random=createRandom(round.sceneSeed);let top=options.gap;positions=new Map();
      for(const box of boxes){positions.set(box.node,{x:options.gap+random()*Math.max(0,width-box.w-options.gap*2),y:top,w:box.w,h:box.h});top+=box.h+options.gap;}
      height=Math.max(viewport,top);
    }
    if(width<options.compactWidth){
      const random=createRandom(round.sceneSeed^0x5041434b),packed=[];
      for(const point of [...positions.values()].sort((a,b)=>a.y-b.y)){
        let top=options.gap+random()*options.gap;
        for(const other of packed)if(point.x<other.x+other.w+options.gap&&point.x+point.w+options.gap>other.x)top=Math.max(top,other.y+other.h+options.gap);
        point.y=top+random()*options.gap*.5;packed.push(point);
      }
      height=Math.max(viewport,...packed.map(point=>point.y+point.h+options.gap));
    }
    field.style.height=Math.ceil(height)+'px';
    for(const node of view.collectors){const point=positions.get(node);node.style.left=point.x+'px';node.style.top=point.y+'px';}
    this.view.fragmentPositions=view.fragments.map(node=>{const point=positions.get(node);return {x:point.x+point.w/2,y:point.y+point.h/2};});
    this.view.fieldSize={width,height,originY:viewport*.44};view.novaSettled=false;
    const motion=createRandom(round.sceneSeed^0x5350494e);this.view.fragmentMotion=fragments.map(()=>({delay:motion()*.045,arc:(motion()-.5)*.13,spin:(motion()-.5)*440}));
    const event=view.element.querySelector('.nova-event');event.style.top=viewport*.44+'px';event.style.setProperty('--nova-size',Math.min(240,width*.48,viewport*.72)+'px');event.style.setProperty('--nova-reach',Math.hypot(width,viewport)*.58+'px');
    this.positionLoose();
  }
  positionLoose(){
    if(this.game.assembly.introRemaining||!this.view.fragmentPositions)return;
    this.view.activeView.fragments.forEach((node,index)=>{
      if(node.classList.contains('attached'))return;
      const point=this.view.fragmentPositions[index];node.style.transform='translate3d('+point.x+'px,'+point.y+'px,0) translate(-50%,-50%)';node.style.visibility='visible';node.style.setProperty('--birth-spin','0deg');node.style.setProperty('--letter-reveal','1');
    });
  }
  render(){
    const round=this.game.assembly,view=this.view.activeView,field=view.element.querySelector('.nova-field'),owners=new Map();
    for(const [meaning,parts] of round.assignments)for(const id of parts)owners.set(id,meaning);
    for(const node of view.fragments){
      const id=node.dataset.id,owner=owners.get(id);node.hidden=round.removedFragments.has(id);node.disabled=!!round.introRemaining;node.classList.toggle('attached',!!owner);
      node.setAttribute('aria-label','拖动碎片 '+node.querySelector('.fragment-label').textContent+(owner?'，已拼接到 '+round.entries.find(entry=>entry.id===owner).meaning:''));
      if(!owner&&node.parentElement!==field)field.append(node);
    }
    for(const node of view.collectors){
      const id=node.dataset.id,parts=round.assignments.get(id)||[],answer=node.querySelector('.collector-answer');
      node.hidden=round.solved.has(id);node.classList.toggle('selected',id===round.pending);node.setAttribute('aria-current',String(id===round.pending));answer.dataset.empty=String(!parts.length);
      const children=[...answer.querySelectorAll('.nova-fragment')];
      if(children.length!==parts.length||children.some((child,index)=>child.dataset.id!==parts[index]))for(const part of parts)answer.append(view.fragments.find(fragment=>fragment.dataset.id===part));
    }
    this.positionLoose();
  }
  start(event){
    const round=this.game.assembly,node=event.target.closest('.nova-fragment');
    if(this.active||!event.isPrimary||event.button!==0||!node||node.disabled||this.game.state!=='playing'||!round||round.done||round.stage!==1||round.introRemaining)return;
    event.preventDefault();const rect=node.getBoundingClientRect();
    this.active={round,roundIndex:round.roundIndex,version:round.version,node,pointer:event.pointerId,startX:event.clientX,startY:event.clientY,x:event.clientX,y:event.clientY,grabX:event.clientX-rect.left,grabY:event.clientY-rect.top,width:rect.width,height:rect.height,moved:false,target:null,index:0};
    this.root.setPointerCapture(event.pointerId);
  }
  move(event){
    this.check();const drag=this.active;if(!drag||drag.pointer!==event.pointerId)return;
    event.preventDefault();drag.x=event.clientX;drag.y=event.clientY;
    if(!drag.moved&&Math.hypot(drag.x-drag.startX,drag.y-drag.startY)<ASSEMBLY.drag.threshold)return;
    if(!drag.moved){
      drag.moved=true;drag.node.classList.add('drag-source');const ghost=this.root.querySelector('.nova-drag-ghost');ghost.querySelector('.fragment-label').textContent=drag.node.querySelector('.fragment-label').textContent;
      const variant=drag.node.querySelector('.fragment-rock').dataset.variant;
      for(const art of ghost.querySelectorAll('.fragment-rock'))art.hidden=art.dataset.variant!==variant;
      ghost.style.width=drag.width+'px';ghost.style.height=drag.height+'px';ghost.style.fontSize=getComputedStyle(drag.node).fontSize;ghost.hidden=false;this.frame=requestAnimationFrame(time=>this.tick(time));
    }
    this.preview();
  }
  preview(){
    const drag=this.active;if(!drag?.moved)return;
    const ghost=this.root.querySelector('.nova-drag-ghost');ghost.style.left=(drag.x-drag.grabX)+'px';ghost.style.top=(drag.y-drag.grabY)+'px';
    drag.target=null;
    for(const node of this.view.activeView.collectors){
      const rect=node.getBoundingClientRect(),inside=!node.hidden&&drag.x>=rect.left&&drag.x<=rect.right&&drag.y>=rect.top&&drag.y<=rect.bottom;
      node.classList.toggle('drop-target',inside);const marker=node.querySelector('.drop-marker');marker.hidden=!inside;if(!inside)continue;
      const answer=node.querySelector('.collector-answer'),parts=[...answer.querySelectorAll('.nova-fragment')].filter(part=>part!==drag.node),bounds=answer.getBoundingClientRect();
      let index=parts.findIndex(part=>{const box=part.getBoundingClientRect();return drag.x<box.left+box.width/2;});if(index<0)index=parts.length;
      const next=parts[index]?.getBoundingClientRect(),previous=parts[index-1]?.getBoundingClientRect(),left=next?next.left:previous?previous.right:bounds.left+8;
      marker.style.left=(left-bounds.left+answer.scrollLeft)+'px';drag.target=node.dataset.id;drag.index=index;
    }
  }
  tick(time){
    this.frame=null;this.check();const drag=this.active;if(!drag?.moved)return;
    const dt=drag.lastTime?Math.min(.05,(time-drag.lastTime)/1000):0;drag.lastTime=time;
    const scroll=this.view.activeView.element.querySelector('.nova-scroll'),rect=scroll.getBoundingClientRect(),{edge,scrollSpeed}=ASSEMBLY.drag;
    if(drag.x>=rect.left&&drag.x<=rect.right&&drag.y>=rect.top&&drag.y<=rect.bottom){
      const direction=drag.y<rect.top+edge?-1+(drag.y-rect.top)/edge:drag.y>rect.bottom-edge?1-(rect.bottom-drag.y)/edge:0;
      scroll.scrollTop+=direction*scrollSpeed*dt;
    }
    if(drag.target){
      const answer=this.view.activeView.collectors.find(node=>node.dataset.id===drag.target).querySelector('.collector-answer'),bounds=answer.getBoundingClientRect();
      const direction=drag.x<bounds.left+edge?-1:drag.x>bounds.right-edge?1:0;answer.scrollLeft+=direction*scrollSpeed*dt;
    }
    this.preview();this.frame=requestAnimationFrame(next=>this.tick(next));
  }
  end(event){
    this.check();const drag=this.active;if(!drag||drag.pointer!==event.pointerId)return;
    if(drag.moved){drag.x=event.clientX;drag.y=event.clientY;this.preview();}
    const target=drag.target,index=drag.index;this.cancel();
    if(target&&drag.round.placeFragment(drag.node.dataset.id,target,index))this.view.onChange();
  }
  cancel(){
    const drag=this.active;this.active=null;if(this.frame!==null)cancelAnimationFrame(this.frame);this.frame=null;
    if(!drag)return;
    drag.node.classList.remove('drag-source');const ghost=this.root.querySelector('.nova-drag-ghost');if(ghost)ghost.hidden=true;
    for(const node of this.view.activeView?.collectors||[]){node.classList.remove('drop-target');node.querySelector('.drop-marker').hidden=true;}
    if(this.root.hasPointerCapture(drag.pointer))this.root.releasePointerCapture(drag.pointer);
  }
}
