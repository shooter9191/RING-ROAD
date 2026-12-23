// 只访问本机的两个已有入口：暂不新增玩法，体验服与救火档不借用主游戏界面。
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const {chromium}=createRequire(import.meta.url)('playwright');
const url=new URL(process.env.LOCAL_GAME || 'http://127.0.0.1:5178/');
assert(['127.0.0.1','[::1]','localhost'].includes(url.hostname));
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE || undefined});
try{
 for(const [format,query] of [['expanded15','?experiment=15'],['rescue15','?challenge=rescue']]){
  const ctx=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,reducedMotion:'reduce'}),errors=[];
  await ctx.route('**/*',r=>{const u=new URL(r.request().url());return u.origin!==url.origin?r.abort():u.pathname.startsWith('/api/')?r.fulfill({json:{entries:[],records:[],top:[]}}):r.continue();});
  const p=await ctx.newPage();p.setDefaultTimeout(12000);p.on('pageerror',e=>errors.push(e.message));
  const b=name=>p.getByRole('button',{name,exact:true});
  await p.goto(new URL(query,url).href);await p.waitForFunction(()=>!!window.APP);
  const codex=p.locator('[data-act=codex]');
  if(await codex.isVisible()){
   await codex.tap();await p.getByRole('searchbox',{name:'搜索球员姓名'}).fill('Gary Payton');await p.locator('.cx-card').first().tap();
   await p.locator('.pd-panel').waitFor();assert.equal(await p.locator('.pd-signature-lesson').count(),0);
   await p.keyboard.press('Escape');
  }
  await p.evaluate(async fmt=>{
   const st=await import('/js/state.js'),{saveNick}=await import('/js/ui/player.js');
   const {default:opening}=await import('/js/data/rescue-opening.js'),run=structuredClone(opening);
   if(fmt==='rescue15'){const {RESCUE_SCENARIO}=await import('/js/sim/season-format.js');run.scenario={id:RESCUE_SCENARIO};}
   else delete run.scenario;
   run.seasonFormat=fmt;saveNick('独立赛制验收');
   const {quickSim}=await import('/js/screens/season.js'),{findTeam}=await import('/js/data/teams.js');
   if(run.season.idx!==7)throw Error('非预期夹具');
   const f=run.season.games[7];quickSim(run,findTeam(f.oppId),f);
   run.roster[0].injury=2;run.roster[0].playHurt=false;
   if(!st.saveState(run))throw Error('独立夹具写入失败');
  },format);
  await p.reload();await p.locator('[data-act=resume]').tap();await p.waitForFunction(()=>APP.screen==='season');
  assert.equal(await p.evaluate(()=>APP.state.season.idx),8);assert.equal(await b('末节待命').count(),0);
  assert.equal(await p.locator('.franchise-race,.franchise-records').count(),0);
  await b('临场指挥').tap();await b('叫暂停 3').tap();await b('继续比赛').waitFor();
  await p.locator('.break-extra > summary').tap();
  assert.equal(await p.locator('.break-zone,.break-last-defense').count(),0);
  const check=await p.evaluate(()=>[APP.state.seasonFormat,__GAME__.box[APP.state.roster[0].id].sec,__GAME__.lastDefensePlan||null,__GAME__.zoneCall||null,Boolean(__GAME__.assistFlow)]);
  assert.deepEqual(check,[format,0,null,null,false]);assert.deepEqual(errors,[]);await ctx.close();
  console.log(format+'：原入口与存档恢复正常，第九场无新形势板/纪录榜/末节待命，无破解联防或最后一防布置。');
 }
}finally{await browser.close();}
