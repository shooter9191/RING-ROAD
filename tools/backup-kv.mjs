// 备份线上 KV 里的三张榜（scores / teams / pvp），存到 docs/kv-backup-YYYYMMDD-HHmm.json
// 部署/清榜之前先跑一次，出问题能还原。
// 用法：
//   npm run backup:kv
//   WRANGLER=<wrangler.js 路径> node tools/backup-kv.mjs   （用本地已有的 wrangler，不联网下载）
import { execFileSync } from 'node:child_process';
import { writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const NS = process.env.KV_NAMESPACE_ID || 'cd808baf249849ed809c7c946e69ae49';
const KEYS = ['scores', 'teams', 'pvp'];
const WRANGLER = process.env.WRANGLER; // 显式指定 wrangler.js 时用本地文件，否则走 npx

function run(args) {
  if (WRANGLER) {
    return execFileSync(process.execPath, [WRANGLER, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  }
  return execFileSync('npx', ['wrangler', ...args], {
    encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], shell: process.platform === 'win32',
  });
}

const out = { at: new Date().toISOString(), namespace: NS, data: {} };
for (const key of KEYS) {
  try {
    const raw = run(['kv', 'key', 'get', key, '--namespace-id', NS, '--remote']).replace(/^\uFEFF/, '');
    out.data[key] = JSON.parse(raw || 'null');
    const n = Array.isArray(out.data[key]) ? out.data[key].length : 0;
    console.log(`✓ ${key}: ${n} 条`);
  } catch (e) {
    out.data[key] = null;
    console.log(`✗ ${key}: 读取失败（${String(e.message || e).slice(0, 100)}）`);
  }
}
const stamp = out.at.replace(/[:T]/g, '-').slice(0, 16);
const file = join(ROOT, 'docs', `kv-backup-${stamp}.json`);
mkdirSync(join(ROOT, 'docs'), { recursive: true });
writeFileSync(file, JSON.stringify(out, null, 2));
console.log(`已保存：${file}`);
