import * as THREE from 'three';
import { PORT, MOUNTAIN, LIGHTHOUSE, VEHICLES, LEVELS, clamp } from './config.js';
import { assetGeometries } from './model-assets.js';
import { rockGeometry } from './model-surfaces.js';

const steel=0x335461, gold=0xffb648, ivory=0xf4e7bd, green=0x62f4ba;
const containerPaint=[0xbb5a42,0x398c90,0xc59442,0x536d89];

// 路侧构件按里程分批更新，批次间仅移动父节点；货箱独立跟随玩家。
export class CourseView {
  constructor(renderer){
    this.group=new THREE.Group();
    this.renderer=renderer;renderer.scene.add(this.group);
    const box=assetGeometries.get('vehicle/box');
    const solid=new THREE.MeshStandardMaterial({roughness:.83});
    this.batches={};
    for(const [name,geometry,material,capacity] of [
      ['box',box,solid,256],['lamp',box,new THREE.MeshBasicMaterial(),72],
      ['round',new THREE.CylinderGeometry(.44,.5,1,12),solid,8],['peak',rockGeometry(),solid,24],
    ]){
      const mesh=new THREE.InstancedMesh(geometry,material,capacity);
      mesh.setColorAt(0,new THREE.Color());mesh.count=0;mesh.frustumCulled=false;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
      this.group.add(mesh);this.batches[name]=mesh;
    }
    this.point={};this.color=new THREE.Color();this.signs=new Map();
    const signGeometry=new THREE.PlaneGeometry(9,1.7);
    for(const title of ['← 仓库宽路　｜　装卸区 →','装 货','卸 货','连续弯　95','山城终点','灯塔终点']){
      const canvas=document.createElement('canvas');canvas.width=512;canvas.height=96;
      const ctx=canvas.getContext('2d');ctx.fillStyle='#15464d';ctx.fillRect(0,0,512,96);
      ctx.strokeStyle='#ebdcb1';ctx.lineWidth=5;ctx.strokeRect(3,3,506,90);
      ctx.font='bold 43px system-ui, sans-serif';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillStyle='#fff2cb';ctx.fillText(title,256,50,490);
      const map=new THREE.CanvasTexture(canvas);map.colorSpace=THREE.SRGBColorSpace;
      renderer.renderer.initTexture(map);
      const mesh=new THREE.Mesh(signGeometry,new THREE.MeshBasicMaterial({map}));
      this.group.add(mesh);this.signs.set(title,mesh);
    }
    this.cargo=new THREE.Group();renderer.scene.add(this.cargo);
    for(const [w,h,l,y,z,color] of [[1.15,1,1.5,.6,0,0xd5813d],[1.18,.1,1.53,1.03,0,ivory],[.15,1.05,1.52,.61,0,steel]]){
      const part=new THREE.Mesh(box,new THREE.MeshStandardMaterial({color}));part.scale.set(w,h,l);part.position.set(0,y,z);this.cargo.add(part);
    }
    this.cargo.visible=false;
  }
  part(type,s,d,y,w,h,l,color,route=null){
    const mesh=this.batches[type],p=this.renderer.local(s,d,route,this.point);
    this.renderer.instance(mesh,mesh.count,p.x,p.y+y,p.z,w,h,l,p.heading);
    mesh.setColorAt(mesh.count++,this.color.setHex(color));
  }
  sign(text,s,d,y){
    const mesh=this.signs.get(text),p=this.renderer.local(s,d);
    mesh.visible=true;mesh.position.set(p.x,p.y+y,p.z);mesh.rotation.y=-p.heading;
  }
  arch(s,center,width,color,title){
    for(const side of [-1,1])this.part('box',s,center+side*(width/2+.2),2.7,.4,5.4,.55,steel);
    this.part('lamp',s,center,5.5,width+.8,.36,.65,color);
    this.part('lamp',s,center,.055,width,.06,.6,color);
    if(title)this.sign(title,s,center,6.6);
  }
  port(s,course){
    const road=this.renderer.road;
    for(let at=Math.max(0,Math.ceil((s-60)/48)*48);at<=s+480;at+=48){
      const i=at/48,fork=road.fork(at);
      for(const side of [-1,1]){
        const route=side===1?fork?.id:null,edge=road.branchCenter(at,route)+side*25;
        if(side===1&&at>PORT.finish-490)continue;
        const paint=containerPaint[(i+(side+1)*2)%4];
        this.part('box',at,edge,2,5,4,13,paint,route);
        if(i%3)this.part('box',at,edge,5.9,5,3.8,13,containerPaint[(i+1)%4],route);
        for(let j=-5;j<=5;j+=2)this.part('box',at+j,edge-side*2.5,2,.14,3.8,.16,steel,route);
      }
    }
    for(const start of PORT.forks){
      if(start>=s-40&&start<s+510){
        this.arch(start-22,0,24,gold,'← 仓库宽路　｜　装卸区 →');
      }
    }
    if(s<PORT.loadingGate+80)this.arch(PORT.loadingGate,0,24,green,'装 货');
    if(s+510>course.finish-500){
      this.part('box',course.finish-100,78,.03,120,.08,390,0x287984);
      this.part('box',course.finish,42,3.5,19,7,85,0x264257);
      this.part('box',course.finish+30,42,9,14,6,12,ivory);
      this.part('box',course.finish+30,42,12.3,14.3,1,13,steel);
      for(let i=0;i<4;i++)this.part('box',course.finish-26+i*13,42,8.5,12,4,11,containerPaint[i]);
      this.arch(course.finish,0,24,gold,'卸 货');
      this.part('box',course.finish,16,8,2,16,2,gold);
      this.part('box',course.finish,9,15.5,44,1.4,2,gold);
    }
  }
  mountain(s){
    for(let at=Math.max(0,Math.ceil((s-80)/70)*70);at<=s+510;at+=70){
      const i=at/70,side=i%2?1:-1;
      this.part('peak',at,side*(53+i%4*8),2,24,19+i%3*8,38,i%2?0x536c62:0x718071);
      this.part('peak',at,-side*96,6,30,34+i%4*6,49,0x586d72);
      if(i%3===0){
        this.part('box',at,-side*23,2.6,6,5.2,7,ivory);
        this.part('box',at,-side*23,5.4,7,.9,8,0x9e5641);
      }
      if(this.renderer.road.localSegment(at%this.renderer.road.length).advisory){
        this.part('box',at,side*12,1.15,.22,2.3,.22,steel);
        this.part('lamp',at,side*12,2.3,1.2,.36,.2,gold);
      }
    }
    for(let block=0;block<MOUNTAIN.finish;block+=MOUNTAIN.block){
      const at=block+MOUNTAIN.block/2-MOUNTAIN.warningDistance;
      if(at>=s-50&&at<=s+510){this.arch(at,0,24,gold,'连续弯　95');}
    }
    if(Math.abs(MOUNTAIN.finish-s)<510)this.arch(MOUNTAIN.finish,0,24,green,'山城终点');
  }
  night(s,course){
    for(let at=Math.max(0,Math.ceil((s-60)/24)*24);at<s+460;at+=24){
      for(const side of [-1,1]){
        const d=side*13;
        this.part('box',at,d,2.2,.18,4.4,.18,steel);
        this.part('lamp',at,d,4.5,.65,.4,.65,side>0?ivory:0x72c3da);
      }
    }
    if(course.checked<LIGHTHOUSE.stations.length){
      const gate=course.nextStation,center=LIGHTHOUSE.offsets[course.checked];
      if(gate>=s-80&&gate<s+460){
        this.arch(gate,center,LIGHTHOUSE.gateWidth,green);
        for(let i=1;i<=7;i++)this.part('lamp',gate-i*12,center,.06,.45,.08,4,green);
      }
    }
    // 远景沿真实终点方向投影，进入可视距离后灯塔与终点共用道路坐标。
    const end=this.renderer.local(course.finish+16,18),range=Math.hypot(end.x,end.z);
    const scale=Math.min(1,260/Math.max(1,range)),size=.46+.54*scale;
    const tower=(type,y,w,h,color)=>{
      const mesh=this.batches[type];
      this.renderer.instance(mesh,mesh.count,end.x*scale,(end.y+y)*size,end.z*scale,w*size,h*size,w*size);
      mesh.setColorAt(mesh.count++,this.color.setHex(color));
    };
    tower('round',7,7,14,ivory);tower('round',17,5.7,6,0xb45448);tower('round',23,5,6,ivory);
    tower('round',26.5,7,1,steel);tower('lamp',28.5,3.2,3.4,0xffdd83);tower('round',31,6,1.8,0xb45448);
    if(course.checked===LIGHTHOUSE.stations.length&&Math.abs(course.finish-s)<460)this.arch(course.finish,0,24,green,'灯塔终点');
  }
  update(station,course){
    this.group.visible=Boolean(course);
    if(!course)return;
    // 灯塔远景每十米调整透视，检查站切换立即刷新；固定景物每五十米更新。
    const step=course.level===6?10:50,s=Math.floor(station/step)*step;
    if(this.course!==course||this.station!==s||this.checked!==course.checked||this.finish!==course.finish){
      this.course=course;this.station=s;this.checked=course.checked;this.finish=course.finish;
      this.anchor=this.renderer.origin;
      this.rebuild(s,course);
    }
    this.renderer.placeFromOrigin(this.group,this.anchor);
  }
  rebuild(s,course){
    for(const mesh of Object.values(this.batches))mesh.count=0;
    for(const mesh of this.signs.values())mesh.visible=false;
    if(course.level===4)this.port(s,course);
    else if(course.level===5)this.mountain(s);
    else this.night(s,course);
    for(const mesh of Object.values(this.batches)){
      mesh.visible=mesh.count>0;
      if(!mesh.visible)continue;
      for(const attribute of [mesh.instanceMatrix,mesh.instanceColor]){
        attribute.clearUpdateRanges();attribute.addUpdateRange(0,mesh.count*attribute.itemSize);
        attribute.needsUpdate=true;
      }
    }
  }
  drawCargo(renderer,game){
    const cargo=this.cargo;
    cargo.visible=Boolean(game.course?.loaded&&renderer.player.visible);
    if(!cargo.visible)return;
    const exit=game.levelExit,lift=exit?clamp(exit.time/LEVELS.exitSeconds,0,1):0;
    const p=renderer.player,length=VEHICLES[game.player.rank].length;
    cargo.position.set(0,.2,length*.5+.65).applyQuaternion(p.quaternion).add(p.position);
    cargo.position.y+=lift*12;cargo.position.x+=Math.max(0,lift-.65)*12;
    cargo.quaternion.copy(p.quaternion);
  }
}
