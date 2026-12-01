import { ASSEMBLY } from './config.js';
import { createRandom } from './random.js';

// 共用矢量岩体与刻面，字母和点击区域不随装饰转动。
const outlines=[
  'M23 9 50 4 78 11 103 25 115 47 107 71 86 91 57 96 29 87 9 68 5 43Z',
  'M28 7 59 5 87 16 108 37 114 63 95 84 67 96 39 91 15 78 5 53 12 27Z',
  'M15 24 37 8 68 5 94 18 113 42 109 70 87 89 58 95 27 87 8 65 5 42Z',
  'M29 8 62 4 90 17 110 38 115 61 97 81 72 96 42 93 17 80 6 58 10 31Z'
];
const salvagePanels=[
  'M23 9 50 4 62 25 37 38 10 32Z',
  'M28 7 59 5 70 23 41 33 12 27Z',
  'M15 24 37 8 68 5 54 24 26 37Z',
  'M29 8 62 4 56 23 31 40 10 31Z'
];
// 三套邪恶战机共用固定矢量皮肤，四轮题面在开局预建。
export function evilSprite(skin=0){
  const bodies=[
    '<path d="M60 8 76 31 79 42 112 57 104 76 78 68 72 91 60 82 48 91 42 68 16 76 8 57 41 42 44 31Z" fill="var(--enemy-body)" stroke="var(--enemy-edge)" stroke-width="2"/><path d="m38 44-15-23 28 14m31 9 15-23-28 14" fill="var(--enemy-edge)"/>',
    '<path d="m60 9 19 22 9 12 28-9-8 34-24 5-11 19-13-10-13 10-11-19-24-5-8-34 28 9 9-12Z" fill="var(--enemy-body)" stroke="var(--enemy-edge)" stroke-width="2"/><path d="m20 43 24 9-5 13-18-6m79-16-24 9 5 13 18-6" fill="#151b34"/>',
    '<path d="M60 6 81 33 110 43 114 64 85 78 73 76 60 96 47 76 35 78 6 64 10 43 39 33Z" fill="var(--enemy-body)" stroke="var(--enemy-edge)" stroke-width="2"/><path d="m13 50 24-7-5 23-18-5m93-11-24-7 5 23 18-5" fill="var(--enemy-edge)"/>'
  ];
  const panels=[
    'M13 58 38 47 31 56 17 65Z M44 31 53 35 50 39Z',
    'M9 39 28 47 23 51 12 48Z M18 61 36 65 31 69Z',
    'M12 46 37 36 31 44 13 51Z M16 62 32 65 27 70Z'
  ];
  const armor='<g fill="#c6fffa"><path d="'+panels[skin]+'"/><path d="'+panels[skin]+'" transform="translate(120) scale(-1 1)" opacity=".65"/></g>';
  return '<svg class="evil-art skin-'+skin+'" viewBox="0 0 120 104" aria-hidden="true" focusable="false">'+bodies[skin]+armor+'<path d="m42 41 14 7-11 10-8-8m41-9-14 7 11 10 8-8" fill="#fff0bd"/><path d="m40 38 17 5m23-5-17 5" stroke="#180e27" stroke-width="5" stroke-linecap="round"/><path d="M43 65q17 14 34 0l-8 2-3 8-5-7-5 7-5-8Z" fill="#191526"/><path d="m53 21 7-8 7 8-7 9Z" fill="var(--enemy-edge)"/></svg>';
}
export function machineSprite(cannon=false){
  const head=cannon
    ? '<path d="M57 59 60 12 64 5h12l4 7 3 47Z" fill="#54839b" stroke="#adcfd8" stroke-width="2"/><path d="M65 11h10l2 10H63Z" fill="#193953"/><path d="M66 24h7v25h-7Z" fill="#92f5e4"/><circle cx="70" cy="60" r="21" fill="#39647e" stroke="#9adcd9" stroke-width="3"/>'
    : '<path d="m31 14 18 24h42l18-24 15 12-24 34H40L16 26Z" fill="#4b8299" stroke="#bbe7eb" stroke-width="2"/><path d="m25 26 7-5 13 19-7 5Zm90 0-7-5-13 19 7 5Z" fill="#84f7dc"/><path d="M45 40h50l-6 19H51Z" fill="#21485d"/><path d="M53 43h34l-2 5H55Z" fill="#ffd582"/>';
  return `<svg class="machine-art" viewBox="0 0 140 94" aria-hidden="true" focusable="false">
    ${head}
    <path d="m28 72 16-19h52l16 19 4 12H24Z" fill="#375b75" stroke="#9cc5d6" stroke-width="2"/>
    <path d="m31 70 15-14h14L46 73Z" fill="#81b7ca"/><path d="M79 56h16l13 15-16 2Z" fill="#214057"/>
    <path d="M59 59h22l4 9-6 6H61l-6-6Z" fill="#23394e" stroke="#a9c7cc"/>
    <path d="m70 59 6 7-6 6-6-6Z" fill="#ffd580"/>
    <path d="M18 77h104v10H18Z" fill="#193449" stroke="#82a9ba" stroke-width="2"/>
    <path d="M26 81h17m54 0h17" stroke="#8ef1d9" stroke-width="3"/>
  </svg>`;
}
export function salvageSprite(index){
  const [minimum,maximum]=ASSEMBLY.visuals.turnSeconds,seconds=minimum+index*17%(maximum-minimum+1);
  return '<span class="fragment-rock salvage-metal" style="--rock-turn:'+seconds+'s;--rock-delay:-'+(index*7%seconds)+'s;--rock-direction:'+(index%2?'reverse':'normal')+';--rock-angle:'+((index%5-2)*3)+'deg" aria-hidden="true"><svg class="rock-art" viewBox="0 0 120 100"><path d="'+outlines[index%4]+'" fill="#34586f" stroke="#9acbd7" stroke-width="2"/><path d="'+salvagePanels[index%4]+'" fill="#89b6c7"/><path d="M17 55 23 67 39 76M77 80 90 74 99 60" stroke="#9bb3bd" opacity=".35" fill="none"/><path d="M21 59l6 9 10 4m45-48 8 4" stroke="#9bf5da" stroke-width="2"/><circle cx="25" cy="24" r="3" fill="#f3cc92"/><circle cx="91" cy="67" r="3" fill="#c3dfdf"/></svg></span>';
}

// 星球、裂隙、喷流和表面碎块只在开局构造，动画共享父级时间参数。
export function novaSprite(seed,hue){
  const random=createRandom(seed^0x42555253),{sparks,debris}=ASSEMBLY.visuals.nova;
  const rays=Array.from({length:sparks},(_,index)=>'<i class="nova-spark" style="--angle:'+(index*360/sparks+random()*5)+'deg;--travel:'+(random()*.7+.3)+';--length:'+(8+random()*28)+'px;--fade:'+(random()*.6+.4)+'"></i>').join('');
  const chunks=Array.from({length:debris},(_,index)=>{const angle=index*Math.PI*2/debris+random()*.18;return '<i class="nova-debris" style="--dx:'+Math.cos(angle)+';--dy:'+Math.sin(angle)+';--travel:'+(random()*.6+.22)+';--spin:'+(random()*650-325)+'deg;--chip:'+(7+random()*17)+'px;--fade:'+(random()*.5+.5)+'"></i>';}).join('');
  return '<div class="nova-event" aria-hidden="true" style="--planet-hue:'+hue+'"><div class="nova-aura"></div><div class="nova-halo"></div><div class="nova-planet"><svg class="nova-fractures" viewBox="0 0 200 200"><path d="M94 0 89 24 110 38 93 68 117 88 108 109 121 133 106 150 110 181 103 200M93 68 62 61 47 83 17 74 0 92M108 109 139 99 150 125 180 119 200 141M110 38 139 31 151 8M47 83 57 115 24 134 0 129M106 150 61 153 45 176 16 181"/></svg></div><div class="nova-ejecta">'+rays+chunks+'</div><div class="nova-core"></div><div class="nova-flare"></div><div class="nova-shockwave shock-one"></div><div class="nova-shockwave shock-two"></div><div class="nova-cloud"></div></div>';
}
