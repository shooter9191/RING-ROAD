// 代表作只存本队已结算的事实，不参与评分、荣誉或赛后结算。
const gameKey = /^s([1-9]\d*)-(?:r([1-9]\d*)|p([1-3])-g([1-7]))$/;
const fields = ['pts', 'reb', 'ast', 'stl', 'blk'];
const count = (n) => Number.isInteger(n) && n >= 0;
const own = (obj, key) => Object.hasOwn(obj || {}, key) ? obj[key] : undefined;
const asList = (value) => Array.isArray(value) ? value : [];
const validSnapshot = (k, player) => {
  const key = typeof k?.game === 'string' && gameKey.exec(k.game);
  return !!(key && k.player === player && Number(key[1]) === k.season
    && typeof k.opp === 'string' && k.opp && count(k.us) && count(k.them) && count(k.stats?.pts));
};

function readGame(recap, row) {
  const key = typeof recap?.id === 'string' && gameKey.exec(recap.id);
  if (!key || +key[1] !== recap.seasonNo || Boolean(key[3]) !== recap.playoff
      || !count(recap.us) || !count(recap.them) || typeof recap.oppName !== 'string' || !recap.oppName
      || typeof row.id !== 'string' || !row.id || !Number.isFinite(row.sec) || row.sec <= 0
      || !count(row.pts)) return null;
  const stats = {};
  for (const field of fields) if (count(row[field])) stats[field] = row[field];
  return { game: recap.id, player: row.id, season: recap.seasonNo, opp: recap.oppName.slice(0, 80),
    us: recap.us, them: recap.them, stats };
}

function newest(a, b) {
  const aa = gameKey.exec(a.game), bb = gameKey.exec(b.game);
  return b.season - a.season || +(bb[3] || 0) - +(aa[3] || 0) || +(bb[2] || bb[4]) - +(aa[2] || aa[4]);
}

function snapshots(recap, player) {
  if (!Array.isArray(recap?.players?.us)) return [];
  return recap.players.us.filter(row => row && (player == null || row.id === player))
    .map(row => readGame(recap, row)).filter(Boolean);
}

// 一场只记一次对手、比分和实际出场的本队行，不复制完整战报。
// 保留整段王朝的场次，由玩家挑；新旧存档第一次写入时只接收尚在的实录。
export function archiveJerseyGames(run, recap, recent = []) {
  const old = run.jerseyGameArchive;
  const archive = Array.isArray(old?.ids) && old.games && typeof old.games === 'object'
    ? old : { ids: [], games: {} };
  const ids = new Map(archive.ids.map((id, i) => [id, i]));
  for (const report of archive === old ? [recap] : [recap, ...asList(recent)]) {
    const games = snapshots(report);
    if (!games.length || Object.hasOwn(archive.games, report.id)) continue;
    const [{ opp, us, them }] = games;
    const seen = new Set();
    const rows = [];
    for (const { player, stats } of games) {
      if (seen.has(player)) continue;
      seen.add(player);
      if (!ids.has(player)) {
        ids.set(player, archive.ids.length);
        archive.ids.push(player);
      }
      rows.push([ids.get(player), ...fields.map(field => stats[field] ?? null)]);
    }
    archive.games[report.id] = [opp, us, them, ...rows];
  }
  if (archive.ids.length) run.jerseyGameArchive = archive;
}

function unpackGame(game, entry, player, playerIdx) {
  const key = gameKey.exec(game);
  if (!key || !Array.isArray(entry) || typeof entry[0] !== 'string'
      || !entry[0] || !count(entry[1]) || !count(entry[2])) return null;
  const row = entry.slice(3).find(r => Array.isArray(r) && r[0] === playerIdx && count(r[1]));
  if (!row) return null;
  const stats = {};
  fields.forEach((field, i) => { if (count(row[i + 1])) stats[field] = row[i + 1]; });
  return { game, player, season: +key[1], opp: entry[0], us: entry[1], them: entry[2], stats };
}

function retiredHere(run, player) {
  return asList(run?.retiredJerseys).some(j => j?.id === player)
    || asList(run?.legacy?.rafters).some(j => j?.id === player);
}

export function jerseyGames(run, player) {
  if (!retiredHere(run, player)) return [];
  const games = new Map();
  const archive = run.jerseyGameArchive;
  const playerIdx = asList(archive?.ids).indexOf(player);
  if (playerIdx !== -1) {
    for (const [id, entry] of Object.entries(archive.games || {})) {
      const match = unpackGame(id, entry, player, playerIdx);
      if (match) games.set(id, match);
    }
  }
  for (const recap of asList(run.gameRecaps)) {
    for (const match of snapshots(recap, player)) games.set(match.game, match);
  }
  return [...games.values()].sort(newest);
}

export function jerseyKeepsake(run, player) {
  const pick = own(run?.jerseyKeepsakes, player);
  return retiredHere(run, player) && validSnapshot(pick, player) ? pick : null;
}

export function saveJerseyKeepsake(run, player, game, persist) {
  if (!retiredHere(run, player)) return false;
  const pick = game == null ? null : jerseyGames(run, player).find(k => k.game === game);
  const current = jerseyKeepsake(run, player);
  if (game != null && !pick) return current?.game === game;
  if ((current?.game ?? null) === game) return true;
  const prior = run.jerseyKeepsakes;
  const next = { ...prior };
  if (!pick) delete next[player];
  else Object.defineProperty(next, player, { value: structuredClone(pick), enumerable: true, configurable: true });
  run.jerseyKeepsakes = next;
  try {
    if (persist(run)) return true;
  } catch { /* 只在写入成功后显示新选择 */ }
  if (prior === undefined) delete run.jerseyKeepsakes;
  else run.jerseyKeepsakes = prior;
  return false;
}

export function jerseyGameLabel(k) {
  const [, season, roundGame, round, game] = gameKey.exec(k.game);
  const phase = round ? `${['', '首轮', '半决赛', '总决赛'][+round]}第 ${game} 场` : `常规赛第 ${roundGame} 场`;
  return `第 ${season} 季 · ${phase} · 对${k.opp} ${k.us}-${k.them}`;
}

export function jerseyGameStats(k) {
  return [['pts', '分'], ['reb', '篮板'], ['ast', '助攻'], ['stl', '抢断'], ['blk', '盖帽']]
    .flatMap(([key, label]) => count(k.stats[key]) ? [`${k.stats[key]} ${label}`] : []).join(' · ');
}
