// 发布闭环：先核对 GitHub main，再测试、构建、发布、核对线上。
// 用法：npm run release:sync | npm run check:release | npm run release
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync,
} from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
process.chdir(ROOT);

const mode = process.argv[2] || 'release';
const flags = new Set(process.argv.slice(3));
const STATE_FILE = join(ROOT, '.git', 'ring-road-release.json');
const PROJECT = 'ring-road';
const PROD_ALIAS = 'https://ring-road-13k.pages.dev';
const PREVIEW_ALIAS = 'https://preview.ring-road-13k.pages.dev';
const KEEP_ASSETS = ['index.html', 'js/data/version.js', 'css/style.css', 'js/main.js'];
const started = Date.now();

const log = (...args) => console.log(...args);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const die = message => { throw new Error(message); };
const elapsed = () => ((Date.now() - started) / 1000).toFixed(1);
const short = sha => String(sha || '').slice(0, 7);
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const gitBlobSha = bytes => createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex');

function git(args, { binary = false } = {}) {
  return execFileSync('git', args, {
    cwd: ROOT, encoding: binary ? undefined : 'utf8', maxBuffer: 256 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}
const gitText = args => git(args).trim();

function run(command, args) {
  const opts = {
    cwd: ROOT, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024,
    env: { ...process.env, FORCE_COLOR: '0', NO_COLOR: '1' },
  };
  return process.platform === 'win32' && /^(npm|npx)$/.test(command)
    ? spawnSync(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', `${command} ${args.join(' ')}`], opts)
    : spawnSync(command, args, opts);
}

function localInfo() {
  return {
    head: gitText(['rev-parse', 'HEAD']),
    tree: gitText(['rev-parse', 'HEAD^{tree}']),
    dirty: gitText(['status', '--porcelain']),
    version: readFileSync(join(ROOT, 'js', 'data', 'version.js'), 'utf8').match(/APP_VERSION\s*=\s*['"]([^'"]+)/)?.[1] || '',
  };
}

function loadState() {
  try { return JSON.parse(readFileSync(STATE_FILE, 'utf8')); } catch { return null; }
}

function saveState(state) {
  writeFileSync(STATE_FILE, JSON.stringify({ ...state, updatedAt: new Date().toISOString() }, null, 2) + '\n');
}

let githubToken;
function token() {
  if (githubToken) return githubToken;
  if (process.env.GITHUB_TOKEN) return (githubToken = process.env.GITHUB_TOKEN);
  try {
    const raw = execFileSync('git', ['credential', 'fill'], {
      cwd: ROOT, encoding: 'utf8', input: 'protocol=https\nhost=github.com\n\n',
      stdio: ['pipe', 'pipe', 'ignore'],
    });
    githubToken = raw.split(/\r?\n/).find(line => line.startsWith('password='))?.slice('password='.length);
  } catch {}
  if (!githubToken) die('没有 GitHub 凭据。先在远端 git push 一次，或设置 GITHUB_TOKEN。');
  return githubToken;
}

function repoSlug() {
  const url = gitText(['remote', 'get-url', 'origin']);
  const m = url.match(/github\.com[/:]([^/]+)\/([^/]+?)(?:\.git)?$/i);
  if (!m) die('无法从 origin 识别 GitHub 仓库：' + url);
  return `${m[1]}/${m[2]}`;
}

async function api(pathname, { method = 'GET', body } = {}) {
  for (let attempt = 0; attempt < 3; attempt++) {
    let response;
    try {
      response = await fetch(`https://api.github.com/repos/${repoSlug()}${pathname}`, {
        method,
        headers: {
          Authorization: `Bearer ${token()}`, Accept: 'application/vnd.github+json',
          'Content-Type': 'application/json', 'User-Agent': 'ring-road-release', 'X-GitHub-Api-Version': '2022-11-28',
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(45000),
      });
    } catch (error) {
      if (method === 'GET' && attempt < 2) { await sleep(1000 * (attempt + 1)); continue; }
      die(`GitHub API ${method} ${pathname} 网络失败：${error.message}`);
    }
    const text = await response.text();
    let data = null; try { data = JSON.parse(text); } catch {}
    if (!response.ok) {
      if (method === 'GET' && response.status >= 500 && attempt < 2) { await sleep(1000 * (attempt + 1)); continue; }
      die(`GitHub API ${method} ${pathname} -> ${response.status} ${data?.message || text.slice(0, 200)}`);
    }
    return data === null ? text : data;
  }
}

async function remoteInfo() {
  const commit = await api('/commits/main');
  return { sha: commit.sha, tree: commit.commit.tree.sha, message: commit.commit.message.split('\n')[0] };
}

function changedFiles(baseTree, targetTree) {
  const raw = git(['diff', '--name-status', '--no-renames', '-z', baseTree, targetTree], { binary: true }).toString('utf8');
  const parts = raw.split('\0').filter(Boolean);
  const out = [];
  for (let i = 0; i + 1 < parts.length; i += 2) out.push({ status: parts[i][0], path: parts[i + 1] });
  return out;
}

async function inspect() {
  const remote = await remoteInfo();
  const local = localInfo();
  const state = loadState();
  let kind;
  if (local.tree === remote.tree) kind = 'synced';
  else if (state && remote.sha === state.remoteSha) kind = 'local-ahead';
  else if (state && remote.sha !== state.remoteSha && local.tree === state.localTree) kind = 'remote-ahead';
  else if (state) kind = 'diverged';
  else kind = 'unbased';
  return { remote, local, state, kind };
}

async function showStatus(info = null) {
  info ||= await inspect();
  const { remote, local, kind, state } = info;
  const labels = {
    synced: '内容与 GitHub main 一致',
    'local-ahead': '本地有待发布改动（远端自上次同步后未变）',
    'remote-ahead': '远端有 ZYX/他人的新提交，本地需先同步',
    diverged: '本地和远端都有新改动，需要人工合并',
    unbased: '本地没有同步基线，无法判断是否夹带旧版',
  };
  log(`GitHub main  ${remote.sha}  ${remote.message}`);
  log(`本地 HEAD    ${local.head}  v${local.version}`);
  log(`状态         ${labels[kind]}`);
  if (local.dirty) log('工作区       有未提交改动');
  if (state) log(`上次基线     ${short(state.remoteSha)} · tree ${short(state.localTree)}`);
  if (kind === 'local-ahead') log(`待发布文件   ${changedFiles(state.localTree, local.tree).length} 个`);
  if (kind === 'remote-ahead') {
    const cmp = await api(`/compare/${state.remoteSha}...${remote.sha}`);
    log(`远端新提交   ${(cmp.commits || []).map(c => c.commit.message.split('\n')[0]).join(' / ') || cmp.total_commits + ' 条'}`);
    for (const f of cmp.files || []) log(`  ${f.status.padEnd(8)} ${f.filename}`);
  }
  return info;
}

function removeFile(rel) {
  const abs = resolve(ROOT, rel);
  if (!abs.startsWith(ROOT + sep)) die('拒绝操作仓库外路径：' + rel);
  if (existsSync(abs)) rmSync(abs, { force: true });
}

async function syncRemote() {
  const info = await inspect();
  let { remote, local, state, kind } = info;
  if (kind === 'synced') {
    saveState({ remoteSha: remote.sha, remoteTree: remote.tree, localTree: local.tree, version: local.version });
    log(`已同步：本地内容已等于 GitHub main ${short(remote.sha)}（v${local.version}）。`);
    return;
  }
  if (kind === 'local-ahead') { log('远端未前进；本地改动留着，发布时由 release 推送。'); return; }
  if (kind === 'diverged') die('本地和远端都有新改动，不能自动覆盖。请按 GitHub 差异人工合并后再发布。');
  if (kind === 'unbased') die('没有 .git/ring-road-release.json 基线。先确认本地包含远端内容，再手动建立基线。');
  if (local.dirty) die('工作区有未提交改动，先提交或暂存，再拉远端更新。');
  const cmp = await api(`/compare/${state.remoteSha}...${remote.sha}`);
  if (cmp.status !== 'ahead') die(`远端不是基于上次基线的快进更新（${cmp.status}），停止自动同步。`);
  if ((cmp.files || []).length >= 300) die('一次改动达到 GitHub compare 的 300 文件上限，请改用完整 git 合并。');
  for (const file of cmp.files || []) {
    if (file.previous_filename) removeFile(file.previous_filename);
    if (file.status === 'removed') { removeFile(file.filename); continue; }
    const blob = await api(`/git/blobs/${file.sha}`);
    const bytes = Buffer.from(blob.content.replace(/\s/g, ''), 'base64');
    if (gitBlobSha(bytes) !== file.sha) die('远端文件校验失败：' + file.filename);
    const abs = resolve(ROOT, file.filename);
    if (!abs.startsWith(ROOT + sep)) die('拒绝操作仓库外路径：' + file.filename);
    mkdirSync(dirname(abs), { recursive: true });
    writeFileSync(abs, bytes);
  }
  git(['add', '-A']);
  if (gitText(['status', '--porcelain'])) {
    git(['commit', '-m', `同步 GitHub main ${short(remote.sha)}（release sync）`]);
  }
  local = localInfo();
  if (local.tree !== remote.tree) die('同步后本地文件树仍与远端不一致，停止。');
  saveState({ remoteSha: remote.sha, remoteTree: remote.tree, localTree: local.tree, version: local.version });
  log(`已从 GitHub main ${short(state.remoteSha)} → ${short(remote.sha)} 同步 ${cmp.files?.length || 0} 个文件，v${local.version}。`);
}

function runChecked(title, command, args, { keep = 4 } = {}) {
  log(`▶ ${title}`);
  const result = run(command, args);
  if (result.error) die(`${title} 无法启动：${result.error.message}`);
  if (result.status !== 0) {
    const output = `${result.stdout || ''}\n${result.stderr || ''}`.trim().split(/\r?\n/);
    console.error(output.slice(-100).join('\n'));
    die(`${title} 失败（退出码 ${result.status}）`);
  }
  for (const line of (result.stdout || '').trim().split(/\r?\n/).filter(Boolean).slice(-keep)) log('  ' + line);
}

async function publishIfNeeded(info) {
  let { remote, local, state } = info;
  if (local.tree === remote.tree) {
    saveState({ ...(state || {}), remoteSha: remote.sha, remoteTree: remote.tree, localTree: local.tree, version: local.version });
    return remote.sha;
  }
  if (!state || remote.sha !== state.remoteSha || remote.tree !== state.localTree) {
    die('基线不一致：先运行 npm run release:sync 看远端新提交，不能拿旧版本覆盖。');
  }
  const changes = changedFiles(state.localTree, local.tree);
  if (!changes.length) die('文件树不同但找不到差异，停止发布。');
  const entries = [];
  for (const change of changes) {
    if (change.status === 'D') {
      entries.push({ path: change.path, mode: '100644', type: 'blob', sha: null });
      continue;
    }
    const line = gitText(['ls-tree', local.tree, '--', change.path]);
    const m = line.match(/^(\d+) (\w+) ([0-9a-f]{40})\t/);
    if (!m || m[2] !== 'blob') die('不支持的 Git 对象：' + change.path);
    const bytes = git(['cat-file', 'blob', m[3]], { binary: true });
    const blob = await api('/git/blobs', { method: 'POST', body: { content: bytes.toString('base64'), encoding: 'base64' } });
    if (blob.sha !== m[3]) die('上传后的 blob 校验失败：' + change.path);
    entries.push({ path: change.path, mode: m[1], type: 'blob', sha: blob.sha });
  }
  const tree = await api('/git/trees', { method: 'POST', body: { base_tree: remote.tree, tree: entries } });
  if (tree.sha !== local.tree) die(`GitHub 新 tree ${short(tree.sha)} 与本地已测 tree ${short(local.tree)} 不一致，拒绝发布。`);
  const again = await remoteInfo();
  if (again.sha !== remote.sha) die(`发布期间远端变了：${short(remote.sha)} → ${short(again.sha)}，请先同步再发布。`);
  const fmt = '%an%x00%ae%x00%aI%x00%cn%x00%ce%x00%cI';
  const [an, ae, ad, cn, ce, cd] = gitText(['show', '-s', `--format=${fmt}`, 'HEAD']).split('\0');
  const message = gitText(['show', '-s', '--format=%B', 'HEAD']) + '\n';
  const commit = await api('/git/commits', {
    method: 'POST',
    body: {
      message, tree: tree.sha, parents: [remote.sha],
      author: { name: an, email: ae, date: ad }, committer: { name: cn, email: ce, date: cd },
    },
  });
  if (commit.tree.sha !== local.tree) die('GitHub 返回提交的 tree 与已测 tree 不一致。');
  const updated = await api('/git/refs/heads/main', { method: 'PATCH', body: { sha: commit.sha, force: false } });
  if (updated.object.sha !== commit.sha) die('GitHub main 没有指向刚创建的提交。');
  saveState({ remoteSha: commit.sha, remoteTree: tree.sha, localTree: local.tree, version: local.version });
  log(`✓ 已发布 GitHub main ${short(remote.sha)} → ${short(commit.sha)}（${changes.length} 文件，tree ${short(tree.sha)} 与已测一致）`);
  return commit.sha;
}

function findWrangler() {
  const candidates = [
    process.env.WRANGLER,
    join(ROOT, '.tools', 'cf', 'node_modules', 'wrangler', 'bin', 'wrangler.js'),
    join(ROOT, 'node_modules', 'wrangler', 'bin', 'wrangler.js'),
  ];
  const npxRoot = process.env.LOCALAPPDATA && join(process.env.LOCALAPPDATA, 'npm-cache', '_npx');
  if (npxRoot && existsSync(npxRoot)) {
    for (const dir of readdirSync(npxRoot).sort()) candidates.push(join(npxRoot, dir, 'node_modules', 'wrangler', 'bin', 'wrangler.js'));
  }
  return candidates.find(file => file && existsSync(file)) || null;
}

function deployBranch(branch, sha, version) {
  const wrangler = findWrangler();
  const args = ['pages', 'deploy', 'dist', '--project-name', PROJECT, '--branch', branch,
    '--commit-hash', sha, '--commit-message', `v${version} ${short(sha)}`];
  const result = wrangler ? run(process.execPath, [wrangler, ...args])
    : run('npx', ['--yes', 'wrangler', ...args]);
  const text = `${result.stdout || ''}\n${result.stderr || ''}`.replace(/\x1b\[[0-9;]*m/g, '');
  if (result.error || result.status !== 0) {
    console.error(text.trim().split(/\r?\n/).slice(-25).join('\n'));
    die(`${branch} 上传失败：${result.error?.message || '退出码 ' + result.status}`);
  }
  const url = text.match(/https:\/\/[a-f0-9]+\.ring-road-13k\.pages\.dev/)?.[0];
  if (!url) die(`${branch} 上传没有返回部署地址。`);
  return url;
}

async function verifyRemote(base, asset, expected, revision) {
  let last = '无响应';
  for (let attempt = 0; attempt < 10; attempt++) {
    try {
      const response = await fetch(`${base}/${asset}?release=${revision}`, {
        headers: { 'Cache-Control': 'no-cache' }, signal: AbortSignal.timeout(20000),
      });
      if (!response.ok) last = `HTTP ${response.status}`;
      else {
        const bytes = Buffer.from(await response.arrayBuffer());
        const actual = sha256(bytes);
        if (actual === expected) return true;
        last = `${actual.slice(0, 10)} ≠ ${expected.slice(0, 10)}`;
      }
    } catch (error) { last = error.message; }
    if (attempt < 9) await sleep(Math.min(4000, 800 + attempt * 500));
  }
  log(`  ✗ ${base}/${asset}：${last}`);
  return false;
}

async function verifyLive({ sha, local, state, productionUrl, previewUrl }) {
  const assets = new Set(KEEP_ASSETS);
  for (const file of changedFiles(state.localTree, local.tree)) {
    const abs = join(ROOT, 'dist', ...file.path.split('/'));
    if (file.status !== 'D' && existsSync(abs) && statSync(abs).isFile()) assets.add(file.path);
  }
  const checks = [...assets].filter(file => existsSync(join(ROOT, 'dist', ...file.split('/'))));
  const expected = new Map(checks.map(file => [file, sha256(readFileSync(join(ROOT, 'dist', ...file.split('/'))))]));
  const targets = [];
  if (productionUrl) targets.push([PROD_ALIAS, productionUrl]);
  if (previewUrl) targets.push([PREVIEW_ALIAS, previewUrl]);
  for (const [alias, url] of targets) {
    for (const base of [alias, url]) {
      const failed = [];
      for (const asset of checks) if (!(await verifyRemote(base, asset, expected.get(asset), sha))) failed.push(asset);
      if (failed.length) die(`线上校验失败：${base}（${failed.join(', ')}）`);
      log(`  ✓ ${base}  ${checks.length} 个资源 SHA-256 与 dist 一致`);
    }
  }
  return checks.length;
}

async function release() {
  let info = await inspect();
  await showStatus(info);
  if (!['synced', 'local-ahead'].includes(info.kind)) {
    die(info.kind === 'remote-ahead' || info.kind === 'unbased'
      ? '远端有本地未包含的提交。先运行 npm run release:sync。'
      : '本地与远端已分叉，先人工合并。');
  }
  if (info.local.dirty) die('工作区有未提交改动，先提交再发布（dist/ 等忽略文件不计）。');
  if (!info.state && info.kind === 'synced') saveState({ remoteSha: info.remote.sha, remoteTree: info.remote.tree, localTree: info.local.tree, version: info.local.version });

  runChecked('回归测试 npm test', 'npm', ['test'], { keep: 2 });
  runChecked('构建 dist npm run build', 'npm', ['run', 'build'], { keep: 2 });

  // 测试期间别人也可能推送；发布前再查一次，绝不拿旧基线上传。
  const fresh = await inspect();
  const baseline = info.state || loadState();
  if (fresh.remote.sha !== info.remote.sha && fresh.local.tree !== fresh.remote.tree) {
    die(`测试期间 GitHub main 已前进到 ${short(fresh.remote.sha)}，本次不上传。先运行 npm run release:sync。`);
  }
  info = { ...fresh, state: fresh.local.tree === fresh.remote.tree && fresh.remote.sha !== baseline?.remoteSha && fresh.state ? fresh.state : baseline };
  if (fresh.local.tree === fresh.remote.tree) info.state = { ...(fresh.state || baseline || {}), remoteSha: fresh.remote.sha, remoteTree: fresh.remote.tree, localTree: fresh.local.tree };
  const sha = await publishIfNeeded(info);
  const local = localInfo();
  if (local.dirty) die('构建后出现未提交的源码改动，停止部署。');

  const prodOnly = flags.has('--prod-only');
  const previewOnly = flags.has('--preview-only');
  if (prodOnly && previewOnly) die('--prod-only 与 --preview-only 不能同时用。');
  let previewUrl = null;
  let productionUrl = null;
  if (!prodOnly) {
    previewUrl = deployBranch('preview', sha, local.version);
    log(`▶ 预览已上传 ${previewUrl}`);
  }
  if (!previewOnly) {
    productionUrl = deployBranch('main', sha, local.version);
    log(`▶ 生产已上传 ${productionUrl}`);
  }
  const checked = await verifyLive({ sha, local, state: loadState(), productionUrl, previewUrl });
  const deploy = {
    version: local.version, sha, checkedAssets: checked, at: new Date().toISOString(),
    ...(productionUrl ? { production: { url: PROD_ALIAS, deployment: productionUrl } } : {}),
    ...(previewUrl ? { preview: { url: PREVIEW_ALIAS, deployment: previewUrl } } : {}),
  };
  saveState({ ...loadState(), sha: undefined, lastDeploy: deploy });
  log('');
  log(`✓ 发布完成 v${local.version} · ${sha}`);
  if (productionUrl) log(`  生产 ${PROD_ALIAS}（部署 ${productionUrl}）`);
  if (previewUrl) log(`  预览 ${PREVIEW_ALIAS}（部署 ${previewUrl}）`);
  log(`  线上 ${checked} 个资源哈希全部吻合 · 用时 ${elapsed()} 秒`);
}

try {
  if (mode === 'check') {
    const info = await showStatus();
    if (!['synced', 'local-ahead'].includes(info.kind)) process.exitCode = 1;
  } else if (mode === 'sync') await syncRemote();
  else if (mode === 'release') await release();
  else die('用法：node tools/release.mjs check | sync | release [--prod-only|--preview-only]');
} catch (error) {
  console.error(`✗ ${error.message}`);
  process.exitCode = 1;
}
