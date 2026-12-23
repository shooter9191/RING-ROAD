// 仅供维护者显式生成未来出厂残局。正常用户开局只读取冻结档，绝不现场挑种子、改战绩或写线上。
// node tools/generate-rescue-opening.mjs [起始种子] [最多尝试] [--write]
// node tools/rescue-scenario-check.mjs --verify-origin   从同代码基线核对完整账本
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {writeFileSync} from 'node:fs';
import {sourceOpening,stripInstance,possibleRoutes,frozenModule} from './rescue-opening-source.mjs';
import {rescueBrief} from '../js/sim/rescue-scenario.js';
import {APP_VERSION} from '../js/data/version.js';
const first=Number(process.argv[2]||1),count=Number(process.argv[3]||1);
assert(Number.isSafeInteger(first)&&first>0&&Number.isSafeInteger(count)&&count>0&&count<=10000);
globalThis.document={querySelector:()=>null};globalThis.location=new URL('http://localhost/?experiment=15');
let found=false;
for(let seed=first;seed<first+count;seed++){
 const raw=sourceOpening(seed);if(!raw)continue;
 const facts=rescueBrief(raw);if(!facts||raw.lineup.starters[0]!==facts.guard.id||facts.expiring.length<1)continue;
 const routes=possibleRoutes(raw);if(!routes.made||!routes.missed)continue;
 const open=stripInstance(raw),rev='v'+APP_VERSION+'，核心引擎 blob '+execFileSync('git',['rev-parse','HEAD:js/sim/engine.js'],{encoding:'utf8'}).trim();
 console.log({seed,rev,record:raw.season.record,injured:facts.guard.cn,contracts:facts.expiring.length,routes});
 if(process.argv.includes('--write')){
  execFileSync('git',['diff','--quiet','HEAD','--','js',':(exclude)js/data/rescue-opening.js']);
  writeFileSync(new URL('../js/data/rescue-opening.js',import.meta.url),frozenModule(open,rev));
 }
 found=true;break;
}
if(!found){console.error('这些种子没有满足条件的真实开局。');process.exitCode=1;}
