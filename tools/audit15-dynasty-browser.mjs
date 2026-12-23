// LOCAL_GAME=http://127.0.0.1:5178 CHROMIUM_EXECUTABLE=/path/to/chromium node tools/audit15-dynasty-browser.mjs
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const { chromium }=createRequire(import.meta.url)('playwright');
const root=new URL(process.env.LOCAL_GAME||'http://127.0.0.1:5178');
assert.ok(['localhost','127.0.0.1','[::1]'].includes(root.hostname));
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_EXECUTABLE||undefined});
try {
  for(const [width,height] of [[390,844],[1440,1000]]) {
    const c=await browser.newContext({viewport:{width,height},isMobile:width<500,hasTouch:width<500,reducedMotion:'reduce'});
    await c.route('**/*',route=>{
      const u=new URL(route.request().url());if(u.origin!==root.origin)return route.abort();
      if(u.pathname.startsWith('/api/'))return route.fulfill({json:{ok:true,top:[],records:[],entries:[]}});
      return route.continue();
    });
    const p=await c.newPage(),errors=[];p.on('pageerror',e=>errors.push(e.message));p.setDefaultTimeout(10000);
    await p.goto(root.href);await p.waitForFunction(()=>!!window.APP);
    const releaseNotice=async()=>{const b=p.locator('#modalRoot button').filter({hasText:/知道了|收下|先不发了/});if(await b.count())await b.first().click();};
    await p.evaluate(async()=>{
      const { saveNick }=await import('/js/ui/player.js');saveNick('本地审计');
      const { retiredRun }=await import('/tools/audit15-dynasty-fixtures.mjs');
      APP.state=retiredRun();APP.go('stats');
    });
    await p.getByRole('button',{name:'队史',exact:true}).click();
    assert.equal(await p.locator('.raf-flag').count(),4);
    for(const [who,n,score] of [['皮尔斯',34,351],['张伯伦',13,278]]) {
      await p.getByRole('button',{name:new RegExp(who+'，'+n+' 号')}).click();
      assert.equal(await p.locator('.jd-total b').innerText(),String(score));
      await p.getByRole('button',{name:'关上',exact:true}).click();
    }
    const expected=await p.evaluate(async()=>{
      const {mvpSeason}=await import('/tools/audit15-dynasty-fixtures.mjs');
      const {r,leader}=mvpSeason();APP.state=r;APP.go('stats',{tab:'联盟'});return leader;
    });
    const top=await p.locator('.st-stars .st-row:not(.st-head)').first().innerText();
    assert.ok(top.includes(expected.cn)&&top.includes(expected.ppg.toFixed(1)),top);
    await p.evaluate(async()=>{
      const {runOffseason}=await import('/js/dynasty.js');
      APP.state.phase='result';runOffseason(APP.state);APP.go('stats',{tab:'队史'});
    });
    assert.ok((await p.locator('.st-history').innerText()).includes('MVP'));
    await p.evaluate(async()=>{
      const {haywood}=await import('/tools/audit15-dynasty-fixtures.mjs'),{saveState}=await import('/js/state.js');
      const r=haywood(2);APP.state=r;
      if(!saveState(r))throw Error('fixture save failed');APP.go('season');
    });
    for(let i=6;i<=9;i++){
      await releaseNotice();await p.getByRole('button',{name:'快速模拟',exact:true}).click();
      await p.waitForFunction(n=>APP.state.season.idx===n,i);
      const {hurt,minutes}=await p.evaluate(async()=>{
        const r=(await import('/js/state.js')).loadState();
        return {hurt:r.league.rookieRights.p036.player.injury,minutes:(r.gameRecaps[0].players.them.find(x=>x.name.includes('海伍德'))?.sec||0)/60};
      });
      assert.equal(hurt,Math.max(0,7-i));
      if(i===9){assert.ok(minutes>0);console.log(width+'px：同号球衣两人实点、MVP 球星榜→队史，跨场刷新后海伍德上阵 '+minutes.toFixed(2)+' 分钟。');}
      else{await p.reload();await p.locator('[data-act="resume"]').click();await p.waitForFunction(()=>APP.screen==='season');}
    }
    assert.deepEqual(errors,[]);assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false);
    await c.close();
  }
} finally {await browser.close();}
