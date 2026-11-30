import * as THREE from 'three';
import { SIGN_COLORS } from './streetscape.js';

const face = new THREE.PlaneGeometry(1, 1);
const post = new THREE.BoxGeometry(0.055, 1.9, 0.055);
const timber = new THREE.MeshLambertMaterial({ color: 0x685b46 });
const facadeSigns = {
  residential: { offset: 0.419, height: 0.22, width: 0.24 },
  commercial: { offset: 0.746, height: 0.318, width: 0.60 },
};
const directions = { north: [0, -1], south: [0, 1], east: [1, 0], west: [-1, 0] };

// 用同一张牌面的材质绘制正反两面，文字与街景共同参与深度遮挡。
export function createSigns() {
  const group = new THREE.Group();
  const entries = new Map();
  const materials = new Map();
  function acquire(plaque) {
    const key = JSON.stringify([plaque.color, plaque.text]);
    let asset = materials.get(key);
    if (!asset) {
      const canvas = document.createElement('canvas');
      canvas.width = 384;
      canvas.height = 96;
      const ctx = canvas.getContext('2d');
      const [, background, ink] = SIGN_COLORS[plaque.color];
      ctx.fillStyle = background;
      ctx.fillRect(0, 0, 384, 96);
      ctx.strokeStyle = ink;
      ctx.lineWidth = 2;
      ctx.strokeRect(5, 5, 374, 86);
      ctx.fillStyle = ink;
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'center';
      ctx.font = 'bold 48px "PingFang SC", "Microsoft YaHei", sans-serif';
      const fontSize = Math.min(48, Math.floor(48 * 354 / Math.max(1, ctx.measureText(plaque.text).width)));
      ctx.font = `bold ${fontSize}px "PingFang SC", "Microsoft YaHei", sans-serif`;
      ctx.fillText(plaque.text, 192, 49);
      const texture = new THREE.CanvasTexture(canvas);
      texture.colorSpace = THREE.SRGBColorSpace;
      asset = { key, count: 0, material: new THREE.MeshBasicMaterial({ map: texture, toneMapped: false }) };
      materials.set(key, asset);
    }
    asset.count++;
    return asset;
  }

  function remove(key) {
    const entry = entries.get(key);
    if (!entry) return;
    group.remove(entry.board);
    entries.delete(key);
    if (--entry.asset.count === 0) {
      entry.asset.material.map.dispose();
      entry.asset.material.dispose();
      materials.delete(entry.asset.key);
    }
  }

  function place(key, item, plaque, groundHeight) {
    if (!plaque?.text) { remove(key); return; }
    const facade = facadeSigns[item.type];
    let entry = entries.get(key);
    const assetKey = JSON.stringify([plaque.color, plaque.text]);
    if (entry?.asset.key !== assetKey) {
      const asset = acquire(plaque);
      remove(key);
      const board = new THREE.Group();
      const front = new THREE.Mesh(face, asset.material);
      const back = new THREE.Mesh(face, asset.material);
      back.rotation.y = Math.PI;
      front.position.z = 0.031;
      back.position.z = -0.031;
      board.add(front, back);
      if (item.entrance && !facade) {
        for (const x of [-0.36, 0.36]) {
          const support = new THREE.Mesh(post, timber);
          support.position.set(x, -1.05, 0);
          board.add(support);
        }
      }
      group.add(board);
      entry = { board, asset };
      entries.set(key, entry);
    }
    const { board } = entry;
    const [dx, dz] = directions[item.direction];
    const street = !item.entrance;
    const width = facade?.width ?? (street ? 0.96 : 0.55);
    const anchor = item.entrance ?? item;
    const offset = facade?.offset ?? (street ? 0 : 0.41);
    const h = facade?.height ?? (street ? (item.type === 'landmark' ? 0.48 : 0.83) : 0.27);
    const x = facade ? item.x + item.width / 2 : anchor.x + 0.5;
    const y = facade ? item.y + item.height / 2 : anchor.y + 0.5;
    board.position.set(x + dx * offset, groundHeight + h, y + dz * offset);
    if (item.type === 'landmark') {
      board.position.x += dx * 0.39;
      board.position.z += dz * 0.39;
    }
    board.rotation.y = Math.atan2(dx, dz);
    board.scale.set(width, width / 4, 1);
  }

  return { group, place, prune(keys) { for (const key of entries.keys()) if (!keys.has(key)) remove(key); } };
}
