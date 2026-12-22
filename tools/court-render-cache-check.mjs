// No browser dependency: cache keys, native-pixel replay, fallback, and frame ownership.
import assert from 'node:assert/strict';
import { surface,partTile,frameBody,replayBody,bodyBounds } from '../js/ui/court-render-cache.js';
import { createPixelCourt } from '../js/ui/court-pixel.js';
const nop=()=>{},raf=new Map();let id=1,drawn=0;
function canvas(){
  const cv={width:640,height:480,isConnected:true,setAttribute:nop,style:{},dataset:{},classList:{toggle:nop}};
  const ctx=new Proxy({canvas:cv,globalAlpha:1,imageSmoothingEnabled:true,drawImage(){drawn++},createLinearGradient:()=>({addColorStop:nop})},{get:(a,k)=>a[k]??nop});
  cv.getContext=()=>ctx;return cv;
}
const element=()=>({append:nop,setAttribute:nop,remove:nop,isConnected:true,style:{},dataset:{},classList:{toggle:nop},querySelector:element});
globalThis.document={createElement:t=>t==='canvas'?canvas():element()};globalThis.requestAnimationFrame=f=>{raf.set(++id,f);return id};globalThis.cancelAnimationFrame=i=>raf.delete(i);
const tile=surface(40,30),g=canvas().getContext('2d'),cache={};assert.equal(tile.node.width,40);
let paints=0;const emit=()=>{paints++};partTile(cache,'shoe',0,[-7,-9,23,15],emit,g);partTile(cache,'shoe',0,[-7,-9,23,15],emit,g);assert.equal(paints,1,'same source is only rendered once');
partTile(cache,'shoe',1,[-7,-9,23,15],emit,g);assert.equal(paints,2);
const rec={pose:{rot:.5},frameJoints:{hip:[0,0],head:[0,-70],haR:[15,-65],anL:[20,5]},body:{ws:1,hs:1},x:125,y:150,dir:1},v={z:2,ox:0,oy:0};
let bodies=0;const bounds=bodyBounds(rec,v,g.canvas.width,g.canvas.height,.62);assert.ok(bounds.x>=0&&bounds.y>=0&&bounds.w>0);
frameBody(g,rec,v,1,.62,()=>bodies++);const initial=drawn;assert.ok(replayBody(g,rec,1));assert.equal(drawn,initial+1);assert.equal(bodies,1);assert.equal(replayBody(g,rec,2),false,'never reuse an older frame');
globalThis.document.createElement=t=>t==='canvas'?{...element(),getContext:()=>({})}:element();assert.equal(surface(10,10),null);assert.equal(surface(0,10),null);
globalThis.document.createElement=t=>t==='canvas'?canvas():element();
const court=createPixelCourt(element());assert.equal(raf.size,1);const old=[...raf.values()][0];court.setDecisionIdle(true);assert.equal(raf.size,0);old(1000);assert.equal(raf.size,0,'stale active callback cannot restart');
court.refreshDecision();court.refreshDecision();assert.equal(raf.size,1);const still=[...raf.values()][0];raf.clear();still(5000);assert.equal(raf.size,0);
court.setPaused(true);court.refreshDecision();assert.equal(raf.size,0);court.setDecisionIdle(false);assert.equal(raf.size,0,'explicit pause survives drawer exit');
court.setPaused(false);assert.equal(raf.size,1);court.setDecisionIdle(true);court.refreshDecision();court.dispose();assert.equal(raf.size,0,'leave disposes pending still or active frame');
console.log('✓ 成衣片按身份及细节档缓存；原生像素遮挡不可重用旧帧；静帧合并、手动暂停、继续和退出归属正确');
