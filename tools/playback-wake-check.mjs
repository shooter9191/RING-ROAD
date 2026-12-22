import assert from 'node:assert/strict';
import { waitForPlayback, wakePlayback } from '../js/ui/playback-wake.js';
import { betweenFixtures } from '../js/ui/between-fixtures.js';
const original={setTimeout,clearTimeout};const oldRAF=globalThis.requestAnimationFrame,oldCancel=globalThis.cancelAnimationFrame;const pending=new Map();let next=0, calls=0;
globalThis.setTimeout=fn=>{calls++;pending.set(++next,fn);return next};globalThis.clearTimeout=id=>pending.delete(id);
try{
 const c={},other={};const a=waitForPlayback(c),b=waitForPlayback(c),d=waitForPlayback(other,32);
 assert.equal(calls,1,'两个暂停等待均不可创建定时器');wakePlayback(c);wakePlayback(c);assert.deepEqual(await Promise.all([a,b]),[false,false]);assert.equal(pending.size,1);
 const callback=[...pending.values()][0];callback();assert.equal(await d,true);assert.equal(pending.size,0);
 const scheduled=waitForPlayback(c,40);const stale=[...pending.values()][0];c.dead=true;wakePlayback(c);
 assert.equal(await scheduled,false);assert.equal(pending.size,0);stale();assert.equal(await waitForPlayback(c),false,'离场不能再休眠');
 const ac=new AbortController();const y=betweenFixtures(ac.signal);assert.equal(pending.size,1);ac.abort();await y;assert.equal(pending.size,0);
 await betweenFixtures(ac.signal);assert.equal(pending.size,0);
 const frames=new Map();globalThis.requestAnimationFrame=cb=>{frames.set(++next,cb);return next};globalThis.cancelAnimationFrame=id=>frames.delete(id);
 const ctl=new AbortController(),beforePaint=betweenFixtures(ctl.signal);assert.equal(frames.size,1);assert.equal(pending.size,0);
 const cancelledFrame=[...frames.values()][0];ctl.abort();await beforePaint;cancelledFrame();assert.equal(frames.size,0);assert.equal(pending.size,0);
 const ctl2=new AbortController(),afterPaint=betweenFixtures(ctl2.signal);[...frames.values()][0]();frames.clear();assert.equal(pending.size,1);ctl2.abort();await afterPaint;assert.equal(pending.size,0);
}finally{Object.assign(globalThis,original);
 if(oldRAF===undefined)delete globalThis.requestAnimationFrame;else globalThis.requestAnimationFrame=oldRAF;
 if(oldCancel===undefined)delete globalThis.cancelAnimationFrame;else globalThis.cancelAnimationFrame=oldCancel;
}
console.log('✓ 暂停无轮询；继续/跳节可唤醒，已有定时器离场即清；场间取消不留待办');
