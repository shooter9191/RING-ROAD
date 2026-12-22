import fs from 'node:fs';import http from 'node:http';import path from 'node:path';import assert from 'node:assert/strict';import{createRequire}from'node:module';
const {chromium}=createRequire(import.meta.url)('playwright'),[oldroot,newroot]=process.argv.slice(2);if(!oldroot||!newroot)throw Error('Usage: node tools/save-mixed-browser-check.mjs OLD_TREE NEW_TREE');let seen,release;
let entered;function reset(){entered=new Promise(r=>seen=r);release=null;}reset();const server=http.createServer((req,res)=>{const u=new URL(req.url,'http://local');
 if(u.pathname==='/gate'){seen();release=()=>res.writeHead(200).end('ok');return;}
 if(u.pathname.endsWith('/test')){res.writeHead(200,{'content-type':'text/html'}).end('<title>存档交错验收</title><div id="modalRoot"></div><div id="toastRoot"></div>');return;}
 const [,,...rest]=u.pathname.split('/'),root=path.resolve(u.pathname.startsWith('/old/')?oldroot:newroot),file=path.resolve(root,...rest);
 if(!file.startsWith(root+path.sep)||!fs.existsSync(file)){res.writeHead(404).end();return;}res.writeHead(200,{'content-type':'application/javascript'}).end(fs.readFileSync(file));
});await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port;
const b=await chromium.launch({executablePath:process.env.CHROMIUM||undefined});try{
 for(const direction of ['old-last','new-last']){reset();
 const ctx=await b.newContext();const old=await ctx.newPage(),fresh=await ctx.newPage();
 async function boot(p,dir){await p.goto(base+'/'+dir+'/test');await p.evaluate(async(dir)=>window.S=await import('/'+dir+'/js/state.js'),dir);}
 for(const [p,dir] of [[old,'old'],[fresh,'new']])await boot(p,dir);
 await old.evaluate(()=>{const r=S.newRun({seed:7411});r.team.name='老球队';r.pad='z'.repeat(220000);if(!S.reserveSaveSlot(r)||!S.saveState(r))throw Error('setup');window.run=S.loadState();});
 await fresh.evaluate(()=>{const r=S.newRun({seed:7422});r.team.name='新球队';r.marker='必须保留';if(S.reserveSaveSlot(r)!=='s2')throw Error('expected s2');window.run=r;});
 const late=direction==='old-last'?old:fresh,other=late===old?fresh:old;
 const save=p=>p.evaluate(()=>{if(run.seed===7411)run.team.name='老标签的新进度';return S.saveState(run);});
 // Only widen the real browser's last storage-write window; game modules are served untouched.
 await late.evaluate(()=>{const orig=Storage.prototype.setItem;let gated=false;Storage.prototype.setItem=function(k,v){if(!gated&&k===S.SAVE_KEY){gated=true;const x=new XMLHttpRequest();x.open('GET','/gate',false);x.send();}return orig.call(this,k,v);};});
 const w=save(late);await Promise.race([entered,new Promise((_,j)=>setTimeout(()=>j(Error('barrier timeout')),12000).unref())]);
 let otherResult;try{otherResult=await save(other);}finally{release();}assert.ok(otherResult&&await w);
 await boot(fresh,'new');await fresh.evaluate(async()=>(await import('/new/js/ui/save-slots.js')).openSaveSlots());
 assert.deepEqual(await fresh.locator('.save-slot.is-occupied').evaluateAll(ns=>ns.map(n=>n.dataset.slotId)),['s1','s2']);
 const rows=await fresh.evaluate(()=>S.exportSaveData().slots.filter(e=>e.run).map(e=>[e.id,e.run.seed,e.run.team.name,e.run.marker||null,e.run.pad?.length||0]));
 assert.deepEqual(rows,[['s1',7411,'老标签的新进度',null,220000],['s2',7422,'新球队','必须保留',0]]);
 // An old binary cannot show a new slot. It still owns its original, readable progress.
 assert.deepEqual(await old.evaluate(()=>S.listSaveSlots().map(e=>e.id)),['s1']);
 await fresh.evaluate(()=>{window.current=S.activateSaveSlot('s1');current.team.name='新版同槽进度';if(!S.saveState(current))throw Error('new fork setup');});
 await old.evaluate(()=>{const run=S.loadState();run.team.name='旧版同槽分支';if(!S.saveState(run))throw Error('old fork setup');});
 const oldBytes=await old.evaluate(()=>localStorage.getItem(S.SAVE_KEY));
 const blocked=await fresh.evaluate(()=>[S.saveState(current),S.pendingSaveFailure(current)?.reason]);assert.deepEqual(blocked,[false,'conflict']);
 await fresh.evaluate(async()=>(await import('/new/js/ui/save-slots.js')).openSaveSlots());await fresh.getByRole('button',{name:'另存旧进度到空槽'}).click();
 await boot(fresh,'new');assert.deepEqual(await fresh.evaluate(()=>S.listSaveSlots().map(e=>[e.id,e.run.team.name])),[['s1','新版同槽进度'],['s2','新球队'],['s3','旧版同槽分支']]);
 assert.equal(await old.evaluate(()=>localStorage.getItem(S.SAVE_KEY)),oldBytes);
 assert.ok(await fresh.evaluate(()=>{const e=S.listSaveSlots().find(e=>e.id==='s1');return S.deleteSaveSlot(e.id,e.run.saveRevision);}));
 await boot(fresh,'new');assert.deepEqual(await fresh.evaluate(()=>S.listSaveSlots().map(e=>e.id)),['s2','s3']);
 assert.equal(await old.evaluate(()=>localStorage.getItem(S.SAVE_KEY)),oldBytes);
 console.log('✓ 真双标签 '+direction+'，重开新版菜单/完整导出两槽，旧版原件、同槽冲突另存、单槽删除都保留另槽');await ctx.close();
 }
}finally{await b.close();server.close();}
