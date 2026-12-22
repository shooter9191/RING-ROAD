// 完全离线。只操作内存“部署”和临时构建目录；不导入发布 CLI、访问网络或调用 Wrangler/GitHub。
import assert from 'node:assert/strict';import vm from 'node:vm';import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,rmSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';import {join,dirname} from 'node:path';
import {buildManifest,missingPaths,verifyTarget,gateRelease} from './release-gate.mjs';
const dir=mkdtempSync(join(tmpdir(),'ring-road-release-test-'));try{
 const put=(path,v)=>{mkdirSync(dirname(join(dir,path)),{recursive:true});writeFileSync(join(dir,path),v);};
 put('index.html','<html>ready</html>');put('js/main.js',"import('./lazy/懒 看.js')");put('css/style.css',"@import './mobile.css'");put('js/lazy/懒 看.js','export default 42');put('css/mobile.css','a{color:red}');put('assets/p.png',Buffer.from([1,0,12]));put('_headers','/assets/*\n  Cache-Control: public');
 for(let i=0;i<86;i++)put('js/change/'+i+'.js','export default '+i);
 const m=buildManifest(dir),previous=['old.js','css/old.css',...Object.keys(m.files)],deleted=missingPaths(m,previous);assert.deepEqual(deleted,['css/old.css','old.js']);assert.equal(Object.keys(m.files).length,92);assert.ok(m.config._headers&&!m.files._headers);
 const uploaded=Object.fromEntries(Object.keys(m.files).map(n=>[n,readFileSync(join(dir,n))]));
 const pre='https://preview.invalid',dep='https://pinned.invalid',prod='https://live.invalid',dprod='https://p-live.invalid';
 const receipt={tree:'tree',manifest:m.id,url:dep};
 const verifyOpts={attempts:1,workers:5,delay:async()=>{}};
 async function scenario({mode='both',bad=null,missing=false,noReceipt=false,mutate=false,staleDelete=false,uploadFails=false,controlChange=false}={}){
   const calls=[],rows=new Set();let state='原正式版本',err;
   try{await gateRelease({mode,revision:'candidate',tree:'tree',manifest:m,removed:deleted,receipt:noReceipt?null:receipt,previewAlias:pre,prodAlias:prod,
     deploy:async(branch,revision)=>{calls.push('deploy:'+branch);if(uploadFails&&branch==='preview')throw Error('preview did not upload');if(branch==='main')state=revision;return branch==='preview'?dep:dprod;},
     verify:async(base,man,removed)=>{calls.push('verify:'+base);await verifyTarget(base,man,removed,async(base,name)=>{
       rows.add(base+'/'+name);if(bad===name&&base===pre)return {status:missing?404:200,bytes:Buffer.from('old')};
       if(!uploaded[name]){if(staleDelete&&name==='old.js'&&base===dep)return {status:200,bytes:Buffer.from('run'),type:'text/javascript'};
         return name.endsWith('.css')?{status:404}:{status:200,type:'text/html; charset=UTF-8',bytes:uploaded['index.html']};}
       return {status:200,bytes:uploaded[name]};},verifyOpts);},
     assertUnchanged:()=>{if(mutate||controlChange)throw Error('preview/build changed');},rememberPreview:async r=>{calls.push('receipt');assert.deepEqual(r,receipt);},
     publish:async()=>{calls.push('github-main');return 'approved';}});}catch(e){err=e;}
   return {calls,rows,state,err};
 }
 const ok=await scenario();assert.ifError(ok.err);assert.equal(ok.state,'approved');assert.deepEqual(ok.calls,['deploy:preview','verify:'+dep,'verify:'+pre,'receipt','github-main','deploy:main','verify:'+dprod,'verify:'+prod]);assert.equal(ok.rows.size,(92+2)*4);
 for(const options of [{uploadFails:true},{bad:'js/change/85.js'},{bad:'js/lazy/懒 看.js',missing:true},{bad:'css/mobile.css'},{bad:'assets/p.png'},{staleDelete:true},{mutate:true},{mode:'production',noReceipt:true},{mode:'production',bad:'js/main.js'}]){
   const x=await scenario(options);assert.ok(x.err);assert.equal(x.calls.filter(y=>y==='deploy:main').length,0,JSON.stringify(options));assert.equal(x.calls.filter(y=>y==='github-main').length,0);assert.equal(x.state,'原正式版本');}
 const preview=await scenario({mode:'preview'});assert.ifError(preview.err);assert.ok(!preview.calls.includes('github-main')&&!preview.calls.includes('deploy:main'));
 const prodOnly=await scenario({mode:'production'});assert.ifError(prodOnly.err);assert.ok(!prodOnly.calls.includes('deploy:preview'));assert.ok(prodOnly.calls.indexOf('verify:'+pre)<prodOnly.calls.indexOf('deploy:main'));
 put('_headers','updated');assert.notEqual(buildManifest(dir).id,m.id,'控制文件也绑定同一构建');
 const cli=readFileSync(new URL('./release.mjs',import.meta.url),'utf8');assert.ok(cli.includes('await gateRelease({')&&!cli.includes("deployBranch('main'"),'发布CLI不得绕过门禁直接上传正式分支');
 // 同步的 GitHub tree 分支只更新基线：用真实 CLI 函数 + 纯内存状态，不回写旧的预览凭证。
 const from=cli.indexOf('async function publishIfNeeded('),to=cli.indexOf('function findWrangler',from);
 const persisted={verifiedPreview:receipt},past={verifiedPreview:{tree:'old'}};
 await vm.runInNewContext(cli.slice(from,to)+";publishIfNeeded({local:{tree:'tree',version:'1'},remote:{tree:'tree',sha:'head'},state:past})",{past,saveState:v=>Object.assign(persisted,v)});
 assert.equal(persisted.verifiedPreview,receipt);
 console.log('✓ 发布假部署：92个完整运行文件(含86个变更样本)+2删除；4入口376个路径；预览上传失败、错/漏JS/CSS/图像、残留删除项、构建变化、单发正式无凭据各分支生产调用=0、GitHub main调用=0。');
}finally{rmSync(dir,{recursive:true,force:true});}
