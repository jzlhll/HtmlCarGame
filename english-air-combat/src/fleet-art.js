const cockpits = {
  crescent: `<g fill="none" stroke="#f9cd82" stroke-width="2.4"><ellipse cx="48" cy="39" rx="21" ry="7" transform="rotate(-24 48 39)"/></g><circle cx="65" cy="31" r="3" fill="#fff3b0"/><path d="M9 26Q12 56 37 62L41 52Q21 51 9 26ZM87 26Q83 57 60 62L56 52Q74 51 87 26Z" fill="#35b9ad"/>
    <path d="M25 56 34 61 32 72 25 69ZM71 56 62 61 64 72 71 69Z" fill="#20485c"/>
    <circle cx="48" cy="48" r="12" fill="#245369" stroke="#f3c583" stroke-width="3"/><circle cx="47" cy="46" r="7" fill="#66e5d4"/><circle cx="44" cy="43" r="2.5" fill="#fff6d4"/>`,
  swift: `<path d="M48 8 43 46 14 72 40 59 49 41Z" fill="#3186ad"/><path d="M54 45 81 75 60 64Z" fill="#ff9a5c"/>
    <path d="M49 23 53 43 48 56 44 46Z" fill="#173b57" stroke="#aaf0f1" stroke-width="2"/><path d="M45 72 49 61 52 71 49 77Z" fill="#28485b"/>`,
  manta: `<path d="M4 40Q23 39 37 23Q33 44 19 56ZM92 41Q74 39 59 22Q65 43 79 54Z" fill="#337a90"/>
    <path d="M9 42 22 40 16 46ZM87 43 77 40 82 47Z" fill="#ffe4a0"/><path d="M33 41Q48 29 63 41L58 49Q48 42 38 50Z" fill="#163e58" stroke="#72d9d5" stroke-width="2"/>
    <path d="M47 54 54 55 50 77 45 66Z" fill="#429b9a"/>`,
  kestrel: `<path d="M15 30 21 19 26 25 27 47 20 56ZM81 30 75 19 70 25 69 47 76 56Z" fill="#cb694b"/>
    <path d="M17 54 26 47 25 70 21 75ZM79 54 70 47 71 70 75 75Z" fill="#235066"/>
    <path d="M48 33 54 46 48 57 42 46Z" fill="#264661" stroke="#ffdc84" stroke-width="2.4"/><path d="M28 55 38 50M68 55 58 50" stroke="#f0915b" stroke-width="4"/>`,
  hammer: `<path d="M12 18 21 12H75L84 18 80 28H16Z" fill="#244d60"/><path d="M18 18h13l-3 7H16Zm19 0h12v7H34Zm19 0h18l3 7H54Z" fill="#84dfd7"/>
    <path d="M12 29h15l-3 6-10-2Zm72 0H69l3 6 10-2Z" fill="#f0ad4d"/><path d="M39 41h18v17H39Z" fill="#385969"/>
    <path d="m32 61 9-4 2 22-9-5Zm32 0-9-4-2 22 9-5Z" fill="#dc954c"/><path d="M44 62h8v17h-8Z" fill="#203e50"/>`,
  petrel: `<g fill="#193e52" stroke="#d4ab70" stroke-width="3"><circle cx="20" cy="44" r="13"/><circle cx="76" cy="44" r="13"/></g>
    <g fill="#6ce1d2"><path d="M20 33 24 41 31 45 22 47 16 54 16 45 10 39 18 40ZM76 33 80 41 87 45 78 47 72 54 72 45 66 39 74 40Z"/></g>
    <path d="M46 23Q55 26 53 43L48 49 42 43Z" fill="#244b63" stroke="#92e2d9" stroke-width="2"/><path d="m44 56 8-1-3 19-4-3Z" fill="#cf8753"/>`,
  beetle: `<path d="M41 40Q25 21 5 19Q1 46 35 65L43 56ZM55 40Q71 21 91 19Q95 46 61 65L53 56Z" fill="#77d3c6" stroke="#244e61" stroke-width="2"/>
    <path d="M6 21 35 52 18 37ZM90 21 61 52 78 37Z" fill="#dffff1"/><path d="M45 25Q23 27 18 48Q19 72 43 78L46 53ZM52 25Q73 29 79 48Q77 71 54 79L50 53Z" fill="#dfa43d" stroke="#805935" stroke-width="2"/>
    <path d="M38 29Q23 33 23 50L33 43ZM59 30Q70 34 73 46L66 42Z" fill="#ffe3a0"/>
    <path d="M37 26Q48 18 59 26L54 37 42 37Z" fill="#234e5e"/><path d="m45 43 6-1-2 30Z" fill="#fff0ad"/>
    <path d="m10 53 8 4 2 8-8-3Zm76 0-8 4-2 8 8-3Z" fill="#325868"/>`,
  albatross: `<path d="M3 22 27 27 32 42 7 37ZM93 20 69 26 64 41 89 35Z" fill="#3c579d" stroke="#e9b565" stroke-width="2"/>
    <path d="m10 24 4 14m4-12 5 14M6 30l23 6m57-13-5 14m-3-12-5 14m-6-4 23-6" fill="none" stroke="#8ad7ec" stroke-width="1.5"/><path d="M3 38 12 33 37 41 39 48 13 41 9 46ZM93 36 87 30 59 41 57 48 84 40 87 44Z" fill="#34627b"/>
    <path d="m12 35 7 2-3 5-7-2Zm72-2 6-2 3 5-7 3Z" fill="#ffb365"/>
    <path d="M47 24Q53 27 52 45L49 54 45 49Q43 35 47 24Z" fill="#214259"/><path d="M47 30v11" stroke="#9bf0e5" stroke-width="3"/>
    <path d="M31 77 43 76 41 81ZM65 74 54 77 55 81Z" fill="#517d8b"/>`
};
const exhausts = {
  crescent: {x:[31,65], y:61, length:34},
  swift: {x:[46], y:70, length:51},
  manta: {x:[48], y:78, length:43},
  kestrel: {x:[24,72], y:73, length:38},
  hammer: {x:[40,56], y:84, length:31},
  petrel: {x:[47], y:81, length:36},
  beetle: {x:[32,64], y:79, length:29},
  albatross: {x:[47], y:82, length:40},
};

// 固定在机身之外的承力件和能量部件先绘制，机身覆盖连接处。
const pair=part=>part+'<g transform="translate(96 0) scale(-1 1)">'+part+'</g>';
const frames={
  crescent: pair(`<path d="M39 57Q11 55-6 28L-14 3Q-13 48 10 64L24 72 38 66Z" fill="url(#flight-gilt)" stroke="#54455b" stroke-width="1.6"/>
    <path d="M19 56Q0 44-9 22Q0 53 23 63Z" fill="url(#flight-ice)"/><path d="m-12 21-6-10 1 19 9 12Z" fill="#8ce5dc"/>`),
  swift: pair(`<path d="M42 40 22 57-15 82 7 76-5 87 26 75 44 54Z" fill="url(#flight-violet)" stroke="#3b527c" stroke-width="1.4"/>
    <path d="M40 43 23 57-9 78 17 68Z" fill="#d7fffd"/><path d="m20 76-9 11-13 6 8-10Z" fill="#7fcfe9"/>`),
  manta: pair(`<path d="M48 26Q27 18 15 6Q13 24-16 34Q-5 43 0 61Q23 57 43 74L49 57Z" fill="url(#flight-violet)" stroke="#444575" stroke-width="2"/>
    <path d="M14 16Q10 27-11 34L24 34 39 39Z" fill="#8ededd"/><path d="m-10 36 13 20 21-20Z" fill="#7165ad"/>
    <path d="m-7 36 17 8 15-10 13 7" fill="none" stroke="#fff1cb" stroke-width="1.2"/><g fill="#fff1ad"><circle cx="10" cy="44" r="2"/><circle cx="25" cy="34" r="2.3"/></g>
    <path d="M31 57Q30 83 12 98Q26 93 34 75Z" fill="url(#flight-ice)"/>`),
  kestrel: pair(`<path d="M18 61Q-6 41-6 19L2 0 6 25 15 33 12 9 24 25 29 58 22 77Z" fill="url(#flight-flare)" stroke="#793d57" stroke-width="2"/>
    <path d="m0 16 2 17 12 16-8-19ZM19 40l3 19-7-10Z" fill="#ffeb9a"/><path d="M14 63-4 50 6 70 23 80Z" fill="#df6959"/>`),
  hammer: pair(`<path d="M18 6 8 1-11 9-14 31-8 45 13 45 20 35Z" fill="url(#flight-gilt)" stroke="#57455a" stroke-width="2"/>
    <path d="m-8 14 14-5 6 5-2 16-17 5-3-5Z" fill="#23475c"/><path d="M-6 18 6 14M-7 24l12-4" stroke="#86efda" stroke-width="3"/>
    <path d="M23 41H12l-9 13 6 11h10l7-9Z" fill="url(#flight-alloy)" stroke="#b5bdc4" stroke-width="3"/><circle cx="14" cy="54" r="7" fill="#1b4255" stroke="#edb668" stroke-width="3"/>`),
  petrel: pair(`<circle cx="12" cy="43" r="25" fill="#24435c" stroke="url(#flight-gilt)" stroke-width="4"/>
    <path d="M-15 42a28 28 0 0 1 43-24M-8 62a28 28 0 0 0 36 2" fill="none" stroke="#6fe7e2" stroke-width="3"/>
    <path d="m-12 28-5 8 1 9 5-6Z" fill="#f9d179"/>`),
  beetle: pair(`<path d="M41 37Q25 14-13 4Q-16 26 4 43L30 58Z" fill="url(#flight-ice)" stroke="#b5ffe2" stroke-width="2"/>
    <path d="M36 46Q5 38-13 41Q-12 65 4 79L33 65Z" fill="url(#flight-violet)" stroke="#d2b4ff" stroke-width="2"/>
    <path d="M-10 9 18 36 35 43M-9 45 13 58 28 56M-1 68 13 58" fill="none" stroke="#ecffe5" stroke-width="1.7"/>`),
  albatross: pair(`<path d="m-16 12 41 8 5 19-42-9Zm3 22 44 10 4 17-43-10Z" fill="#344f92" stroke="url(#flight-gilt)" stroke-width="2.8"/>
    <path d="m-13 14 12 3 2 6-12-2Zm15 3 12 2 2 6-13-2Zm-12 20 12 2 1 6-11-3Zm16 3 11 2 1 5-11-2Z" fill="#78c7e2"/>
    <path d="m-7 54 37 10 8-3-4-4Z" fill="#f3c879"/>`)
};
const turbine=`<g class="fleet-rotor"><circle r="18" fill="#163a53" stroke="#91d4d6" stroke-width="2"/>
  ${[0,72,144,216,288].map(angle=>`<path transform="rotate(${angle})" d="M-2-3Q-7-10 0-16Q9-15 10-11L4-7 2 0Z" fill="url(#flight-ice)"/>`).join('')}
  <circle r="4.5" fill="url(#flight-gilt)"/></g>`;
const instruments={
  crescent:`<circle cx="48" cy="39" r="18" fill="#183953" stroke="url(#flight-gilt)" stroke-width="3"/><circle cx="48" cy="39" r="11" fill="url(#flight-lens)"/>
    <g transform="translate(48 39)"><g class="fleet-orbit"><ellipse rx="31" ry="9" transform="rotate(-27)" fill="none" stroke="#ffd889" stroke-width="2.6"/><circle cx="27" cy="-14" r="4.3" fill="#f8dc8f"/><circle cx="-28" cy="13" r="3" fill="#b1f9ec"/></g></g>`,
  swift:`<path d="m48 1 5 35-6 17-4-13Z" fill="url(#flight-ice)" stroke="#2e6280" stroke-width="1.6"/><path d="m46 47 2-13 2-15" fill="none" stroke="white" stroke-width="2"/>
    <path d="m33 60-12 14 9-3-11 14 21-18Z" fill="url(#flight-flare)"/>`,
  manta:`<path d="M28 42Q48 25 68 42L60 51Q48 40 36 51Z" fill="url(#flight-lens)" stroke="#87eceb" stroke-width="2"/>
    <path d="M47 64Q59 88 41 103Q54 99 57 86Q60 73 52 62Z" fill="url(#flight-violet)"/>`,
  kestrel:pair(`<path d="M17 58 26 51 30 57 26 64 19 67Z" fill="#6b3a54" stroke="#eda45a" stroke-width="2"/>
    <path d="M16 72 25 68 23 83 16 90Z" fill="url(#flight-flare)"/>`),
  hammer:`<path d="M21 9h54l-5 10H25Z" fill="url(#flight-gilt)"/><path d="M37 40h22v9H37Z" fill="#27465a"/><path d="M36 47h24m-23 6h22" stroke="#ffd177" stroke-width="3"/>
    <circle cx="48" cy="68" r="10" fill="#365369" stroke="#c98d54" stroke-width="3"/><path d="m48 60 5 8-5 7-5-7Z" fill="#a2fff2"/>`,
  petrel:`<g transform="translate(12 43)">${turbine}</g><g transform="translate(84 43)">${turbine}</g><path d="M48 19q12 6 7 24l-7 7-6-7q-5-17 6-24Z" fill="url(#flight-lens)" stroke="#e4fff1" stroke-width="2"/>`,
  beetle:`<path d="M44 27Q20 23 18 52l17 20 8-28Zm9 0q24-4 26 25L61 73l-8-29Z" fill="url(#flight-gilt)" stroke="#8f653d" stroke-width="2"/>
    <path d="m48 35 7 12-6 23-8-23Z" fill="url(#flight-lens)" stroke="#f4e7a4" stroke-width="1.8"/>`,
  albatross:`<path d="M34 22q14 15 28-1-1 16-13 19-9-3-15-18Z" fill="url(#flight-gilt)" stroke="#6e6158" stroke-width="1.5"/>
    <path d="m48 30 5-16" stroke="#f6efd0" stroke-width="2"/><circle cx="54" cy="13" r="4" fill="#a4f9f1"/>`
};
export function fleetArt(ship,paint,trail){
  const {x,y,length}=exhausts[ship.id];
  const flames=x.map(center=>`<g transform="translate(${center} ${y})"><path d="M-6-3Q-10 13 0 ${length}Q9 12 6-3Z" fill="${trail}" opacity=".8"/><path d="M-3 0 0 ${Math.round(length*.70)} 3 0Z" fill="#f4ffff"/></g>`).join('');
  return `<svg class="wing-art" viewBox="-20 -3 136 130" aria-hidden="true">${flames}${frames[ship.id]}
    <path d="${ship.hull}" fill="${paint}" stroke="#233f57" stroke-width="2.3" stroke-linejoin="round"/>
    <path d="${ship.hull}" fill="url(#flight-alloy)"/>${cockpits[ship.id]}${instruments[ship.id]}</svg>`;
}
