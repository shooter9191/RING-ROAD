// 用真实的头像渲染入口核对球员映射，不需要在 Node 里安装画布库。
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { POOL } from '../js/data/players.js';
import { ALL_PLAYERS } from '../js/data/player-editions.js';
import { FACE_ATLAS } from '../js/data/face-atlas.js';
import { skinArt } from '../js/ui/skin-art.js';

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
const { portraitSource } = await import('../js/ui/photo.js');
globalThis.document = {createElement() {
  const draws = [], pixels = [], clears = [], stack = [], details = [];
  let sx = 1, sy = 1;
  const ctx = new Proxy({
    save() { stack.push([sx,sy]); },
    restore() { [sx,sy] = stack.pop(); },
    scale(x,y) { sx *= x; sy *= y; },
    drawImage(...args) {
      // 肤色图只用像素绘制。修补过的头像也有像素，但保留原图绘制记录。
      if (args[0].pixels?.length && !args[0].draws.length) {
        const [sheet,x,y,w,h,,,dw,dh] = args;
        assert.ok(x>=0 && y>=0 && x+w<=sheet.width && y+h<=sheet.height && dw>0 && dh>0);
        details.push(args.slice(0,5));
        return;
      }
      const [w,h] = args.length === 9 ? args.slice(3,5) : [args[0].width,args[0].height];
      const [dw,dh] = args.slice(-2);
      assert.ok(Math.abs(Math.abs(sx*dw/w) - Math.abs(sy*dh/h)) < 1e-6, '头像不能随身材横向拉伸');
      draws.push(args);
    },
    fillRect: (x,y) => pixels.push([x,y]),
    clearRect: (...args) => clears.push(args),
  }, {get: (g,k) => g[k] ?? (() => {})});
  return {getContext: () => ctx, draws, pixels, clears, details, style:{}, setAttribute(k,v) { this[k] = v; }};
}};
function render(p, mode = 'full') {
  return playerSprite(p, {mode, box:180}).draws;
}
const regions = new Set();
for (const id of ['p027','p106']) {
  const p = POOL.find(p => p.id === id);
  const art = skinArt(FACE_ATLAS[id][5]);
  assert.equal(art.colors[2], FACE_ATLAS[id][5]);
  const {details} = playerSprite(p, {mode:'full', box:180});
  assert.ok(details.every(([sheet]) => sheet === art.sheet), id + ' 全身共用头像肤色');
  for (const part of ['neck','shoulder','forearm','palm','thigh','knee','calf']) {
    assert.ok(details.some(([,x,y]) => x === art[part][0] && y === art[part][1]), id + ' ' + part);
  }
  assert.equal(playerSprite(p, {mode:'head'}).details.length,0);
}
const harden = playerSprite(POOL.find(p => p.id === 'p132'), {mode:'full'});
const skin = skinArt('#a85532');
const regionsOf = part => harden.details.filter(([,x,y]) => x === skin[part][0] && y === skin[part][1]).length;
assert.equal(regionsOf('palm'),2,'护臂末端仍有手掌');
assert.equal(regionsOf('forearm'),1,'护臂保留原色');
assert.equal(regionsOf('thigh')+regionsOf('knee')+regionsOf('calf'),0,'紧身裤保留原色');
const sprites = new Map();
const paytonPhoto = 'assets/players/p079.webp?v=6196c21bfdf7';
assert.equal(createHash('sha256').update(readFileSync(new URL('../assets/players/p079.webp',import.meta.url))).digest('hex').slice(0,12),paytonPhoto.split('?v=')[1]);
const repaired = {p027:43, p086:40, p107:39};
for (const p of POOL) {
  const calls = render(p);
  assert.equal(calls.length, 1, p.id + ' 缺少头像');
  const sprite = calls[0][0];
  sprites.set(p.id, calls[0].slice(0,5));
  if (repaired[p.id]) {
    assert.equal(sprite.height, repaired[p.id]);
    assert.equal(sprite.draws.length, 1);
    assert.equal(render(p,'head')[0][0], sprite);
    const rows = FACE_ATLAS[p.id][7];
    assert.ok(rows.every(row => /^ *[0-5]+$/.test(row) && row.length <= sprite.width));
    assert.equal(new Set(sprite.pixels.map(([,y]) => y)).size, rows.length);
    assert.ok(sprite.pixels.some(([,y]) => y === sprite.height - 1));
  }
  if (p.id === 'p132') {
    assert.equal(render(p,'head')[0][0], sprite);
    assert.ok(sprite.clears.some(([x,y,w]) => x === 0 && y === 32 && w >= 6), '哈登旧领口已去除');
  }
  const [img,x,y,w,h] = sprite.draws ? sprite.draws[0] : calls[0];
  assert.ok(x>=0 && y>=0 && w>0 && h>0 && x+w<=img.naturalWidth && y+h<=img.naturalHeight);
  if (FACE_ATLAS[p.id]) assert.deepEqual([x,y,w,h], FACE_ATLAS[p.id].slice(1,5));
  regions.add([img.url,x,y,w,h].join('|'));
  assert.deepEqual(render({...p,id:'o1',sourceId:p.id}), calls);
  assert.deepEqual(render({...p,id:'c1'}), calls);
}
assert.equal(regions.size,POOL.length);
for (const p of ALL_PLAYERS) {
  const expected = sprites.get(p.personId || p.id);
  assert.ok(expected);
  assert.deepEqual(render(p)[0].slice(0,5), expected, p.id);
  assert.deepEqual(render({id:p.id, pos:p.pos})[0].slice(0,5), expected, p.id + ' 仅时期编号');
  assert.deepEqual(render({id:'c1', personId:p.personId, pos:p.pos})[0].slice(0,5), expected, p.id + ' 比赛席位');
  assert.deepEqual(render({...p,id:'o1',sourceId:p.id})[0].slice(0,5), expected, p.id);
}
assert.equal(Object.keys(FACE_ATLAS).length,198);
// 老佩顿的单人球场素材与照片共用同一身份；旧档时期编号、对手席位也走这一路。
for (const p of [POOL.find(p=>p.id==='p079'), ...ALL_PLAYERS.filter(p=>p.personId==='p079')]) {
  for (const ref of [p, {id:p.id}, {id:'o1',sourceId:p.id}]) {
    assert.equal(portraitSource(ref),paytonPhoto);
    const [[img,x,y,w,h]]=render(ref,'head');
    assert.ok(img.url.endsWith('/payton-56.png'));
    assert.deepEqual([x,y,w,h],[0,0,31,36]);
  }
}
assert.equal(images.filter(i=>i.url.endsWith('.png')).length,7);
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
assert.equal(render(POOL.find(p=>p.id==='p027')).length,0);
console.log('✓ 202 个原版头像、等比绘制、下颌与领口修整、时期卡与对手映射、64 个虚拟头像和缺图回退');
