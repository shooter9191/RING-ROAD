import assert from 'node:assert/strict';
import { newRun, saveState, loadState } from '../js/state.js';
import { dynastyScore, endDynasty, maybeRetireJersey } from '../js/dynasty.js';
import { recordGameRecap, gameRecaps } from '../js/sim/game-recaps.js';
import { archiveJerseyGames, jerseyGames, jerseyKeepsake, saveJerseyKeepsake, jerseyGameLabel, jerseyGameStats } from '../js/sim/jersey-keepsake.js';

const history = new Map();
let blocked = false;
globalThis.localStorage = {
  getItem: key => history.get(key) ?? null,
  setItem(key, value) { if (blocked) throw Error('storage full'); history.set(key, value); },
};
const run = newRun({ seed: 41 });
const pid = 'p123';
const rookie = 'p123-rookie';
const namesake = 'p199';
const player = { id: pid, cn: '阿青', num: 21, peakOvr: 90, teamSeasons: 6, teamTitles: 1, teamPts: 1200 };
assert.ok(maybeRetireJersey(run, player));
const originalScore = dynastyScore(run);
const rosterRow = { id: pid, cn: '阿青' };

function add(id, { season = 1, played = true, record = rosterRow, opponent = { id: 'enemy', cn: '阿青' }, pts = 4, orb = 5, drb = 11 } = {}) {
  const side = record ? [record] : [];
  const box = { [opponent.id]: { sec: 2210, pts: 57, ast: 8, orb: 7, drb: 7 } };
  if (record) box[record.id] = { sec: played ? 1333 : 0, pts, ast: 3, orb, drb };
  const game = { rosters: { us: side, them: [opponent] }, box, score: { us: 102, them: 98 } };
  return recordGameRecap(run, id, { seasonNo: season, playoff: /-p\d/.test(id), oppName: '西岸队', us: 102, them: 98, win: true }, game);
}

assert.equal(jerseyKeepsake(run, pid), null);
assert.deepEqual(jerseyGames(run, pid), []);
add('s1-r1', { record: null, opponent: rosterRow }); // 同人作为对手上场
add('s1-r2', { record: { id: rookie, cn: player.cn } }); // 同人另一时期
add('s1-r3', { record: { id: namesake, cn: player.cn } }); // 同名不同卡
add('s1-r4', { played: false }); // 本队名单有他，但没有上场
add('s1-r5', { season: 2 }); // 存档季数不一致
assert.deepEqual(jerseyGames(run, pid), []);
assert.equal(saveJerseyKeepsake(run, pid, 's1-r1', () => true), false);

add('s1-p3-g7');
const first = jerseyGames(run, pid)[0];
assert.equal(first.game, 's1-p3-g7');
assert.match(jerseyGameLabel(first), /第 1 季 · 总决赛第 7 场 · 对西岸队 102-98/);
assert.equal(jerseyGameStats(first), '4 分 · 16 篮板 · 3 助攻');
assert.ok(saveJerseyKeepsake(run, pid, first.game, saveState));
assert.deepEqual(jerseyKeepsake(loadState(), pid), first);
assert.equal(dynastyScore(run), originalScore);

add('s2-r1', { season: 2, pts: 38, orb: 1, drb: 2 });
add('s2-r2', { season: 2, pts: 3, orb: 1, drb: 2 }); // 不是首末、纪录或总决赛
add('s2-r3', { season: 2, pts: 12, orb: 3, drb: 6 });
archiveJerseyGames(run, { ...gameRecaps(run).find(r => r.id === 's2-r2'), us: 120 });
assert.equal(run.jerseyGameArchive.games['s2-r2'][1], 102, '重复入口不能覆盖真实原比分');
blocked = true;
assert.equal(saveJerseyKeepsake(run, pid, 's2-r1', saveState), false);
assert.equal(saveJerseyKeepsake(run, pid, null, saveState), false);
assert.equal(jerseyKeepsake(run, pid).game, first.game);
assert.equal(jerseyKeepsake(loadState(), pid).game, first.game);
blocked = false;

for (let season = 3; season < 8; season++) {
  for (let game = 1; game <= 10; game++) add(`s${season}-r${game}`, { season, pts: game, orb: 0, drb: 1 });
}
assert.equal(gameRecaps(run).some(r => r.id === first.game), false);
assert.ok(!gameRecaps(run).some(r => r.id === 's2-r2'));
assert.equal(jerseyGames(run, pid).find(r => r.game === 's2-r2').stats.pts, 3);
assert.ok(saveJerseyKeepsake(run, pid, 's2-r2', saveState), '玩家可以挑轮替出战报的普通比赛');
assert.equal(jerseyKeepsake(loadState(), pid).game, 's2-r2');
assert.ok(saveJerseyKeepsake(run, pid, first.game, saveState));
assert.equal(jerseyGames(run, pid).find(g => g.game === first.game).stats.reb, 16);
assert.deepEqual(jerseyKeepsake(run, pid), first);

// 已挂小快照独立于保留范围；切换到王朝结算、球衣归队加分时仍然是同一件。
delete run.jerseyGameArchive.games[first.game];
assert.equal(jerseyGames(run, pid).some(g => g.game === first.game), false);
assert.deepEqual(jerseyKeepsake(run, pid), first);
maybeRetireJersey(run, { ...player, teamSeasons: 7, teamPts: 1500 });
const updatedScore = dynastyScore(run);
const legacy = endDynasty(run);
assert.equal(legacy.rafters.length, 1);
assert.equal(legacy.score, updatedScore);
assert.ok(saveState(run));
const resumed = loadState();
assert.equal(resumed.phase, 'legacy');
assert.deepEqual(jerseyKeepsake(resumed, pid), first);
assert.ok(saveJerseyKeepsake(resumed, pid, 's7-r10', saveState));
assert.equal(jerseyKeepsake(loadState(), pid).game, 's7-r10');
assert.ok(saveJerseyKeepsake(resumed, pid, null, saveState));
assert.equal(jerseyKeepsake(loadState(), pid), null);
assert.equal(loadState().legacy.score, updatedScore);
assert.equal(jerseyKeepsake(newRun({ seed: 42 }), pid), null);

// 功能发布前只有最近战报的老存档仍能选，不做“补编历史”。
const old = { retiredJerseys: run.retiredJerseys, gameRecaps: [gameRecaps(run)[0]] };
assert.equal(jerseyGames(old, pid).length, 1);
assert.equal(jerseyKeepsake(old, pid), null);
console.log('✓ 穹顶代表作：精确本队卡 ID、必须出场、保留代表场次与已选快照、读取旧档、失败回滚、王朝结算不重复计分');

// 15 季全部打到 27 场，每场八名出战者。用长的编号和三位数比分估算单档增量。
const volume = {};
for (let season = 1; season <= 15; season++) {
  const games = Array.from({ length: 10 }, (_, i) => 'r' + (i + 1));
  for (const [round, n] of [[1,5], [2,5], [3,7]]) for (let g = 1; g <= n; g++) games.push(`p${round}-g${g}`);
  for (const game of games) archiveJerseyGames(volume, {
    id: `s${season}-${game}`, seasonNo: season, playoff: game.startsWith('p'), oppName: '某支长队名的季后赛老对手',
    us: 157, them: 154,
    players: { us: Array.from({ length: 8 }, (_, i) => ({
      id: `virtual-player-season-${season}-${i}`, sec: 720 + i, pts: 20, reb: 12, ast: 10, stl: 2, blk: 1,
    })) },
  });
}
assert.equal(Object.keys(volume.jerseyGameArchive.games).length, 405);
const bytes = Buffer.byteLength(JSON.stringify(volume));
assert.ok(bytes < 90_000, '新索引单档应少于 90 KB：' + bytes);
console.log(`✓ 405 场 × 8 人全部留存，紧凑赛事实录索引共 ${bytes.toLocaleString()} 字节（单档增量）`);
