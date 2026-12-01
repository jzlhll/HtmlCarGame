import { SUPPLIES } from './config.js';
export const SUPPLY_SVG=`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="64" height="64">
  <path d="M5 18 32 5 59 18v31L32 62 5 49Z" fill="#b87540" stroke="#ffdf91" stroke-width="2.5" stroke-linejoin="round"/>
  <path d="M32 31 58 19v29L32 60Z" fill="#815448"/>
  <path d="M6 18 32 6 58 18 32 31Z" fill="#ffce72"/>
  <path d="M7 23 32 35 57 23v5L32 40 7 28Z" fill="#513f46"/>
  <path d="m17 13 28 13v18l-5 3V28L12 16Z" fill="#6edbd0"/>
  <path d="M48 13 20 26v18l5 3V28l28-12Z" fill="#adffdf"/>
  <path d="m26 19 3-1 3-5 3 5 5 1-4 4-4-1-4 1 1-3Z" fill="#fff6cf"/>
  <path d="M25 31 32 34 39 31v11l-7 6-7-6Z" fill="#27495a" stroke="#ffe7aa" stroke-width="1.4"/>
  <path d="m32 36 3 3-3 4-3-4Z" fill="#a5ffe4"/>
  <path d="M8 40v8l8 4m40-12v8l-8 4" fill="none" stroke="#ffda85" stroke-width="3"/>
</svg>`;
export function supplySpriteRecipe(){return {format:1,svg:SUPPLY_SVG,width:SUPPLIES.width,height:SUPPLIES.height,padding:SUPPLIES.spritePadding,ratio:Math.max(SUPPLIES.spriteMinPixelRatio,Math.ceil(devicePixelRatio||1)),shadow:SUPPLIES.shadow};}
export async function decodeSupplySprite(source){const image=new Image();image.src=source;await image.decode();return image;}
// 与原 CSS 相同的串联阴影只在准备期栅格化一次，游玩共享已解码图片。
export async function generateSupplySprite(recipe){
  const image=await decodeSupplySprite('data:image/svg+xml;charset=utf-8,'+encodeURIComponent(recipe.svg)),canvas=document.createElement('canvas'),r=recipe.ratio;
  canvas.width=(recipe.width+recipe.padding*2)*r;canvas.height=(recipe.height+recipe.padding*2)*r;
  const context=canvas.getContext('2d');if(!context||!('filter' in context))throw new Error('Canvas filters unavailable');
  context.filter=recipe.shadow.map(([x,y,blur,color])=>'drop-shadow('+x*r+'px '+y*r+'px '+blur*r+'px '+color+')').join(' ');
  context.drawImage(image,recipe.padding*r,recipe.padding*r,recipe.width*r,recipe.height*r);
  return canvas.toDataURL('image/png');
}
