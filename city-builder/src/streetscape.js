// 街景独立占用地表格，不参与居民、岗位与管网负荷计算。
export const STREET_ITEMS = {
  tree: { label: '植树', icon: 'park', price: 30, description: '在空地种一棵树' },
  billboard: { label: '广告牌', icon: 'board', price: 100, description: '立牌并写下自己的标语' },
  landmark: { label: '城市灯塔', icon: 'beacon', price: 600, description: '为小镇建一座可命名的地标' },
};
export const TREE_NAMES = { broadleaf: '香樟', pine: '海岸松', blossom: '樱花树' };
export const SIGN_COLORS = {
  green: ['松绿', '#294c43', '#fff6d8'],
  brick: ['砖红', '#853f33', '#fff6d8'],
  sand: ['沙金', '#f1d591', '#253b34'],
  mist: ['雾白', '#e4ece4', '#253b34'],
};
const segments = new Intl.Segmenter('zh', { granularity: 'grapheme' });

export function validPlaque(plaque) {
  return plaque && typeof plaque.text === 'string' && plaque.text.length <= 256 &&
    plaque.text === plaque.text.trim() && !/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/u.test(plaque.text) &&
    [...segments.segment(plaque.text)].length <= 12 && typeof plaque.color === 'string' && Object.hasOwn(SIGN_COLORS, plaque.color);
}

export function streetName(item) {
  if (item.type === 'tree') return TREE_NAMES[item.species];
  return item.plaque?.text || STREET_ITEMS[item.type].label;
}
