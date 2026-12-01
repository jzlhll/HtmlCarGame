import { ASSEMBLY } from './config.js';
import { createRandom } from './random.js';

// 四件残骸的轮廓和接口各有来历，中央暗面留给字母。
const salvageParts=[
  `<path d="m5 74 15-28L75 9l-4 15 25-13-7 17 26-8-12 24-44 32-27 12Z" fill="url(#flight-ice)" stroke="#baf3e8" stroke-width="2"/>
    <path d="m19 56 51-39-13 27 25-15-13 23 34-24-12 18-45 27Z" fill="#32648b"/><path d="m7 73 25-9 14 9-19 11Z" fill="url(#flight-gilt)"/>
    <path d="m40 66 17-19-2 10 19-14-15 19 2-8Z" fill="#c2fff1"/>`,
  `<path d="m9 34 27-18 53 1 22 19-4 37-23 13-57-3-17-17Z" fill="#34516c" stroke="#add4db" stroke-width="2"/>
    <path d="m19 58 15-27 40-10-14 33-30 24Z" fill="url(#flight-lens)"/><path d="m28 24 7-9 10 5-21 43-13-5Zm45-5 13 1-22 49-14 9-2-8Z" fill="url(#flight-gilt)" stroke="#805d58" stroke-width="2"/>
    <path d="m82 28 15-3 12 12-5 28-18 11-13-6Z" fill="#32455f" stroke="#afd9db" stroke-width="2.5"/>
    <ellipse cx="91" cy="51" rx="9" ry="15" transform="rotate(20 91 51)" fill="url(#flight-violet)"/><path d="m88 62 8-24" stroke="#eaf9ff" stroke-width="3"/>`,
  `<path d="M11 66Q9 25 48 13q35-11 55 19l9 20-16 3 6 13-17 12-25 8-25-6Z" fill="url(#flight-violet)" stroke="#e2cafa" stroke-width="2.6"/>
    <path d="M20 55q9-35 44-35l-7 12 17 3-13 8 25 1-8 16Z" fill="#433f70"/><circle cx="47" cy="45" r="20" fill="url(#flight-lens)" stroke="#efc386" stroke-width="2"/>
    <path d="M13 59q38 22 92-9l-4 13Q44 94 15 73Z" fill="url(#flight-gilt)"/><path d="m90 22 5-13 7 12-7 10Zm10 10 8-6 4 5-7 7Z" fill="#a7f9e5"/>`,
  `<path d="m6 44 20-8 5-14 12 1L53 9l12 8 2 9 17-3 10 9 14 2 7 15-12 12-4 17-19 1-10 12-16-6-17 3-9-12-17-4Z" fill="url(#flight-alloy)" stroke="#aad6db" stroke-width="3"/>
    <path d="m18 47 13-5 13-11 25 1 21 16-9 20-27 9-24-10Z" fill="#26465e"/><circle cx="58" cy="51" r="16" fill="url(#flight-violet)" stroke="#f6c983" stroke-width="4"/>
    <path d="m57 40 7 10-6 13-6-11Z" fill="#f0ebff"/><path d="m13 49 14-5-2 9-11 4Zm64 27 10-6-2 8-9 4Z" fill="#8cecd9"/>`
];
const escortBodies=[
  `<path d="M40 65Q13 64 4 34l3-20L19 30 17 6 28 21l12 24 9-6 3 25-8 13-13-2Z" fill="url(#flight-flare)" stroke="#ffc68d" stroke-width="2"/>
    <path d="M80 65q27-1 36-31l-3-20-12 16 2-24-11 15-12 24-9-6-3 25 8 13 13-2Z" fill="url(#flight-flare)" stroke="#ffc68d" stroke-width="2"/>
    <path d="m16 39 8 5 11 15-14-8Zm88 0-8 5-11 15 14-8Z" fill="#ffe395"/>
    <path d="m42 46 18-13 18 13-3 20-15 20-15-20Z" fill="#653b65" stroke="#e48c91" stroke-width="2"/>
    <path d="m46 48 12 6-5 7-7-5Zm28 0-12 6 5 7 7-5Z" fill="#fff0a5"/>
    <path d="m48 75 5 3-6 17-2-13Zm24 0-5 3 6 17 2-13Z" fill="#ff8f8d"/>`,
  `<ellipse cx="60" cy="51" rx="30" ry="41" transform="rotate(39 60 51)" fill="none" stroke="url(#flight-violet)" stroke-width="7"/>
    <path d="M9 65Q45 19 109 26l3 5Q79 67 12 78Z" fill="none" stroke="url(#flight-gilt)" stroke-width="5"/>
    <path d="m60 10 20 37-20 40-21-37Z" fill="url(#flight-violet)" stroke="#edd9ff" stroke-width="2"/><path d="m60 16 1 62-13-29Z" fill="#6357ad"/>
    <path d="m60 32 11 17-11 18-10-18Z" fill="url(#flight-lens)" stroke="#fff2be" stroke-width="2"/><path d="m60 43 4 7-4 8-4-8Z" fill="#343358"/>
    <path d="m17 18 6 7-5 10-7-8Zm84 48 6 7-6 11-7-8Z" fill="#96f4dd" stroke="#fff0a6" stroke-width="2"/>`,
  `<path d="M57 62Q32 53 11 16l-6 7 9 27-13-8 7 18 16 14-6-1 15 13 24-10Zm6 0q25-9 46-46l6 7-9 27 13-8-7 18-16 14 6-1-15 13-24-10Z" fill="url(#flight-ice)" stroke="#b4ffe5" stroke-width="2"/>
    <path d="m12 26 23 31-13-6 24 20-19-7Zm96 0L85 57l13-6-24 20 19-7Z" fill="url(#flight-gilt)"/>
    <path d="m60 6 10 18-3 26 7 13-14 20-14-20 7-14-3-26Z" fill="#335571" stroke="#8af5eb" stroke-width="2"/>
    <path d="m60 16 5 12-6 12-4-11Z" fill="url(#flight-lens)"/><path d="m48 70 9 9-8 19 1-12-8 6Zm24 0-9 9 8 19-1-12 8 6Z" fill="url(#flight-violet)"/>
    <path d="m60 77 5 9-5 14-4-12Z" fill="#ffe5a0"/>`
];
export function evilSprite(skin=0){
  return `<svg class="evil-art skin-${skin}" viewBox="0 0 120 104" aria-hidden="true" focusable="false">${escortBodies[skin]}</svg>`;
}
export function machineSprite(cannon=false){
  const head=cannon
    ? `<path d="m39 59 10-16 13-5h16l13 5 10 16Z" fill="#364e70" stroke="#acd7d6" stroke-width="2"/>
       <ellipse cx="70" cy="39" rx="29" ry="12" fill="#23657c" opacity=".7"/>
       <g class="gate-left"><path d="M64 55Q34 55 28 34L32 16 55 3 49 15 42 26 44 36 62 44Z" fill="url(#flight-gilt)" stroke="#ffe5a4" stroke-width="2"/>
       <path d="m32 31 4-11 12-8-9 13-1 9Z" fill="url(#flight-ice)"/><path d="M45 43 25 39l-7-10-2 16 11 13 25 1Z" fill="#527e9b" stroke="#9adcd8" stroke-width="1.8"/></g>
       <g class="gate-right"><path d="M76 55q30 0 36-21l-4-18L85 3l6 12 7 11-2 10-18 8Z" fill="url(#flight-gilt)" stroke="#ffe5a4" stroke-width="2"/><path d="m108 31-4-11-12-8 9 13 1 9Z" fill="url(#flight-ice)"/><path d="m95 43 20-4 7-10 2 16-11 13-25 1Z" fill="#527e9b" stroke="#9adcd8" stroke-width="1.8"/></g>
       <g class="gate-aperture" fill="none"><ellipse cx="70" cy="30" rx="22" ry="16" stroke="#a2ffed" stroke-width="2.4"/><ellipse cx="70" cy="30" rx="29" ry="8" transform="rotate(-27 70 30)" stroke="#dfb2ff" stroke-width="2.4"/></g>
       <path class="gate-core" d="m70 7 10 21-10 16-10-16Z" fill="url(#flight-lens)" stroke="#d8fff1" stroke-width="2"/><path d="m70 11 2 16-5 7Z" fill="#f4fff6"/>`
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
  return `<span class="fragment-rock salvage-metal" data-variant="${index%salvageParts.length}" style="--rock-turn:${seconds}s;--rock-delay:-${index*7%seconds}s;--rock-direction:${index%2?'reverse':'normal'};--rock-angle:${(index%5-2)*3}deg" aria-hidden="true"><svg class="rock-art" viewBox="0 0 120 100">${salvageParts[index%salvageParts.length]}</svg></span>`;
}

export function salvagePreviews(){
  return salvageParts.map((_,index)=>salvageSprite(index)).join('');
}

// 星球、裂隙、喷流和表面碎块只在开局构造，动画共享父级时间参数。
export function novaSprite(seed,hue){
  const random=createRandom(seed^0x42555253),{sparks,debris}=ASSEMBLY.visuals.nova;
  const rays=Array.from({length:sparks},(_,index)=>'<i class="nova-spark" style="--angle:'+(index*360/sparks+random()*5)+'deg;--travel:'+(random()*.7+.3)+';--length:'+(8+random()*28)+'px;--fade:'+(random()*.6+.4)+'"></i>').join('');
  const chunks=Array.from({length:debris},(_,index)=>{const angle=index*Math.PI*2/debris+random()*.18;return '<i class="nova-debris" style="--dx:'+Math.cos(angle)+';--dy:'+Math.sin(angle)+';--travel:'+(random()*.6+.22)+';--spin:'+(random()*650-325)+'deg;--chip:'+(7+random()*17)+'px;--fade:'+(random()*.5+.5)+'"></i>';}).join('');
  const orbit='<svg class="nova-orbits" viewBox="-150 -115 300 230" aria-hidden="true"><g fill="none" stroke-width="3"><ellipse rx="139" ry="39" transform="rotate(-24)" stroke="#ffcf87"/><ellipse rx="125" ry="52" transform="rotate(49)" stroke="#78efeb"/></g><g fill="#fff2b0" stroke="#bd7450" stroke-width="2"><circle cx="-123" cy="59" r="8"/><circle cx="73" cy="90" r="5"/></g></svg>';
  return '<div class="nova-event" aria-hidden="true" style="--planet-hue:'+hue+'"><div class="nova-aura"></div><div class="nova-halo"></div><div class="nova-planet"><svg class="nova-fractures" viewBox="0 0 200 200"><path d="M94 0 89 24 110 38 93 68 117 88 108 109 121 133 106 150 110 181 103 200M93 68 62 61 47 83 17 74 0 92M108 109 139 99 150 125 180 119 200 141M110 38 139 31 151 8M47 83 57 115 24 134 0 129M106 150 61 153 45 176 16 181"/></svg></div>'+orbit+'<div class="nova-ejecta">'+rays+chunks+'</div><div class="nova-core"></div><div class="nova-flare"></div><div class="nova-shockwave shock-one"></div><div class="nova-shockwave shock-two"></div><div class="nova-cloud"></div></div>';
}
