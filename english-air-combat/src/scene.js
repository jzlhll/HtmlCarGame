import * as THREE from 'three';
import { WORLD, BACKGROUND, WORDS, ENEMIES, PLAYER, LETTERS, UNDO, SHELLS, SUPPLIES, BOSSES, HOME, CHOICES, BOSS_VISUALS, RENDERING, VOCAB, RECAP } from './config.js';
import { LETTER_POINTS,letterShotCount,letterDotCount } from './letter-patterns.js';
import { aimedChoice } from './question-meaning.js';
import { BackgroundLayout } from './background-layout.js';
import { SUPPLY_SVG } from './supply-sprite.js';
const hidden=(element,value)=>{value=!!value;if(element.hidden!==value)element.hidden=value;};
const attribute=(element,name,value)=>{value=String(value);if(element.dataset[name]!==value)element.dataset[name]=value;};
function geometry(data){const value=new THREE.BufferGeometry();value.setAttribute('position',new THREE.BufferAttribute(data.positions,3));if(data.normals)value.setAttribute('normal',new THREE.BufferAttribute(data.normals,3));if(data.uvs)value.setAttribute('uv',new THREE.BufferAttribute(data.uvs,2));if(data.colors)value.setAttribute('color',new THREE.BufferAttribute(data.colors,3));if(data.indices)value.setIndex(new THREE.BufferAttribute(data.indices,1));value.computeBoundingBox();value.computeBoundingSphere();return value;}
export class Scene {
  constructor(host,data,settings){this.host=host;this.settings=settings;this.renderer=new THREE.WebGLRenderer({antialias:true,alpha:true,powerPreference:'high-performance'});this.renderer.setClearColor(0x030811,0);this.renderer.outputColorSpace=THREE.SRGBColorSpace;host.prepend(this.renderer.domElement);this.scene=new THREE.Scene();this.camera=new THREE.OrthographicCamera(-480,480,540,-540,.1,4000);this.camera.position.z=1800;this.clock=0;this.dummy=new THREE.Object3D();this.color=new THREE.Color();this.bossGeometries=Object.fromEntries(Object.entries(data.bossModels).map(([kind,model])=>[kind,Object.fromEntries(Object.entries(model).map(([part,data])=>[part,geometry(data)]))]));this.bossMaterial=new THREE.MeshStandardMaterial({vertexColors:true,roughness:.62,metalness:.04,emissive:0x16081f,emissiveIntensity:.15});this.sphere=geometry(data.sphere);this.aircraftSphere=geometry(data.aircraftSphere);this.hull=geometry(data.ship);this.cube=new THREE.BoxGeometry(5,5,5);this.scene.add(new THREE.AmbientLight(0xdcecff,2));const light=new THREE.DirectionalLight(0xffefda,3);light.position.set(-300,600,800);this.scene.add(light);const rim=new THREE.DirectionalLight(0x72dcff,2);rim.position.set(400,-300,500);this.scene.add(rim);
    this.materials={body:new THREE.MeshStandardMaterial({color:0xdce6ea,metalness:.65,roughness:.3,side:THREE.DoubleSide}),dark:new THREE.MeshStandardMaterial({color:0x284465,metalness:.65,roughness:.28}),cyan:new THREE.MeshStandardMaterial({color:0x49e6e2,emissive:0x167878,metalness:.5,roughness:.3}),enemy:new THREE.MeshStandardMaterial({color:0x3c1e2c,emissive:0x17070e,metalness:.5,roughness:.4,side:THREE.DoubleSide}),red:new THREE.MeshStandardMaterial({color:0xff465f,emissive:0x8c1024}),flame:new THREE.MeshBasicMaterial({color:0xa2fff4,transparent:true,opacity:.8})};
    this.targetMaterial=new THREE.MeshStandardMaterial({vertexColors:true,roughness:.58,metalness:.02});this.targetHighlight=this.targetMaterial.clone();this.targetHighlight.emissive.set(0x79c9a9);this.targetHighlight.emissiveIntensity=.48;this.player=this.makeShip(false);this.scene.add(this.player);
    this.homeExhaust=[];for(const x of [-19,19])for(let i=0;i<4;i++){const material=new THREE.MeshBasicMaterial({color:0x85d4de,transparent:true,opacity:0,depthWrite:false,blending:THREE.AdditiveBlending}),puff=new THREE.Mesh(this.aircraftSphere,material);puff.visible=false;this.player.add(puff);this.homeExhaust.push({mesh:puff,x,phase:i/4});}this.enemyBatches=this.makeEnemyBatches();this.enemyTransform=new THREE.Object3D();this.enemyMatrixStates=Array.from({length:ENEMIES.maxActive},()=>({x:NaN,y:NaN,scale:0}));
    this.starMaterial=new THREE.ShaderMaterial({
      transparent:true,depthWrite:false,blending:THREE.AdditiveBlending,
      uniforms:{time:{value:0},ratio:{value:this.renderer.getPixelRatio()},travel:{value:BACKGROUND.starTravel},speedScale:{value:BACKGROUND.speedScale},baseSpeed:{value:BACKGROUND.starSpeedRange[0]},speedRange:{value:BACKGROUND.starSpeedRange[1]-BACKGROUND.starSpeedRange[0]},sizeScale:{value:BACKGROUND.starSizeScale},palette:{value:BACKGROUND.starPalette.map(color=>new THREE.Color(color))}},
      vertexShader:`attribute float brightness;attribute float radius;uniform float time;uniform float ratio;uniform float travel;uniform float speedScale;uniform float baseSpeed;uniform float speedRange;uniform float sizeScale;uniform vec3 palette[4];varying float light;varying vec3 tint;void main(){vec3 p=position;float speed=floor((baseSpeed+brightness*speedRange)*speedScale+.5);p.y=mod(p.y-time*speed+travel*.5,travel)-travel*.5;light=brightness;float hue=fract(sin(dot(position.xy,vec2(12.9898,78.233)))*43758.5453);tint=hue<.36?palette[0]:hue<.72?palette[1]:hue<.90?palette[2]:palette[3];float sizeJitter=.85+fract(brightness*17.31+radius*.41)*.4;gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.0);gl_PointSize=radius*ratio*sizeScale*sizeJitter;}`,
      fragmentShader:`varying float light;varying vec3 tint;void main(){vec2 uv=gl_PointCoord-.5;float d=length(uv)*2.;float halo=pow(max(0.,1.-d),1.8);float core=exp(-d*11.);float cross=max(0.,1.-abs(uv.x)*24.)*max(0.,1.-abs(uv.y)*2.)+max(0.,1.-abs(uv.y)*24.)*max(0.,1.-abs(uv.x)*2.);gl_FragColor=vec4(mix(tint,vec3(1.,.97,.88),core*.25),(halo*.65+core*.6+cross*.05)*(.45+light*.45));}`

    });
    const starGeometry=new THREE.BufferGeometry(),positions=[],brightness=[],radius=[];
    for(let i=0;i<data.stars.length;i+=4){positions.push(data.stars[i],data.stars[i+1],-900);brightness.push(data.stars[i+2]);radius.push(data.stars[i+3]);}
    starGeometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));starGeometry.setAttribute('brightness',new THREE.Float32BufferAttribute(brightness,1));starGeometry.setAttribute('radius',new THREE.Float32BufferAttribute(radius,1));this.scene.add(new THREE.Points(starGeometry,this.starMaterial));
    const galaxyGeometry=new THREE.BufferGeometry(),galaxyPositions=[],galaxyColors=[],galaxySizes=[];
    for(let i=0;i<data.galaxy.length;i+=7){galaxyPositions.push(...data.galaxy.subarray(i,i+3));galaxyColors.push(...data.galaxy.subarray(i+3,i+6));galaxySizes.push(data.galaxy[i+6]);}
    galaxyGeometry.setAttribute('position',new THREE.Float32BufferAttribute(galaxyPositions,3));galaxyGeometry.setAttribute('color',new THREE.Float32BufferAttribute(galaxyColors,3));galaxyGeometry.setAttribute('radius',new THREE.Float32BufferAttribute(galaxySizes,1));
    this.galaxy=new THREE.Points(galaxyGeometry,new THREE.ShaderMaterial({transparent:true,depthWrite:false,blending:THREE.AdditiveBlending,uniforms:{ratio:{value:this.renderer.getPixelRatio()}},vertexShader:`attribute vec3 color;attribute float radius;uniform float ratio;varying vec3 tint;void main(){tint=color;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);gl_PointSize=radius*ratio;}`,fragmentShader:`varying vec3 tint;void main(){float d=length(gl_PointCoord-.5)*2.;gl_FragColor=vec4(tint,pow(max(0.,1.-d),2.)*.68);}`}));this.galaxy.frustumCulled=false;
    this.constellationGeometries=new Map(data.constellations.map(chart=>{
      const stars=geometry(chart),lines=geometry({positions:chart.lines});stars.setAttribute('radius',new THREE.BufferAttribute(chart.sizes,1));return [chart.kind,{stars,lines}];
    }));
    this.constellationMaterial=new THREE.ShaderMaterial({transparent:true,depthWrite:false,blending:THREE.AdditiveBlending,uniforms:{pixelScale:{value:1},tint:{value:new THREE.Color(BACKGROUND.constellationColor)},opacity:{value:BACKGROUND.constellationStarOpacity}},vertexShader:`attribute float radius;uniform float pixelScale;void main(){gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);gl_PointSize=radius*pixelScale*length(modelMatrix[0].xyz);}`,fragmentShader:`uniform vec3 tint;uniform float opacity;void main(){vec2 uv=gl_PointCoord-.5;float d=length(uv)*2.;float core=exp(-d*d*55.);float halo=pow(max(0.,1.-d),2.4);float rays=exp(-abs(uv.x)*85.)*exp(-abs(uv.y)*9.)+exp(-abs(uv.y)*85.)*exp(-abs(uv.x)*9.);gl_FragColor=vec4(mix(tint,vec3(1.),core),(halo*.5+core*.85+rays*.16)*opacity);}`});
    this.constellationLineMaterial=new THREE.LineBasicMaterial({color:BACKGROUND.constellationLineColor,transparent:true,opacity:BACKGROUND.constellationLineOpacity,depthWrite:false});
    this.planetMaterials=data.pixels.map((pixels,index)=>{const texture=new THREE.DataTexture(pixels,BACKGROUND.textureWidth,BACKGROUND.textureHeight,THREE.RGBAFormat);texture.colorSpace=THREE.SRGBColorSpace;texture.needsUpdate=true;this.renderer.initTexture(texture);return index===BACKGROUND.models.find(model=>model.kind==='sun').texture?new THREE.MeshBasicMaterial({map:texture}):new THREE.MeshStandardMaterial({map:texture,roughness:index===2?.58:1,metalness:index===2?.06:0});});this.plan=data.plan;
    this.atmosphereMaterial=new THREE.ShaderMaterial({transparent:true,depthWrite:false,blending:THREE.AdditiveBlending,vertexShader:`varying vec3 facing;varying vec3 sight;void main(){vec4 view=modelViewMatrix*vec4(position,1.);facing=normalMatrix*normal;sight=-view.xyz;gl_Position=projectionMatrix*view;}`,fragmentShader:`varying vec3 facing;varying vec3 sight;void main(){float rim=pow(1.-max(0.,dot(normalize(facing),normalize(sight))),2.4);gl_FragColor=vec4(.16,.52,1.,rim*.65);}`});
    const ringBands=[[0xdac5a6,.12],[0xf1d7a4,.48],[0xffebc0,.70],[0xc6a984,.45],
      [0x897c83,.08],[0xefcfa7,.55],[0xf9e0b6,.48],[0xab9990,.12]];
    const ringGeometry=new THREE.RingGeometry(1.35,2.05,64,ringBands.length-1);
    const ringColors=[];
    for(const [hex,alpha] of ringBands){
      const color=new THREE.Color(hex);
      for(let i=0;i<=64;i++)ringColors.push(color.r,color.g,color.b,alpha);
    }
    ringGeometry.setAttribute('color',new THREE.Float32BufferAttribute(ringColors,4));
    const ringMaterial=new THREE.MeshBasicMaterial({vertexColors:true,side:THREE.DoubleSide,transparent:true,depthWrite:false});
    const coronaGeometry=new THREE.PlaneGeometry(2,2),coronaMaterial=new THREE.ShaderMaterial({transparent:true,depthWrite:false,blending:THREE.AdditiveBlending,vertexShader:`varying vec2 coord;void main(){coord=uv*2.-1.;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,fragmentShader:`varying vec2 coord;void main(){float d=length(coord);float rays=.9+.1*sin(atan(coord.y,coord.x)*13.);float glow=exp(-max(0.,d-.70)*9.)*(1.-smoothstep(.85,1.,d))*rays;gl_FragColor=vec4(1.,.40,.07,glow*.38);}`});
    this.backgroundLayout=new BackgroundLayout(this.plan);
    this.planets=Array.from({length:BACKGROUND.models.length},()=>{
      const group=new THREE.Group(),planet=new THREE.Mesh(this.sphere,this.planetMaterials[0]),ring=new THREE.Mesh(ringGeometry,ringMaterial),atmosphere=new THREE.Mesh(this.sphere,this.atmosphereMaterial);
      const galaxy=this.galaxy.clone();galaxy.rotation.set(.94,.12,.45);galaxy.visible=false;
      const corona=new THREE.Mesh(coronaGeometry,coronaMaterial);corona.scale.setScalar(BACKGROUND.sunHaloScale);corona.position.z=-1;corona.visible=false;
      const chart=this.constellationGeometries.values().next().value,constellation=new THREE.Group(),chartStars=new THREE.Points(chart.stars,this.constellationMaterial),chartLines=new THREE.LineSegments(chart.lines,this.constellationLineMaterial);
      constellation.add(chartLines,chartStars);constellation.visible=false;
      ring.rotation.x=.9;atmosphere.scale.setScalar(1.045);group.add(planet,ring,atmosphere,galaxy,corona,constellation);group.userData={planet,ring,atmosphere,galaxy,corona,constellation,chartStars,chartLines};group.position.z=-420;this.scene.add(group);return group;
    });
    this.backgroundMask=new THREE.Mesh(new THREE.PlaneGeometry(2,2),new THREE.MeshBasicMaterial({color:0x223d68,transparent:true,opacity:BACKGROUND.maskOpacity,depthWrite:false}));this.backgroundMask.position.z=-140;this.backgroundMask.renderOrder=2;this.backgroundMask.frustumCulled=false;this.scene.add(this.backgroundMask);
    this.particles=new THREE.InstancedMesh(this.cube,new THREE.MeshBasicMaterial({color:0xffffff}),LETTERS.poolSize+UNDO.poolSize+SHELLS.poolSize*(1+SHELLS.trailPoints)+ENEMIES.bulletPoolSize);this.particles.instanceMatrix.setUsage(THREE.DynamicDrawUsage);this.particles.setColorAt(0,new THREE.Color(0x83fff0));this.particles.instanceColor.setUsage(THREE.DynamicDrawUsage);this.particles.frustumCulled=false;this.scene.add(this.particles);
    document.documentElement.style.setProperty('--word-wing',WORDS.planeWingMargin+'px');document.documentElement.style.setProperty('--word-top',WORDS.planeTopMargin+'px');document.documentElement.style.setProperty('--word-bottom',WORDS.planeBottomMargin+'px');this.wingCompanion=document.getElementById('wing-companion');this.cardLayer=document.getElementById('word-layer');this.cardLayer.addEventListener('click',event=>{const option=event.target.closest('button[data-choice-option]'),card=option?.closest('.word-card');if(card)this.onChoice?.(Number(card.dataset.wordId),Number(option.dataset.choiceOption));});this.cards=Array.from({length:WORDS.maxThreats+1},()=>this.makeCard());
    this.wordMonsters=Array.from({length:WORDS.maxThreats+1},()=>this.makeQuestionMonster());for(const model of this.wordMonsters){model.group.visible=false;this.scene.add(model.group);}
    this.monsters={mini:this.makeMonster(BOSSES.miniFaces,false),final:this.makeMonster(BOSSES.finalFaces,true)};for(const model of Object.values(this.monsters)){model.group.visible=false;this.scene.add(model.group);}this.monster=this.monsters.mini.group;
    this.homePreview=this.makeHomePreview();this.scene.add(this.homePreview);this.homePreviewAnchor=document.getElementById('home-preview');this.homePreviewAnchor.setAttribute('aria-label',{enemy:'红色小怪模型',mini:'小 Boss 模型',final:'大 Boss 模型'}[this.homePreviewKind]);
    for(const [key,value] of Object.entries({'--home-ship-x':HOME.shipXRatio*100+'%','--home-ship-y':HOME.shipYRatio*100+'%','--home-preview-x':HOME.previewXRatio*100+'%','--home-preview-mobile-x':HOME.previewMobileXRatio*100+'%','--home-word-y':HOME.wordYRatio*100+'vh','--home-preview-y':HOME.previewYRatio*100+'vh','--home-preview-side':HOME.previewSidePixels+'px','--home-preview-mobile-side':HOME.previewMobileSidePixels+'px'}))document.documentElement.style.setProperty(key,value);
    const createIcon=className=>{const element=document.createElement('div');element.className=className;element.hidden=true;this.cardLayer.append(element);return element;};
    this.crates=Array.from({length:SUPPLIES.maxActive},()=>{
      const element=createIcon('supply-box');element.style.width=SUPPLIES.width+'px';element.style.height=SUPPLIES.height+'px';
      if(data.supplySprite){const image=document.createElement('img'),padding=SUPPLIES.spritePadding;image.alt='';image.src=data.supplySprite.src;image.draggable=false;image.style.cssText='position:absolute;left:-'+padding+'px;top:-'+padding+'px;width:'+(SUPPLIES.width+padding*2)+'px;height:'+(SUPPLIES.height+padding*2)+'px';element.append(image);element.dataset.cached='true';}
      else{element.innerHTML=SUPPLY_SVG;element.style.filter=SUPPLIES.shadow.map(([x,y,blur,color])=>'drop-shadow('+x+'px '+y+'px '+blur+'px '+color+')').join(' ');}
      return element;
    });
    this.collectionIcons=Array.from({length:SUPPLIES.maxActive},()=>createIcon('collection-fly'));this.enemyLabels=Array.from({length:ENEMIES.maxActive},()=>{const element=document.createElement('div');element.className='enemy-label';element.hidden=true;this.cardLayer.append(element);return element;});this.resize();this.watchPixelRatio();new ResizeObserver(()=>{this.resize();this.invalidate?.();}).observe(host);
  }
  makeBitingMonster(kind='spelling'){
    const source=this.bossGeometries[kind],group=new THREE.Group(),core=new THREE.Mesh(source.core,this.targetMaterial),jaw=new THREE.Mesh(source.tentacle,this.targetMaterial);
    jaw.position.y=-BOSS_VISUALS.targets.height;group.add(core,jaw);group.userData={core,jaw};return group;
  }
  makeQuestionMonster(){
    const group=new THREE.Group(),biting=this.makeBitingMonster(),octopus=new THREE.Group(),source=this.bossGeometries.choice,head=new THREE.Mesh(source.core,this.targetMaterial),arms=['left','middle','right'].map(part=>new THREE.Mesh(source[part],this.targetMaterial));
    octopus.add(head,...arms);group.add(biting,octopus);return {group,biting,octopus,head,arms};
  }
  poseQuestionMonster(model,word,aimed,time,x=word.x,y=word.y,width=word.width){
    const choice=word.kind==='choice',shape=BOSS_VISUALS.targets;
    model.group.position.set(x-WORLD.width/2,WORLD.height/2-y,-12);model.biting.visible=!choice;model.octopus.visible=choice;
    if(choice){
      model.head.position.y=this.settings.reducedMotion?0:Math.sin(time*shape.speed+word.id)*2;model.head.rotation.z=this.settings.reducedMotion?0:Math.sin(time*.7+word.id)*.025;
      model.head.material=aimed>=0?this.targetHighlight:this.targetMaterial;
      model.arms.forEach((arm,index)=>{arm.scale.set(width/shape.choiceWidth,word.height/shape.choiceHeight,1);arm.rotation.z=this.settings.reducedMotion?0:Math.sin(time*shape.speed+index*1.5+word.id)*.009;arm.material=index===aimed?this.targetHighlight:this.targetMaterial;});
    }else{
      model.biting.scale.x=word.width/shape.width;
      model.biting.userData.core.rotation.z=this.settings.reducedMotion?0:Math.sin(time*shape.speed+word.id)*shape.sway;
      model.biting.userData.jaw.position.y=-word.height-7-(this.settings.reducedMotion?0:(1+Math.sin(time*1.5+word.id))*2);
    }
  }
  makeMonster(faceCount=BOSSES.finalFaces,final=false){
    const kind=final?'final':'mini',source=this.bossGeometries[kind],group=new THREE.Group(),core=new THREE.Mesh(source.core,this.bossMaterial),tentacles=new THREE.InstancedMesh(source.tentacle,this.bossMaterial,BOSSES.finalFaces);
    tentacles.instanceMatrix.setUsage(THREE.DynamicDrawUsage);tentacles.frustumCulled=false;tentacles.position.set(0,25,-18);group.add(core,tentacles);
    const expression=new THREE.Mesh(source.expression0,this.bossMaterial),auraMaterial=new THREE.ShaderMaterial({transparent:true,depthWrite:false,blending:THREE.AdditiveBlending,uniforms:{strength:{value:0}},vertexShader:`varying vec3 facing;varying vec3 sight;void main(){vec4 p=modelViewMatrix*vec4(position,1.);facing=normalMatrix*normal;sight=-p.xyz;gl_Position=projectionMatrix*p;}`,fragmentShader:`uniform float strength;varying vec3 facing;varying vec3 sight;void main(){float rim=pow(1.-abs(dot(normalize(facing),normalize(sight))),2.1);gl_FragColor=vec4(.95,.08,.58,rim*strength);}`}),aura=new THREE.Mesh(this.aircraftSphere,auraMaterial);
    aura.position.set(0,62,-15);aura.scale.set(final?146:132,final?137:122,100);group.add(aura,expression);
    const model={group,core,tentacles,final,expression,aura,source};group.userData.monster=model;this.poseMonster(model,faceCount,0,true);return model;
  }
  poseMonster(model,count,time,reducedMotion){
    const total=model.final?BOSSES.finalFaces:BOSSES.miniFaces,defeated=Math.max(0,total-count),mood=Math.min(3,defeated);
    model.expression.geometry=model.source['expression'+mood];
    const rage=BOSS_VISUALS.rage;model.aura.material.uniforms.strength.value=defeated>=rage.glowStart?rage.opacity*(1+(defeated-2)*.35)*(reducedMotion?1:.88+.12*Math.sin(time*rage.pulseSpeed)):0;
    model.tentacles.count=count;
    for(let i=0;i<count;i++){const angle=Math.PI*1.08+(count===1?Math.PI*.42:i/Math.max(1,count-1)*Math.PI*.84),sway=reducedMotion?0:Math.sin(time*BOSS_VISUALS.tentacleSpeed+i*1.7)*BOSS_VISUALS.tentacleSway;this.dummy.position.set(0,0,0);this.dummy.rotation.set(0,Math.sin(time*.8+i)*sway*.7,angle+sway);this.dummy.scale.setScalar(1);this.dummy.updateMatrix();model.tentacles.setMatrixAt(i,this.dummy.matrix);}
    if(count)model.tentacles.instanceMatrix.needsUpdate=true;
  }
  makeHomePreview(){
    this.homePreviewKind=['enemy','mini','final'][Math.floor(Math.random()*3)];
    return this.homePreviewKind==='enemy'?this.makeBitingMonster('enemy'):this.makeMonster(this.homePreviewKind==='final'?BOSSES.finalFaces:BOSSES.miniFaces,this.homePreviewKind==='final').group;
  }
  makeShip(enemy){const group=new THREE.Group();group.userData.flames=[];const body=new THREE.Mesh(this.hull,enemy?this.materials.enemy:this.materials.body);group.add(body);const cockpit=new THREE.Mesh(this.aircraftSphere,enemy?this.materials.red:this.materials.dark);cockpit.scale.set(8,23,8);cockpit.position.set(0,9,10);group.add(cockpit);for(const x of [-19,19]){const engine=new THREE.Mesh(this.aircraftSphere,enemy?this.materials.enemy:this.materials.dark);engine.scale.set(6,29,7);engine.position.set(x,-17,0);group.add(engine);const flame=new THREE.Mesh(this.aircraftSphere,enemy?this.materials.red:this.materials.flame);flame.scale.set(3,17,3);flame.position.set(x,-52,0);group.add(flame);group.userData.flames.push(flame);}const stripe=new THREE.Mesh(this.cube,enemy?this.materials.red:this.materials.cyan);stripe.scale.set(.78,4,.5);stripe.position.set(0,-25,9);group.add(stripe);if(enemy)for(const x of [-32,32]){const mark=new THREE.Mesh(this.cube,this.materials.red);mark.scale.set(5,1.3,1);mark.position.set(x,-18,9);mark.rotation.z=Math.sign(x)*.3;group.add(mark);}for(const sign of [-1,1]){
      const rail=new THREE.Mesh(this.cube,this.materials.cyan);rail.scale.set(.62,5,.28);rail.position.set(sign*33,-9,5.5);rail.rotation.z=sign*.98;group.add(rail);
      const nozzle=new THREE.Mesh(this.aircraftSphere,this.materials.body);nozzle.position.set(sign*19,-39,0);nozzle.scale.set(6.7,4,7.7);group.add(nozzle);
      const intake=new THREE.Mesh(this.aircraftSphere,this.materials.cyan);intake.position.set(sign*19,6,5);intake.scale.set(3.8,8,3);group.add(intake);
      for(let i=0;i<3;i++){const vent=new THREE.Mesh(this.cube,this.materials.dark);vent.scale.set(1.25,.25,.24);vent.position.set(sign*(30+i*4),-15-i*2.4,4.3-i*.45);vent.rotation.z=-sign*.2;group.add(vent);}
    }
    const glass=new THREE.Mesh(this.aircraftSphere,this.materials.cyan);glass.scale.set(5.5,17,2);glass.position.set(-1,11,17);group.add(glass);
    return group;}
  makeEnemyBatches(){
    return ['core','tentacle'].map(part=>{
      const mesh=new THREE.InstancedMesh(this.bossGeometries.enemy[part],this.targetMaterial,ENEMIES.maxActive);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);mesh.frustumCulled=false;mesh.count=0;mesh.visible=false;
      if(part==='tentacle')mesh.position.y=-BOSS_VISUALS.targets.height*ENEMIES.height/(BOSS_VISUALS.targets.height+128);
      this.scene.add(mesh);return mesh;
    });
  }
  makeCard(){
    const element=document.createElement('div');element.className='word-card';
    const content=document.createElement('div');content.className='card-letters';
    const open=document.createElement('span');open.className='bracket';open.textContent='(';content.append(open);
    const cells=Array.from({length:VOCAB.maxWordLength},()=>{
      const cell=document.createElement('span');cell.className='letter-cell';const glyph=document.createElement('span');glyph.className='cell-glyph';const dots=document.createElement('span');dots.className='cell-dots';
      const pixels=Array.from({length:35},()=>{const pixel=document.createElement('i');dots.append(pixel);return pixel;});dots.hidden=true;cell.append(glyph,dots);content.append(cell);return {element:cell,glyph,dots,pixels,patternKey:''};
    });
    const close=document.createElement('span');close.className='bracket';close.textContent=')';content.append(close);
    const meaning=document.createElement('div');meaning.className='card-meaning';const choiceTitle=document.createElement('div');choiceTitle.className='choice-title';const choiceMeaning=document.createElement('div');choiceMeaning.className='choice-meaning';const choices=document.createElement('div');choices.className='choice-options';const options=Array.from({length:CHOICES.optionCount},(_,index)=>{const option=document.createElement('button');option.type='button';option.tabIndex=-1;option.className='choice-option';option.dataset.choiceOption=String(index);const label=document.createElement('span');option.append(label);choices.append(option);return {element:option,label};});choiceTitle.hidden=true;choiceMeaning.hidden=true;choices.hidden=true;element.append(content,meaning,choiceTitle,choiceMeaning,choices);element.hidden=true;this.cardLayer.append(element);return {element,content,cells,meaning,choiceTitle,choiceMeaning,choices,options};
  }
  measureQuestion(card,word,width=word.width){
    if(card.measuredWord===word&&card.measuredScale===this.scale&&card.measuredWidth===width)return;
    // 只在换题或缩放时读取一次实际题面高度，渲染与接弹共用该尺寸。
    word.height=Math.ceil(card.element.getBoundingClientRect().height/this.scale);card.measuredWord=word;card.measuredScale=this.scale;card.measuredWidth=width;
  }
  applyRenderQuality(){
    const quality=RENDERING.qualities[this.settings.renderQuality]||RENDERING.qualities[RENDERING.defaultQuality],ratio=Math.min(devicePixelRatio||1,quality.maxPixelRatio,quality.maxPixels?Math.sqrt(quality.maxPixels/(this.width*this.height)):Infinity);
    this.quality=quality;
    if(this.bufferWidth!==this.width||this.bufferHeight!==this.height||this.renderer.getPixelRatio()!==ratio){this.renderer.setDrawingBufferSize(this.width,this.height,ratio);this.bufferWidth=this.width;this.bufferHeight=this.height;}
    this.starMaterial.uniforms.ratio.value=ratio;this.galaxy.material.uniforms.ratio.value=ratio;this.constellationMaterial.uniforms.pixelScale.value=this.scale*ratio;
  }
  watchPixelRatio(){
    window.matchMedia('(resolution: '+devicePixelRatio+'dppx)').addEventListener('change',()=>{this.applyRenderQuality();this.watchPixelRatio();this.invalidate?.();},{once:true});
  }
  resize(){this.width=Math.max(1,this.host.clientWidth);this.height=Math.max(1,this.host.clientHeight);this.scale=Math.min(this.width/WORLD.width,this.height/WORLD.height);if(this.cardScale!==this.scale){this.cardLayer.style.setProperty('--word-scale',String(this.scale));this.cardScale=this.scale;}this.viewWidth=this.width/this.scale;this.viewHeight=this.height/this.scale;Object.assign(this.camera,{left:-this.viewWidth/2,right:this.viewWidth/2,top:this.viewHeight/2,bottom:-this.viewHeight/2});this.camera.updateProjectionMatrix();this.applyRenderQuality();this.backgroundMask.scale.set(this.viewWidth/2,this.viewHeight/2,1);this.measureInventory();this.onResize?.(this.viewWidth);}
  measureInventory(){const rect=this.host.getBoundingClientRect();this.collectionTargets={};for(const type of ['heart','star','shell']){const target=document.getElementById('collect-'+type).getBoundingClientRect();this.collectionTargets[type]={x:target.left-rect.left+target.width/2,y:target.top-rect.top+target.height/2};}}
  collectionTarget(type){const target=this.collectionTargets[type];return {x:WORLD.width/2+(target.x-this.width/2)/this.scale,y:WORLD.height/2+(target.y-this.height/2)/this.scale};}
  project(x,y){return {x:this.width/2+(x-WORLD.width/2)*this.scale,y:this.height/2+(y-WORLD.height/2)*this.scale};}
  instance(mesh,index,x,y,z,sx,sy,sz,color,rotation=0){this.dummy.position.set(x-WORLD.width/2,WORLD.height/2-y,z);this.dummy.rotation.set(0,0,rotation);this.dummy.scale.set(sx,sy,sz);this.dummy.updateMatrix();mesh.setMatrixAt(index,this.dummy.matrix);if(color){this.color.set(color);mesh.setColorAt(index,this.color);}}
  render(game,dt){if(this.quality!==RENDERING.qualities[this.settings.renderQuality])this.applyRenderQuality();const postgame=['review','recap','won'].includes(game.state),menu=['menu','instructions','tutorial','preparing','prepareFailed','preview'].includes(game.state);if(menu)this.clock+=Math.max(0,Math.min(dt,WORLD.maxFrameSeconds));const backgroundTime=menu?this.clock:game.elapsed;this.starMaterial.uniforms.time.value=backgroundTime;
    if(menu)this.inventoryVisible=false;else if(!this.inventoryVisible){this.measureInventory();this.inventoryVisible=true;}
    this.backgroundMask.material.opacity=menu?BACKGROUND.menuMaskOpacity:BACKGROUND.maskOpacity;
    for(const model of this.planets)model.visible=false;
    if(!postgame)for(const layout of this.backgroundLayout.getFrame(backgroundTime,this.viewWidth,this.viewHeight,menu)){
      const {event,plan,radius,extent,x,y}=layout,model=this.planets[event%this.planets.length];
      const age=backgroundTime-event*BACKGROUND.spawnIntervalSeconds,definition=BACKGROUND.models[plan.planet],isGalaxy=definition.kind==='galaxy',isSun=definition.kind==='sun',chart=this.constellationGeometries.get(definition.kind);
      model.visible=y+extent>=-this.viewHeight/2;
      model.userData.planet.visible=!isGalaxy&&!chart;model.userData.galaxy.visible=isGalaxy;model.userData.constellation.visible=!!chart;
      if(chart){model.userData.chartStars.geometry=chart.stars;model.userData.chartLines.geometry=chart.lines;}
      if(!isGalaxy&&!chart)model.userData.planet.material=this.planetMaterials[definition.texture];
      model.userData.ring.visible=definition.kind==='saturn';model.userData.atmosphere.visible=definition.kind==='earth';model.userData.corona.visible=isSun;
      model.scale.setScalar(isGalaxy?radius/BACKGROUND.galaxySourceRadius:chart?radius/definition.radius:radius);
      model.position.set(x,y,isGalaxy||chart?-700:-420);
      model.rotation.set(isGalaxy||isSun||chart?0:.2,isSun||chart?0:plan.tilt+age*.005,isGalaxy?age*.0008:isSun||chart?0:.15);
      model.userData.planet.rotation.y=isSun?plan.tilt+age*.005:0;
    }
    const escort=this.wingCompanion;
    hidden(escort,postgame||menu||game.mode==='assembly'||!escort.firstElementChild);
    if(!escort.hidden&&!game.choiceOnly){
      const drift=this.settings.reducedMotion?0:5*Math.sin(game.elapsed*1.7);
      const side=game.player.x<game.playLeft+96?1:-1;
      const point=this.project(game.player.x+side*65,game.player.y+14+drift);
      escort.style.transform='translate('+point.x+'px,'+point.y+'px) translate(-50%,-50%) scale('+this.scale+')';
    }
    if(postgame||game.mode==='assembly'&&!menu){
      this.player.visible=false;this.homePreview.visible=false;this.particles.count=0;
      for(const card of this.cards)hidden(card.element,true);
      for(const model of this.wordMonsters)model.group.visible=false;
      for(const model of Object.values(this.monsters))model.group.visible=false;
      for(const element of [...this.crates,...this.collectionIcons,...this.enemyLabels])hidden(element,true);
      for(const batch of this.enemyBatches){batch.count=0;batch.visible=false;}
      this.renderer.render(this.scene,this.camera);return;
    }
    this.player.visible=true;if(menu){const motion=this.settings.reducedMotion?0:1;this.player.position.set(this.viewWidth*(HOME.shipXRatio-.5)+Math.sin(this.clock*.6)*HOME.driftAmplitude*motion,this.viewHeight*(.5-HOME.shipYRatio)+Math.sin(this.clock*HOME.driftSpeed)*HOME.driftAmplitude*motion,80);this.player.scale.setScalar(this.width<620?1.35:Math.min(3.4,this.viewWidth/420));this.player.rotation.set(.28+Math.sin(this.clock*1.1)*HOME.pitchAmplitude*motion,-.34,-.25+Math.sin(this.clock*.8)*HOME.rollAmplitude*motion);}else{this.player.position.set(game.player.x-480,540-game.player.y,30);this.player.scale.setScalar(.62);this.player.rotation.set(.08,-(game.input?.axis||0)*.18,0);this.player.visible=game.player.protection<=0||this.settings.reducedMotion||Math.sin(game.elapsed*18)>-.2;}
    for(const flame of this.player.userData.flames){const pulse=menu&&!this.settings.reducedMotion?Math.sin(this.clock*.95+flame.position.x*.02):0;flame.scale.y=17+pulse*3;flame.position.y=-52-pulse*1.5;}
    for(const puff of this.homeExhaust){const age=(this.clock/HOME.exhaustSeconds+puff.phase)%1;puff.mesh.visible=menu&&!this.settings.reducedMotion;puff.mesh.position.set(puff.x+Math.sin(age*4+puff.phase)*age*4,-56-age*HOME.exhaustDistance,-3);puff.mesh.scale.set(3+age*7,7+age*10,3+age*3);puff.mesh.material.opacity=HOME.exhaustOpacity*(1-age)*(1-age);}
    this.homePreview.visible=menu;
    if(menu){const mobile=this.width<620,side=mobile?HOME.previewMobileSidePixels:HOME.previewSidePixels,center=Math.max(side,Math.min(this.width-side,this.width*(mobile?HOME.previewMobileXRatio:HOME.previewXRatio)));this.homePreview.position.set((center-this.width/2)/this.scale,this.viewHeight/2-innerHeight*HOME.previewYRatio/this.scale,60);this.homePreview.scale.setScalar(HOME.previewScales[this.homePreviewKind]);if(this.homePreviewKind==='enemy')this.homePreview.rotation.set(.08,-.12,.02);else{this.homePreview.rotation.set(.05,-.16,.02);this.poseMonster(this.homePreview.userData.monster,this.homePreviewKind==='final'?BOSSES.finalFaces:BOSSES.miniFaces,this.clock,this.settings.reducedMotion);}}
    if(!menu&&game.choiceOnly)this.player.visible=false;
    if(menu&&game.touchMode){this.player.visible=false;this.homePreview.visible=false;for(const puff of this.homeExhaust)puff.mesh.visible=false;}
    let particleCount=0;for(const p of game.projectiles.all){if(!p.active)continue;const colors={letter:0x83fff0,undo:0xffcc73,shell:0xffe4a8,enemy:0xff4766};this.instance(this.particles,particleCount++,p.x,p.y,25,p.type==='shell'?2:1,p.type==='enemy'?2.4:p.type==='shell'?4:1,1,colors[p.type],p.type==='shell'?Math.atan2(p.previousX-p.x,p.previousY-p.y):0);if(p.type==='shell')for(let i=0;i<p.trailCount;i++){const point=p.trail[(p.trailCursor-1-i+SHELLS.trailPoints)%SHELLS.trailPoints],size=1.3*(1-i/SHELLS.trailPoints);this.instance(this.particles,particleCount++,point.x,point.y,24,size,size,1,0xe3aa69);}}this.particles.count=particleCount;if(particleCount){this.particles.instanceMatrix.needsUpdate=true;if(this.particles.instanceColor)this.particles.instanceColor.needsUpdate=true;}
    const target=['playing','paused'].includes(game.state)?game.target():null;
    const touchQuestion=game.choiceOnly&&!menu?game.touchQuestion():null,touchY=WORLD.height/2+(Math.max(80,Math.min(220,this.height*.3))-this.height/2)/this.scale,touchWidth=(this.width-24)/this.scale;
    const cardWords=[...game.words,...(game.boss?.activeWord?[game.boss.activeWord]:[])];
    this.cards.forEach((card,index)=>{const word=cardWords[index];hidden(card.element,menu||!word||word.state==='removed'||game.choiceOnly&&word.id!==touchQuestion?.id);if(card.element.hidden)return;const drawWidth=game.choiceOnly?touchWidth:word.width,point=this.project(game.choiceOnly?WORLD.width/2:word.x,game.choiceOnly?touchY:word.y),pulse=word.state==='success'||word.state==='verifying'&&game.elapsed>=word.inputLockedUntil;if(card.width!==drawWidth){card.element.style.width=drawWidth+'px';card.width=drawWidth;}card.element.style.transform='translate3d('+point.x+'px,'+point.y+'px,0) translateX(-50%) scale('+this.scale+')';card.element.classList.toggle('boss-card',word.boss);attribute(card.element,'state',word.state);card.element.style.opacity=pulse&&!this.settings.reducedMotion?String(.75+.25*Math.sin(game.elapsed*10)): '1';attribute(card.element,'target',!game.choiceOnly&&target?.id===word.id);attribute(card.element,'wordId',word.id);
      const isChoice=word.kind==='choice';card.element.classList.toggle('carrier-card',isChoice);hidden(card.content,isChoice);hidden(card.meaning,isChoice);hidden(card.choiceTitle,!isChoice);hidden(card.choiceMeaning,!isChoice||word.mode!=='spelling-gap');hidden(card.choices,!isChoice);
      if(isChoice){attribute(card.element,'choiceMode',word.mode);const title=word.mode==='spelling-gap'?word.stem:word.mode==='word-to-meaning'?word.entry.word:word.questionMeaning;if(card.choiceTitle.textContent!==title)card.choiceTitle.textContent=title;card.element.style.opacity='1';if(card.choiceMeaning.textContent!==word.questionMeaning)card.choiceMeaning.textContent=word.questionMeaning;card.options.forEach((view,i)=>{const option=word.options[i];if(view.label.textContent!==option.text)view.label.textContent=option.text;view.element.style.opacity=game.choiceOnly?'1':String(1-option.hits/CHOICES.hitsToSelect);view.element.tabIndex=game.choiceOnly?0:-1;view.element.disabled=game.choiceOnly&&(game.state!=='playing'||word.state!=='falling');attribute(view.element,'aimed',(['verifying','success'].includes(word.state)?word.selectedOption:!game.choiceOnly&&target?.id===word.id?aimedChoice(word,game.player.x):-1)===i);});attribute(card.choiceTitle,'aimed',['verifying','success'].includes(word.state)||!game.choiceOnly&&target?.id===word.id);this.measureQuestion(card,word,drawWidth);return;}
      const letterScale=Math.min(1,word.width/(word.entry.word.length*WORDS.cellWidth+40));if(card.letterScale!==letterScale){card.content.style.transform='scaleX('+letterScale+')';card.letterScale=letterScale;}
      card.cells.forEach((view,i)=>{const cell=view.element;hidden(cell,i>=word.entry.word.length);if(cell.hidden)return;const blank=word.blanks.indexOf(i),letter=blank>=0?word.letters[blank]:null,complete=!!letter?.letter&&letter.count>=letterShotCount(letter.letter);const cellClass='letter-cell'+(blank>=0?' missing':'')+(blank===word.cursor&&word.state==='falling'?' current':'')+(complete&&word.state!=='success'?' pending':'');if(cell.className!==cellClass)cell.className=cellClass;view.glyph.style.opacity=complete&&game.elapsed<letter.filledAt+WORDS.inputLockSeconds&&!this.settings.reducedMotion?String(.5+.5*Math.abs(Math.sin((game.elapsed-letter.filledAt)*10))):'1';const glyph=blank<0?word.entry.word[i]:(word.state==='success'?word.entry.word[i]:complete?letter.letter:letter.count?'':'_');if(view.glyph.textContent!==glyph)view.glyph.textContent=glyph;hidden(view.dots,blank<0||!letter?.count||complete||word.state==='success');const patternKey=letter?letter.letter+':'+letter.count:'';if(patternKey!==view.patternKey){view.patternKey=patternKey;const lit=new Set(letter?.letter?LETTER_POINTS[letter.letter].slice(0,letterDotCount(letter.letter,letter.count)).map(point=>point.y*5+point.x):[]);view.pixels.forEach((pixel,index)=>pixel.classList.toggle('lit',lit.has(index)));}});const meaning=word.questionMeaning||word.entry.meaning;if(card.meaning.textContent!==meaning)card.meaning.textContent=meaning;this.measureQuestion(card,word);
    });
    this.wordMonsters.forEach((model,index)=>{
      const word=cardWords[index];model.group.visible=!menu&&!!word&&(!word.boss||game.choiceOnly)&&word.state!=='removed'&&(!game.choiceOnly||word.id===touchQuestion?.id);if(!model.group.visible)return;
      const aimed=word.kind==='choice'?(['verifying','success'].includes(word.state)?word.selectedOption:!game.choiceOnly&&target?.id===word.id?aimedChoice(word,game.player.x):-1):-1;
      this.poseQuestionMonster(model,word,aimed,game.elapsed,game.choiceOnly?WORLD.width/2:word.x,game.choiceOnly?touchY:word.y,game.choiceOnly?touchWidth:word.width);
    });
    const boss=game.boss;for(const model of Object.values(this.monsters))model.group.visible=false;
    if(boss&&!game.choiceOnly){const model=this.monsters[boss.final?'final':'mini'],remaining=boss.faces.filter(face=>!face.recorded).length,turning=Math.max(0,(boss.turnUntil-game.elapsed)/BOSSES.turnSeconds);this.monster=model.group;this.monster.visible=!menu;this.monster.position.set(boss.x-480,540-boss.y+BOSS_VISUALS[boss.final?'final':'mini'].yOffset,10);this.monster.scale.setScalar(BOSS_VISUALS[boss.final?'final':'mini'].scale);this.monster.rotation.set(Math.sin(game.elapsed*.4)*.06,Math.sin(turning*Math.PI)*.85,Math.sin(game.elapsed*.3)*.025);this.poseMonster(model,remaining,game.elapsed,this.settings.reducedMotion);}
    this.crates.forEach((element,i)=>{const crate=game.supplies[i];hidden(element,menu||!crate);if(element.hidden)return;const point=this.project(crate.x,crate.y),flying=crate.auto&&crate.flightDuration>0,t=flying?Math.min(1,(crate.age-SUPPLIES.rewardSwaySeconds)/crate.flightDuration):0,ease=t*t*(3-2*t),target=flying?this.collectionTargets[crate.type]:point,arc=this.settings.reducedMotion?0:Math.sin(t*Math.PI)*SUPPLIES.rewardArcHeight*this.scale,rotation=this.settings.reducedMotion?0:crate.auto?Math.sin(crate.phase+Math.min(crate.age,SUPPLIES.rewardSwaySeconds)*crate.swaySpeed)*7*(1-t):Math.sin(game.elapsed*1.8)*7;element.style.transform='translate3d('+(point.x+(target.x-point.x)*ease)+'px,'+(point.y+(target.y-point.y)*ease-arc)+'px,0) translate(-50%,-50%) scale('+(this.scale*(1-.65*t))+') rotate('+rotation+'deg)';});
    this.collectionIcons.forEach((element,i)=>{const item=game.collections[i];hidden(element,menu||!item);if(element.hidden)return;const from=this.project(item.x,item.y),target=this.collectionTargets[item.type],t=this.settings.reducedMotion?1:Math.min(1,item.age/SUPPLIES.flightSeconds),ease=1-Math.pow(1-t,3),text={heart:'♥',star:'★',shell:'↑'}[item.type];if(element.textContent!==text)element.textContent=text;attribute(element,'kind',item.type);element.style.transform='translate3d('+(from.x+(target.x-from.x)*ease)+'px,'+(from.y+(target.y-from.y)*ease-Math.sin(t*Math.PI)*60)+'px,0) translate(-50%,-50%) scale('+(1-.35*t)+')';});
    let enemyCount=0,enemyMatricesChanged=false;
    this.enemyLabels.forEach((label,index)=>{const enemy=game.enemies[index];hidden(label,menu||!enemy||game.elapsed>=enemy.labelUntil);if(!enemy||menu)return;const warning=enemy.nextShot-game.elapsed<=ENEMIES.warningSeconds,scale=warning?.95:.8,previous=this.enemyMatrixStates[enemyCount];if(previous.x!==enemy.x||previous.y!==enemy.y||previous.scale!==scale){this.enemyTransform.position.set(enemy.x-480,540-enemy.y,30);this.enemyTransform.rotation.set(0,0,0);this.enemyTransform.scale.set(scale*ENEMIES.width/(BOSS_VISUALS.targets.width+48),scale*ENEMIES.height/(BOSS_VISUALS.targets.height+128),.38);this.enemyTransform.updateMatrix();for(const batch of this.enemyBatches)batch.setMatrixAt(enemyCount,this.enemyTransform.matrix);Object.assign(previous,{x:enemy.x,y:enemy.y,scale});enemyMatricesChanged=true;}enemyCount++;if(!label.hidden){const point=this.project(enemy.x,enemy.y-65),text=enemy.answer+' [ '+enemy.meaning+' ]';label.style.transform='translate3d('+point.x+'px,'+point.y+'px,0) translateX(-50%)';if(label.textContent!==text)label.textContent=text;}});
    for(const batch of this.enemyBatches){batch.count=enemyCount;batch.visible=enemyCount>0;if(enemyMatricesChanged)batch.instanceMatrix.needsUpdate=true;}
    this.renderer.render(this.scene,this.camera);
  }
  async prepareRecapImages(){
    // 使用同一渲染器与已有几何生成缩略图，同页复用，不增加战斗中的模型或画布。
    const {imageWidth:width,imageHeight:height,modelPadding:padding}=RECAP,target=new THREE.WebGLRenderTarget(width,height),camera=new THREE.OrthographicCamera(),preview=new THREE.Scene(),canvas=document.createElement('canvas');
    canvas.width=width;canvas.height=height;const context=canvas.getContext('2d'),pixels=new Uint8Array(width*height*4),image=context.createImageData(width,height),box=new THREE.Box3(),center=new THREE.Vector3(),size=new THREE.Vector3();
    for(const light of this.scene.children.filter(item=>item.isLight))preview.add(light.clone());
    const previousTarget=this.renderer.getRenderTarget(),clearColor=this.renderer.getClearColor(new THREE.Color()),clearAlpha=this.renderer.getClearAlpha();this.recapImages={};
    try{
      target.texture.colorSpace=THREE.SRGBColorSpace;this.renderer.setClearColor(0x000000,0);
      for(const [kind,model] of Object.entries({spelling:this.wordMonsters[0].biting,choice:this.wordMonsters[0].octopus,mini:this.monsters.mini.group,final:this.monsters.final.group})){
        const parent=model.parent,position=model.position.clone(),rotation=model.rotation.clone(),scale=model.scale.clone(),visible=model.visible;
        try{
          preview.add(model);model.visible=true;model.position.set(0,0,0);model.rotation.set(.05,-.08,0);if(kind!=='choice')model.scale.setScalar(1);
          model.updateMatrixWorld(true);box.setFromObject(model);box.getCenter(center);box.getSize(size);
          const halfHeight=Math.max(size.y,size.x*height/width)*padding/2,halfWidth=halfHeight*width/height;
          Object.assign(camera,{left:-halfWidth,right:halfWidth,top:halfHeight,bottom:-halfHeight,near:.1,far:10000});camera.position.set(center.x,center.y,center.z+2000);camera.updateProjectionMatrix();
          this.renderer.setRenderTarget(target);this.renderer.clear();this.renderer.render(preview,camera);this.renderer.readRenderTargetPixels(target,0,0,width,height,pixels);
          for(let row=0;row<height;row++)image.data.set(pixels.subarray((height-1-row)*width*4,(height-row)*width*4),row*width*4);
          context.putImageData(image,0,0);this.recapImages[kind]=canvas.toDataURL('image/png');
        }finally{parent.add(model);model.position.copy(position);model.rotation.copy(rotation);model.scale.copy(scale);model.visible=visible;}
        await new Promise(resolve=>setTimeout(resolve,0));
      }
    }finally{this.renderer.setRenderTarget(previousTarget);this.renderer.setClearColor(clearColor,clearAlpha);target.dispose();}
  }
  async warmup(){
    // 预热仅提交到离屏目标，避免临时放在中央的模型闪到首页。
    const previousTarget=this.renderer.getRenderTarget(),target=new THREE.WebGLRenderTarget(1,1);target.texture.colorSpace=this.renderer.outputColorSpace;
    // 同时提交全部星座几何及两种星球材质变体，避免将首次上传挪到战斗。
    const charts=[...this.constellationGeometries.values()],models=this.planets.slice(0,charts.length+1),saved=models.map(model=>({model,visibility:[model,...model.children].map(item=>[item,item.visible]),position:model.position.clone(),scale:model.scale.clone(),material:model.userData.planet.material,stars:model.userData.chartStars.geometry,lines:model.userData.chartLines.geometry})),previewVisible=this.homePreview.visible;
    try{
      for(const batch of this.enemyBatches){this.dummy.position.set(-10000,0,0);this.dummy.updateMatrix();batch.setMatrixAt(0,this.dummy.matrix);batch.count=1;batch.visible=true;}
      for(const model of this.wordMonsters)model.group.visible=true;for(const model of Object.values(this.monsters))model.group.visible=true;this.homePreview.visible=true;
      for(let i=0;i<models.length;i++){
        const model=models[i];model.visible=true;model.position.set(0,0,-420);model.scale.setScalar(1);for(const child of model.children)child.visible=i===0;
        if(i<charts.length){model.userData.constellation.visible=true;model.userData.chartStars.geometry=charts[i].stars;model.userData.chartLines.geometry=charts[i].lines;}
        else{model.userData.planet.visible=true;model.userData.planet.material=this.planetMaterials[BACKGROUND.models.find(model=>model.kind==='sun').texture];}
      }
      models[0].userData.planet.material=this.planetMaterials[0];
      this.particles.count=1;this.dummy.position.set(-10000,0,0);this.dummy.updateMatrix();this.particles.setMatrixAt(0,this.dummy.matrix);
      this.renderer.setRenderTarget(target);await this.renderer.compileAsync(this.scene,this.camera);this.renderer.render(this.scene,this.camera);
      // 所有表情在准备期上传；游玩换面只更换已驻留的几何。
      for(let mood=1;mood<4;mood++){for(const model of Object.values(this.monsters))model.expression.geometry=model.source['expression'+mood];this.renderer.render(this.scene,this.camera);await new Promise(resolve=>setTimeout(resolve,0));}
    }finally{
      this.renderer.setRenderTarget(previousTarget);target.dispose();
      this.particles.count=0;for(const batch of this.enemyBatches){batch.count=0;batch.visible=false;}
      for(const {model,visibility,position,scale,material,stars,lines} of saved){for(const [item,visible] of visibility)item.visible=visible;model.position.copy(position);model.scale.copy(scale);model.userData.planet.material=material;model.userData.chartStars.geometry=stars;model.userData.chartLines.geometry=lines;}
      for(const model of Object.values(this.monsters)){model.group.visible=false;model.expression.geometry=model.source.expression0;}for(const model of this.wordMonsters)model.group.visible=false;this.homePreview.visible=previewVisible;
    }
  }
}
