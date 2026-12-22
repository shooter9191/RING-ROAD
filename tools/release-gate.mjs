// 只从刚构建的 dist 制作完整清单；不从可能已被 sync/publish 更新的 Git 树推断当次文件集。
import { statSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const controls=new Set(['_headers','_redirects','_routes.json']);
export const runtimePath=p=>typeof p==='string'&&!p.split('/').some(x=>!x||x==='.'||x==='..')&&!p.includes('\\')&&!controls.has(p);
export function buildManifest(dir) {
  const files=Object.create(null),config=Object.create(null);
  function walk(prefix){for(const e of readdirSync(join(dir,prefix),{withFileTypes:true}).sort((a,b)=>a.name<b.name?-1:1)){
    const rel=prefix+e.name;
    if(e.isDirectory()){walk(rel+'/');continue;}
    if(!e.isFile()||!statSync(join(dir,rel)).isFile())throw Error('构建目录含不支持的条目：'+rel);
    (controls.has(rel)?config:files)[rel]=digest(readFileSync(join(dir,rel)));
  }}
  walk('');if(!files['index.html'])throw Error('构建目录没有 index.html，不可发布。');
  return {files,config,id:digest(JSON.stringify([files,config]))};
}
export function missingPaths(manifest,previous=[]){return [...new Set(previous)].filter(p=>runtimePath(p)&&!Object.hasOwn(manifest.files,p)).sort();}
export async function verifyTarget(base,manifest,removed,read,{attempts=10,delay=ms=>new Promise(r=>setTimeout(r,ms)),workers=6}={}) {
  const rows=[...Object.entries(manifest.files),...removed.map(p=>[p,null])];
  const failures=[];let cursor=0;
  await Promise.all(Array.from({length:Math.min(Math.max(1,workers),rows.length)},async()=>{
    for(;;){const i=cursor++;if(i>=rows.length)return;const [name,expected]=rows[i];let reason='';
      for(let t=0;t<attempts;t++){try{
        const {status,bytes,type=''}=await read(base,name);
        if(expected===null){
          if(status===404||status===410||status===200&&/^text\/html\b/i.test(type)&&digest(bytes)===manifest.files['index.html']){reason='';break;}
          reason='仍可访问或未能确认已移除（HTTP '+status+'）';
        }else if(status!==200){reason='HTTP '+status;}
        else if(digest(bytes)===expected){reason='';break;}else reason='内容 SHA-256 不符';
      }catch(e){reason=e?.message||String(e);}
      if(t+1<attempts)await delay(Math.min(4000,800+t*500));}
      if(reason)failures.push(name+'：'+reason);
    }
  }));
  if(failures.length)throw Error('校验失败：'+base+'（'+failures.join('；')+'）');
  return rows.length;
}
// 全部外部操作由调用方注入，可在没有网络、GitHub 凭据和 Wrangler 的情况下审计顺序。
export async function gateRelease({mode,revision,tree,manifest,removed,receipt,previewAlias,prodAlias,deploy,verify,publish,assertUnchanged,rememberPreview}) {
  if(!['both','preview','production'].includes(mode))throw Error('无效的发布模式');
  let preview;
  if(mode==='production'){
    if(!receipt||receipt.tree!==tree||receipt.manifest!==manifest.id||!receipt.url)throw Error('请先为当前构建运行 deploy:preview 并验证；不能跳过预览。');
    preview=receipt.url;
  }else preview=await deploy('preview',revision);
  await verify(preview,manifest,removed);await verify(previewAlias,manifest,removed);
  await assertUnchanged();
  await rememberPreview({url:preview,tree,manifest:manifest.id});
  if(mode==='preview')return {sha:revision,preview,production:null};
  // 两个预览入口的全部文件与删除项验证完毕，才能更新 GitHub main 或上传生产。
  const sha=await publish();await assertUnchanged();
  const production=await deploy('main',sha);
  await verify(production,manifest,removed);await verify(prodAlias,manifest,removed);
  return {sha,preview,production};
}
