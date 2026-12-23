// Local game only. No leaderboard submissions.
import assert from 'node:assert/strict';
import {summer} from './final-season-cap-check.mjs';
const base=new URL(process.env.TEST_ORIGIN||'http://127.0.0.1:5257').origin;
assert.ok(['127.0.0.1','localhost'].includes(new URL(base).hostname));
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_BIN||undefined,args:['--no-sandbox','--disable-dev-shm-usage','--disable-gpu']});
try {
 for(const [width,height] of [[390,844],[1440,1000]]) {
  const mobile=width<500,ctx=await browser.newContext({viewport:{width,height},hasTouch:mobile,isMobile:mobile,locale:'zh-CN'}),errors=[],writes=[];
  await ctx.route('**/*',r=>{if(r.request().method()!=='GET')writes.push(r.request().method()+' '+r.request().url());return new URL(r.request().url()).origin===base&&r.request().method()==='GET'?r.continue():r.abort();});
  const page=await ctx.newPage();page.setDefaultTimeout(7000);page.setDefaultNavigationTimeout(45000);page.on('pageerror',e=>errors.push(String(e)));
  const press=l=>mobile?l.tap():l.click(),btn=n=>page.getByRole('button',{name:n,exact:true});
  async function open(r) {
   await page.goto(base,{waitUntil:"domcontentloaded"});await page.evaluate(async data=>{localStorage.clear();localStorage.setItem('r2r.nick','工资审核');localStorage.setItem('r2r.onboarded','1');
   const S=await import('/js/state.js');if(!S.saveState(data))throw Error('seed save');},r);
   await page.reload({waitUntil:"domcontentloaded"});await press(page.locator('[data-act=resume]'));await page.locator('#screen-offseason.is-active').waitFor();
  }
  const read=()=>page.evaluate(async()=>{const s=APP.state,d=(await import('/js/state.js')).loadState();return [s.seasonNo,d.seasonNo,s.roster.length,d.roster.length,s.cap,d.cap];});
  const start=async()=>{await press(btn('开始第 15 季'));const confirm=page.getByRole('button',{name:/放弃本届 .* 签并开赛/});if(await confirm.count())await press(confirm);};
  const s=summer();s.roster[0].locked=true;
  await open(s);assert.equal(await btn('开始第 15 季').count(),0);
  const warning=page.getByRole('region',{name:'第15季工资审核'});
  assert.match(await warning.innerText(),/128\.1M/);assert.match(await warning.innerText(),/0\.1M/);
  await press(btn('去调整名单'));await press(btn('解锁'+s.roster[0].cn));await press(btn('确认解锁'));
  await press(btn('裁掉'+s.roster[0].cn));await press(btn('取消'));assert.equal((await read())[2],8);
  await press(btn('裁掉'+s.roster[0].cn));await press(btn('确认裁员'));
  assert.equal((await read())[3],7);await press(btn('PG · 落选秀'));assert.equal((await read())[3],8);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'no horizontal overflow');
  assert.ok(await page.evaluate(async()=>{const d=(await import('/js/state.js')).loadState(),id=d.roster.find(p=>p.walkOn).id;return d.dexCounted.includes(id)&&JSON.parse(localStorage.getItem('r2r.dex'))[id]===1;}));
  await press(page.locator('button.off-step').filter({hasText:'开赛'}));await start();await page.locator('#screen-season.is-active').waitFor();
  assert.deepEqual(await read(),[15,15,8,8,16,16]);
  await page.reload({waitUntil:"domcontentloaded"});await press(page.locator('[data-act=resume]'));assert.deepEqual(await read(),[15,15,8,8,16,16]);
  // A competing real save revision wins after the UI was rendered. No phantom start, no storage overwritten.
  const exact=summer();exact.roster[0].price=16;await open(exact);
  await page.evaluate(async()=>{const S=await import('/js/state.js'),other=S.loadState();other.externalMarker='other-tab';if(!S.saveState(other))throw Error('competing save');});
  await start();assert.equal((await read())[0],14);assert.ok(await page.evaluate(async()=>(await import('/js/state.js')).loadState().externalMarker==='other-tab'));
  const competing=()=>page.evaluate(async()=>{const S=await import('/js/state.js'),other=S.loadState();other.externalMarker='other-tab';if(!S.saveState(other))throw Error('competing save');});
  const snapshot=()=>page.evaluate(()=>JSON.stringify([APP.state,Object.entries(localStorage).sort()]));
  const heavy=summer();heavy.roster.forEach(p=>p.price=30);heavy.season.storyCapBonus=0;heavy.cap=-100;
  // Submit a real accepted one-for-one salary-reducing trade in the visible trade desk.
  heavy.offseason.step='trade';await open(heavy);
  const deal=await page.evaluate(async()=>{const {ensureLeagueRosters,evaluateTrade}=await import('/js/sim/trade-market.js');const r=structuredClone(APP.state);
    for(const [teamId,os] of Object.entries(ensureLeagueRosters(r)))for(const take of os)for(const give of r.roster){
      const z={teamId,outIds:[give.id],inIds:[take.id]},q=evaluateTrade(r,z);if(q.ok&&q.left>r.cap&&q.left<0)return z;
    }throw Error('expected a real salary-saving trade');});
  await page.getByRole('combobox',{name:'交易对象'}).selectOption(deal.teamId);
  for(const [side,asset] of [['out',deal.outIds[0]],['in',deal.inIds[0]]]){
    const toggle=page.locator('.tr-side-toggle.'+side);if(await toggle.getAttribute('aria-expanded')==='false')await press(toggle);
    await press(page.locator('.tr-asset[data-kind="'+side+'"][data-id="'+asset+'"]'));
  }
  await competing();const tradeBefore=await snapshot();await press(page.locator('#trade-quote-evaluation button').filter({hasText:'提交报价'}));
  assert.equal(await snapshot()===tradeBefore,true,'stale trade kept run, current save and shared dex unchanged');
  // A selected FA replaces a more expensive teammate, after the two-tab race.
  heavy.offseason.step='fill';await open(heavy);
  const target=await page.evaluate(async()=>{const D=await import('/js/dynasty.js');const r=APP.state;
    return r.offseason.fa.find(p=>D.signingPrice(r,p)<30 && D.signingQuote(r,p,{market:true,cutId:r.roster[0].id}).ok).id;});
  const fa=heavy.offseason.fa.find(p=>p.id===target), showAll=page.getByRole('button',{name:/查看全部 .* 人/});
  if(await showAll.isVisible())await press(showAll);const tile=page.locator('.market-list button.market-player').filter({hasText:fa.cn}).first();await press(tile);
  const modal=page.getByRole('dialog',{name:'满员签约 · 选择裁员'});await modal.getByRole('radio',{name:'选择'+heavy.roster[0].cn+'离队'}).check();
  await competing();const faBefore=await snapshot();await press(btn('确认裁员并签约'));assert.equal(await snapshot()===faBefore,true,'stale FA signing kept both rosters and dex unchanged');
  // A discounted renewal while still over cap is an active transaction as well.
  heavy.offseason.step='resign';heavy.offseason.expiring=[heavy.roster[0].id];heavy.roster[0].contract=0;heavy.roster[0].resignPrice=5;
  await open(heavy);await competing();const renewBefore=await snapshot();
  await press(btn('续约'+heavy.roster[0].cn));assert.equal(await snapshot()===renewBefore,true,'stale renewal changed neither contract nor save');
  const term=summer(15);term.career.seasons=15;term.offseason.step='fill';await open(term);
  assert.equal(await btn('结束王朝，算总账').count(),1);assert.equal(await page.locator('.off-step').count(),2);
  assert.equal(await page.locator('.wo-row,.market-list').count(),0);assert.deepEqual(errors,[]);assert.deepEqual(writes,[]);
  console.log(width+'px: locked→manual cut→$0 refill→durable S15 start/reload; stale start stayed S14; stale trade/FA/renew rejected; terminal no recruiting.');await ctx.close();
 }
} finally {await browser.close();}
