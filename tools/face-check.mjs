// 用真实的头像渲染入口核对球员映射，不需要在 Node 里安装画布库。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { POOL } from '../js/data/players.js';
import { FACE_ATLAS } from '../js/data/face-atlas.js';

const images = [];
globalThis.Image = class {
  constructor() { images.push(this); }
  set src(url) {
    this.url = url;
    const file = readFileSync(new URL(url));
    if (url.endsWith('.png')) {
      this.naturalWidth = file.readUInt32BE(16);
      this.naturalHeight = file.readUInt32BE(20);
    }
  }
};
const { playerSprite } = await import('../js/ui/court-pixel.js');
const draws = [];
const ctx = new Proxy({drawImage: (...args) => draws.push(args)}, {get: (g,k) => g[k] ?? (() => {})});
globalThis.document = {createElement: () => ({getContext: () => ctx, style:{}, setAttribute(){}})};
function render(p) {
  draws.length = 0;
  playerSprite(p, {mode:'full', box:180});
  return draws.slice();
}
const regions = new Set();
for (const p of POOL) {
  const calls = render(p);
  assert.equal(calls.length, 1, p.id + ' 缺少头像');
  const [img,x,y,w,h] = calls[0];
  assert.ok(x>=0 && y>=0 && w>0 && h>0 && x+w<=img.naturalWidth && y+h<=img.naturalHeight);
  if (FACE_ATLAS[p.id]) assert.deepEqual([x,y,w,h], FACE_ATLAS[p.id].slice(1,5));
  regions.add([img.url,x,y,w,h].join('|'));
  assert.deepEqual(render({...p,id:'o1',sourceId:p.id}), calls);
  assert.deepEqual(render({...p,id:'c1'}), calls);
}
assert.equal(regions.size,POOL.length);
assert.equal(Object.keys(FACE_ATLAS).length,198);
assert.equal(images.filter(i=>i.url.endsWith('.png')).length,6);
for (let faceId = 0; faceId < 64; faceId++) {
  const p = { id:'rk2-' + faceId, cn:'新秀', pos:'PG', faceId };
  const calls = render(p);
  assert.equal(calls.length, 1);
  const [img,x,y,w,h] = calls[0];
  assert.ok(img.url.endsWith('/virtual-64.png'));
  assert.ok(x >= 0 && y >= 0 && x+w <= img.naturalWidth && y+h <= img.naturalHeight);
  assert.equal(Math.floor(x/40) + 8*Math.floor(y/40), faceId);
  assert.deepEqual(render({...p,id:'c1'}), calls);
  assert.deepEqual(render({...p,id:'o2',sourceId:p.id}), calls);
}
assert.equal(render({id:'rk1-1',cn:'旧档',pos:'PG'}).length,1);
assert.equal(render({id:'c1',cn:'旧档新秀',pos:'PG'}).length,1);
assert.equal(render({id:'rookie',pos:'PG',cn:'新秀'}).length,0);
const sheet = images.find(i=>i.url.includes('/roster-'));
sheet.naturalWidth = 0;
assert.equal(render(POOL[0]).length,0);
console.log('✓ 202 个原版头像、64 个虚拟头像、对手与快照映射、单张图集复用及缺图回退');
