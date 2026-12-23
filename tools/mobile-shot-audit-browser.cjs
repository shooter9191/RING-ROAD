// Browser acceptance: real draft signing, eight-card reveal, live court and replay labels.
// npm run build && CHROMIUM_EXECUTABLE=/path/to/chrome node tools/mobile-shot-audit-browser.cjs dist
const { chromium }=require('playwright');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(process.argv[2]||'dist'),out=process.env.EVIDENCE_DIR,before=process.env.QA_BASELINE==='1';
const mime={'.js':'text/javascript','.html':'text/html','.css':'text/css','.webp':'image/webp','.png':'image/png','.svg':'image/svg+xml','.woff2':'font/woff2','.json':'application/json'};
const dims=(process.env.UI_SIZES||'320x700,390x844,1440x1000').split(',').map(x=>x.split('x').map(Number));
if(out)fs.mkdirSync(out,{recursive:true});
async function run(browser,width,height) {
  const c=await browser.newContext({viewport:{width,height},hasTouch:width<800,isMobile:width<800,locale:'zh-CN'});
  try{
    await c.route('**/*',r=>{const u=new URL(r.request().url());if(u.origin!=='http://127.0.0.1')return r.abort();
      if(u.pathname.startsWith('/api/'))return r.fulfill({json:{entries:[],records:[]}});const f=path.resolve(root,'.'+(u.pathname==='/'?'/index.html':decodeURIComponent(u.pathname)));
      return f.startsWith(root+path.sep)&&fs.existsSync(f)&&fs.statSync(f).isFile()?r.fulfill({path:f,contentType:mime[path.extname(f)]}):r.fulfill({status:404,body:''});});
    const p=await c.newPage(),errors=[];p.on('pageerror',e=>errors.push(e.message));p.setDefaultTimeout(9000);
    await p.goto('http://127.0.0.1/');await p.waitForFunction(()=>!!window.APP);
    const snap=async(name)=>{if(out)await p.screenshot({path:path.join(out,width+'-'+name+'.png'),animations:'disabled'});};
    await p.evaluate(async()=>{
      const mod=f=>import(performance.getEntriesByType('resource').find(e=>new URL(e.name).pathname.endsWith('/js/'+f+'.js')).name);
      window.qaModules=await Promise.all(['state','data/player-editions','dynasty','sim/season-goals'].map(mod));
      const [s,{ALL_PLAYERS}]=qaModules;localStorage.setItem('r2r.nick','手机验收');localStorage.setItem('r2r.onboarded','1');
      const r=s.newRun({seed:32});r.phase='draft';r.system='twin-towers';for(let n=0;n<5;n++){s.dealHand(r,ALL_PLAYERS);const cost=Math.min(...r.draft.hand.map(c=>c.price));if(!s.pickCard(r,ALL_PLAYERS,r.draft.hand.findIndex(c=>c.price===cost)).ok)throw Error('fixture pick');}
      s.dealHand(r,ALL_PLAYERS);s.saveState(r);APP.state=r;APP.go('draft');
    });
    const tap=l=>width<800?l.tap():l.click(),pick=p.locator('.pickbar .btn-primary');
    async function select(){const i=await p.evaluate(()=>APP.state.draft.hand.map(c=>c.price).indexOf(Math.min(...APP.state.draft.hand.map(c=>c.price))));await tap(p.locator('.hand [data-idx="'+i+'"]'));}
    await select();await tap(pick);await p.waitForFunction(()=>APP.state.draft.idx===6);await select();
    const S1=await p.evaluate(()=>{
      const n=[...document.querySelectorAll('#toastRoot .toast,.draft-feedback')].find(x=>/已签下/.test(x.textContent));
      if(!n)throw Error('签约反馈未显示');const a=n.getBoundingClientRect(),bar=document.querySelector('.pickbar');
      return {notice:n.textContent,top:a.top,bottom:a.bottom,buttons:[...bar.querySelectorAll('button')].filter(b=>b.getClientRects().length).map(b=>{const r=b.getBoundingClientRect();return {text:b.innerText,top:r.top,bottom:r.bottom,overlap:Math.round(Math.max(0,Math.min(a.bottom,r.bottom)-Math.max(a.top,r.top))),hit:b.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2))}})};
    });
    await snap('draft');assert(S1.buttons.length);if(!before)assert(S1.buttons.every(b=>!b.overlap&&b.hit&&b.top>=0&&b.bottom<=height+1),JSON.stringify(S1));
    await tap(pick);await p.waitForFunction(()=>APP.state.draft.idx===7);await select();await tap(pick);await p.locator('.reveal').waitFor();
    await p.evaluate(()=>{const [s,{ALL_BY_ID}]=qaModules,r=APP.state;const ids=['p134','p008-rookie','p080','p198-veteran','p025-rookie','p118','p100-lakers09','p130'];r.roster=ids.map((id,i)=>({...structuredClone(ALL_BY_ID[id]),price:[30.5,12,5,18,24,5.5,21,11][i],discount:i%2?8:-7,slotIndex:i}));r.lineup={starters:[],bench:[]};r.revealDone=false;s.saveState(r);APP.go('lineup');});
    await tap(p.getByRole('button',{name:'一键揭晓'}));await p.locator('.reveal').evaluate(async n=>{
      await document.fonts.ready; await Promise.allSettled([...n.querySelectorAll('.rc-face img')].map(i=>i.decode()));
      n.scrollTop=0; await Promise.allSettled(n.getAnimations().map(a=>a.finished));
    });
    const S2=await p.locator('.reveal-cards').evaluate(grid=>[...grid.children].map(n=>{const r=n.getBoundingClientRect(),name=n.querySelector(':scope>b'),nr=name.getBoundingClientRect(),m=n.querySelector('.rc-meta').getBoundingClientRect();
      return {name:name.textContent,height:r.height,top:r.top,priceY:m.top-r.top,nameClipped:name.scrollHeight>name.clientHeight+1||nr.bottom>m.top+.6,overflow:n.scrollWidth>n.clientWidth+1,edition:n.querySelector('.edition-tag')?.textContent};}));
    await snap('reveal');const spread=k=>Math.max(...S2.map(c=>c[k]))-Math.min(...S2.map(c=>c[k]));if(!before){assert(spread('height')<1.1&&spread('priceY')<1.1,JSON.stringify(S2));assert(S2.every(c=>!c.nameClipped&&!c.overflow));}assert(S2.some(c=>c.edition?.includes('推演')));
    await p.evaluate(()=>{const [s,{ALL_BY_ID},{initLeague},{selectGoal}]=qaModules,r=APP.state;
      const ids=['p008-rookie','p080-rookie','p099-heat13','p101','p025-rookie','p134','p118','p100-lakers09'];r.roster=ids.map((id,i)=>({...structuredClone(ALL_BY_ID[id]),price:11,slotIndex:i}));
      r.lineup={starters:ids.slice(0,5),bench:ids.slice(5)};r.phase='season';r.revealDone=true;initLeague(r);s.buildSchedule(r);selectGoal(r,'attack');s.saveState(r);APP.go('season');
    });
    await tap(p.getByRole('button',{name:'临场指挥'}));await p.waitForFunction(()=>window.__COURT__?.state?.lastFrame);
    // 等实际持球/出手标签进入画面，仅冻结转播画面取样；不改任何球员或球权字段。
    const tag=async()=>{const r=await p.waitForFunction(()=>{
      const n=[...document.querySelectorAll('#screen-game .cpx-tag')].find(n=>n.title.includes('里克·巴里')&&n.style.display!=='none'&&n.dataset.mode==='full');
      if(!n)return false;
      const v={num:n.querySelector('b').textContent,name:n.querySelector('.cpx-name').textContent,title:n.title,mode:n.dataset.mode};
      __COURT__.setPaused(true);return v;
    },null,{timeout:45000});return r.jsonValue();};
    const live=await tag();await snap('live');assert.equal(live.num,'24');if(before)assert.equal(live.name,'推演）');else assert.equal(live.name,'里克·巴里');
    await p.evaluate(()=>{APP.go('season');});await p.getByRole('button',{name:'快速模拟'}).click();await p.locator('.hl .cpx-tag').first().waitFor({state:'attached'});
    const rendered=await p.waitForFunction(()=>[...document.querySelectorAll('.hl .cpx-tag')].find(n=>n.title.includes('（')&&n.querySelector('.cpx-name').textContent&&n.style.display!=='none')?.outerHTML||false,{},{timeout:15000});
    const replay=await p.evaluate(html=>{const b=document.createElement('div');b.innerHTML=html;return {name:b.querySelector('.cpx-name').textContent,title:b.firstChild.title};},await rendered.jsonValue());
    if(!before){assert(!/[（()）]/.test(replay.name),JSON.stringify(replay));assert(replay.title.startsWith(replay.name.replace(/…$/,''))||replay.title.includes(replay.name.replace(/…$/,'')));}await snap('highlight');assert.deepEqual(errors,[]);
    return {width,height,S1,S2,S3:{live,replay}};
  }finally{await c.close();}
}
(async()=>{const b=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE||undefined,args:['--disable-dev-shm-usage']});try{for(const [w,h] of dims){const v=await run(b,w,h);console.log(JSON.stringify(v));if(out)fs.writeFileSync(path.join(out,w+'.json'),JSON.stringify(v,null,2));}}finally{await b.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
