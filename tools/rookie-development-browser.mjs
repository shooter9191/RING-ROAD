// 独立 localhost 验收；通过实际首页继续、阵容/训练营及结算按钮操作。所用存档为同种子已选秀的新秀。
import assert from 'node:assert/strict';
import { developmentFixture } from './rookie-development-check.mjs';
import { runOffseason } from '../js/dynasty.js';
import { setPlayerFocus,focusReceiptText } from '../js/sim/rookie-development.js';
const base=new URL(process.env.TEST_ORIGIN||'http://127.0.0.1:5178').origin;
assert.ok(['127.0.0.1','localhost','[::1]'].includes(new URL(base).hostname));
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_BIN||undefined,args:['--no-sandbox','--disable-dev-shm-usage']});
try {
 for(const [width,height] of [[320,700],[390,844],[1440,1000]]) {
  const ctx=await browser.newContext({viewport:{width,height},hasTouch:width<500,isMobile:width<500,locale:'zh-CN',reducedMotion:'reduce'});
  await ctx.route('**/*',r=>new URL(r.request().url()).origin!==base?r.abort():new URL(r.request().url()).pathname.startsWith('/api/')?r.fulfill({status:200,json:{ok:true,top:[],entries:[]}}):r.continue());
  const pg=await ctx.newPage();const errors=[];pg.on('pageerror',e=>errors.push(e.message));pg.setDefaultTimeout(9000);
  const click=loc=>width<500?loc.tap():loc.click();
  const {r,pid}=developmentFixture(),p=r.roster.find(x=>x.id===pid);
  const resume=async()=>{await pg.reload();await click(pg.locator('[data-act=resume]'));};
  const panel=pg.getByRole('region',{name:'新秀个人培养'}),select=panel.getByRole('combobox',{name:p.cn+'的培养方向'});
  const roster=async()=>{await pg.locator('#screen-season.is-active').waitFor();await click(pg.getByRole('button',{name:'阵容',exact:true}));await panel.waitFor();};
  await pg.goto(base);await pg.evaluate(async r=>{
   localStorage.setItem('r2r.nick','培养验收');localStorage.setItem('r2r.onboarded','1');
   const {saveState}=await import('/js/state.js');if(!saveState(r))throw Error('fixture');
  },r);
  await resume();await roster();assert.equal(await select.inputValue(),'balanced');
  assert.equal(await panel.locator('select').count(),1);
  const saved=await pg.evaluate(()=>JSON.stringify(APP.state.training));
  const directions=await select.locator('option').allTextContents();assert.deepEqual(directions,['均衡成长','护筐 · 防守 / 篮板','背身进攻 · 进攻 / 体能']);assert(!/隐藏|系数|潜力|上限/.test(await panel.innerText()));
  await select.selectOption('post');await select.selectOption('rim');
  assert.equal(await pg.evaluate(()=>JSON.stringify(APP.state.training)),saved);
  await resume();await roster();assert.equal(await select.inputValue(),'rim');
  const rect=await select.boundingBox();assert(rect.height>=44&&rect.x>=-1&&rect.x+rect.width<=width+1);
  assert(await pg.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  await click(pg.getByRole('button',{name:/回到常规赛/}));
  // 将同一存档推至结算入口（不测试比赛引擎）；结算、读档、显示必须走游戏的真实流程。
  await pg.evaluate(async()=>{const run=APP.state;run.phase='result';run.season.seed=10;run.season.idx=run.season.games.length;run.eliminated=true;
   const {saveState}=await import('/js/state.js');if(!saveState(run))throw Error('end fixture');
  });
  await resume();await pg.locator('#screen-result.is-active').waitFor();await click(pg.getByRole('button',{name:'进入休赛期',exact:true}));
  const refuse=pg.getByRole('button',{name:'放弃并进入休赛期',exact:true});if(await refuse.isVisible())await click(refuse);
  await pg.locator('#screen-offseason.is-active').waitFor();
  setPlayerFocus(r,pid,'rim');const off0=runOffseason(r),wanted=focusReceiptText(off0.aged.find(x=>x.pid===pid).development);
  await pg.getByText(wanted,{exact:true}).waitFor();const before=await pg.evaluate(()=>JSON.stringify([APP.state.roster.map(p=>p.r),APP.state.career,APP.state.offseason.aged]));
  await resume();await pg.getByText(wanted,{exact:true}).waitFor();assert.equal(await pg.evaluate(()=>JSON.stringify([APP.state.roster.map(p=>p.r),APP.state.career,APP.state.offseason.aged])),before);
  assert.deepEqual(errors,[]);
  console.log(`✓ Chromium ${width}×${height}：真实首页继续 → 阵容训练营选择、改选、读档、进入休赛期与成长报告刷新，${p.cn}：${wanted}`);
  await ctx.close();
 }
} finally {await browser.close();}
