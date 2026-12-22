// 真点建队、选体系、八轮盲选、赛季目标、比赛、G7交易和G15收官。仅服务本机静态副本。
const {chromium}=require('playwright'), fs=require('node:fs'),http=require('node:http'),path=require('node:path'),assert=require('node:assert/strict');
const base=path.resolve(process.argv[2]||'dist'), widths=(process.env.WIDTHS||'390,1440').split(',').map(Number);
const mime={'.js':'application/javascript','.html':'text/html','.css':'text/css','.woff2':'font/woff2','.mp3':'audio/mpeg','.wav':'audio/wav','.jpg':'image/jpeg','.webp':'image/webp','.png':'image/png'};
async function main(){
 const srv=http.createServer((req,res)=>{const url=new URL(req.url,'http://localhost'),f=path.resolve(base,'.'+(url.pathname==='/'?'/index.html':decodeURIComponent(url.pathname)));
   if(!['GET','HEAD'].includes(req.method)||!f.startsWith(base+path.sep)||!fs.statSync(f,{throwIfNoEntry:false})?.isFile())return res.writeHead(404).end();
   res.writeHead(200,{'Content-Type':mime[path.extname(f)]||'application/octet-stream'});fs.createReadStream(f).pipe(res);
 });await new Promise(r=>srv.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+srv.address().port;
 try{for(const w of widths){const h=w<600?844:1000;const args=['--disable-background-networking','--disable-dev-shm-usage'];
   if(process.env.RR_SERVERLESS_CHROMIUM==='1')args.push('--single-process','--no-zygote','--font-render-hinting=none','--in-process-gpu','--use-gl=angle','--use-angle=swiftshader');
   const b=await chromium.launch({executablePath:process.env.CHROMIUM||undefined,headless:true,args});
   try{const ctx=await b.newContext({viewport:{width:w,height:h},deviceScaleFactor:w<600?2:1,isMobile:w<600,hasTouch:w<600,locale:'zh-CN',timezoneId:'Asia/Shanghai',reducedMotion:'reduce'}),external=[],api=[],errors=[];
     await ctx.route('**/*',rk=>{const q=rk.request(),u=new URL(q.url());if(u.origin!==origin){external.push([q.method(),u.origin]);return rk.abort();}
       if(u.pathname.startsWith('/api/')){api.push([q.method(),u.pathname]);return rk.fulfill({status:403,json:{ok:false,error:'local-only'}});}return rk.continue();});
     // 将本地项目的正常 API 基址固定在模拟来源。仍显式记录一切请求；不会访问正式榜单。
     await ctx.addInitScript(()=>{localStorage.setItem('r2r.api',location.origin);});
     const p=await ctx.newPage();p.setDefaultTimeout(40000);p.on('pageerror',err=>errors.push(err.message));

     const btn=(t,scope=p)=>scope.getByRole('button',{name:t,exact:typeof t==='string'});
     const screen=async s=>{await p.waitForFunction(k=>window.APP?.screen===k,s);console.log(w+' '+s);};
     const snap=()=>p.evaluate(()=>({screen:APP.screen,phase:APP.state?.phase,idx:APP.state?.season?.idx,goal:APP.state?.season?.goal?.id,
       roster:APP.state?.roster.length,games:APP.state?.season?.games?.length,seed:APP.state?.seed,mark:APP.state?.seasonFormat,
       hp:APP.state?.season?.midseasonReport??APP.state?.season?.halfReport,record:APP.state?.season?.record}));
     const fit=async label=>{const dims=await p.evaluate(()=>[document.documentElement.scrollWidth,document.documentElement.clientWidth,window.innerWidth]);assert.ok(dims[0]<=dims[1]+1,label+'横溢:'+dims);};
     const dismiss=async()=>{const q=p.locator('#modalRoot.is-open').getByRole('button',{name:/^知道了$|^收下$|^明白了$|^先不发了$/});if(await q.count())await q.first().click();};
     await p.goto(origin,{waitUntil:'domcontentloaded'});await screen('title');await fit('首页');
     await p.locator('[data-act=mode-expanded15]').click();await p.waitForURL(u=>u.searchParams.get('experiment')==='15');await screen('title');
     assert.ok(await p.locator('[data-act=return-standard]').isVisible(),'实验空间须能返回十场正式首页');
     await p.evaluate(()=>{window.auditRealNow=Date.now;Date.now=()=>419*4294967296+8191;});await p.locator('[data-act=mode-expanded15]').click();
     const nick=p.locator('#modalRoot input');await nick.fill('试玩教练');await nick.press('Enter');await screen('team');await p.evaluate(()=>{Date.now=window.auditRealNow;});await btn('定下队名').click();
     await screen('system');await p.locator('#screen-system .sp-card').first().click();await btn('进入选秀').click();await screen('draft');
     for(let k=0;k<8;k++){const id=await p.evaluate(()=>{const r=APP.state;return r.draft.hand.map((c,i)=>({i,price:c.price})).filter(c=>r.cap-c.price>=(7-r.roster.length)*4).sort((a,b)=>b.price-a.price)[0]?.i;});
       assert.ok(Number.isInteger(id));await p.locator('#screen-draft .hand [data-idx="'+id+'"]').click();await p.locator('#screen-draft .pickbar').getByRole('button',{name:/签下/}).click();
       await p.waitForFunction(want=>APP.state.roster.length===want,k+1);
     }
     await screen('lineup');await btn('一键揭晓').click();await btn('看看这支队').click();await btn('出征常规赛').click();
     if(await btn('就这样开始').count())await btn('就这样开始').click();await screen('season');await dismiss();
     await p.locator('#screen-season .sg-pick').first().click();const first=await snap();assert.equal(first.mark,'expanded15');assert.equal(first.games,15);assert.equal(first.roster,8);await fit('15场赛季');
     const scores=[],stops=[];let mid,display;
     const settleStory=async()=>{const opts=p.locator('#screen-season .story-opt');if(await opts.count()){const logged=(await p.evaluate(()=>APP.state.storyLog?.length||0));await opts.first().click();await p.waitForFunction(n=>(APP.state.storyLog?.length||0)>n,logged);}};
     let frames=0;
     while((await snap()).idx<15 && frames++<20){
       await dismiss();await settleStory();const before=(await snap()).idx;
       if(before<7)assert.equal(await btn('发起交易',p.locator('#screen-season')).count(),0,'不应早开交易');
       if(before===0){
         await btn('快速模拟',p.locator('#screen-season')).click();
         await p.waitForFunction(()=>APP.state.season.idx===1);
         const close=btn('直接结算');
         if(await close.count()){
           const pt=await close.evaluate(n=>{n.scrollIntoView({block:'center',inline:'center',behavior:'instant'});const a=n.getBoundingClientRect(),x=a.left+a.width/2,y=a.top+a.height/2;return {x,y,hit:n.contains(document.elementFromPoint(x,y))};});
           assert.ok(pt.hit,'集锦结算按钮必须能被点到');console.log(w+' G1 touch target',pt);
           if(w<600)await p.touchscreen.tap(pt.x,pt.y);else await p.mouse.click(pt.x,pt.y);
           await close.waitFor({state:'detached'});
         }
       }else{
         const ff=p.locator('#screen-season [data-fast-forward]');await ff.click();
         await p.waitForFunction(k=>APP.state.season.idx>k,before);
         await p.waitForFunction(()=>!document.querySelector('#screen-season').inert && !document.querySelector('[aria-label="逐场模拟"]'));
       }
       await dismiss();const now=await snap(),g=now.idx;assert.ok(g>before && g<=15);stops.push(g);console.log(w+'已打',before,'→',g);
       if(before<7)assert.ok(g<=7,'快进不能越过G7');
       if(g===7){await screen('season');assert.ok(now.hp,'G7回执');mid=JSON.stringify(now.hp);
         const trade=btn('发起交易',p.locator('#screen-season'));await trade.first().click();await screen('trade');
         const back=p.locator('#screen-trade .appbar').getByRole('button',{name:/^返回|^退出|回赛季/}).first();if(await back.count())await back.click();else await p.locator('#screen-trade').getByRole('button',{name:/返回赛季|回常规赛|回到赛季/}).first().click();
         const modalBack=p.locator('#modalRoot.is-open').getByRole('button',{name:/回赛季|回到赛季|退出|返回常规赛|返回赛季|确认/}).last();if(await modalBack.count())await modalBack.click();await screen('season');
         await p.reload({waitUntil:'domcontentloaded'});await screen('title');await p.locator('[data-act=resume]').click();await screen('season');assert.equal(JSON.stringify((await snap()).hp),mid);await fit('G7重载');
       }
       if(g>7)assert.equal(JSON.stringify(now.hp),mid,'不改写第7场快照');
     }
     scores.push(...await p.evaluate(()=>APP.state.season.games.filter(f=>f.result).map(f=>[f.result.us,f.result.them])));assert.equal(scores.length,15);
     await p.waitForFunction(()=>['bracket','result'].includes(APP.screen));display=await snap();assert.equal(display.idx,15);assert.equal(display.record.w+display.record.l,15);await fit('收官');assert.deepEqual(errors,[]);assert.deepEqual(external,[]);assert.deepEqual(api,[]);
     console.log(JSON.stringify({width:w,height:h,seed:first.seed,roster:first.roster,results:scores,stops,screen:display.screen,record:display.record,pageerrors:errors.length,api:api.length,external:external.length}));
   }finally{await b.close();}
 }}finally{await new Promise(r=>srv.close(r));}
}main().catch(e=>{console.error(e);process.exitCode=1;});
