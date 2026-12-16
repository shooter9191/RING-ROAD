// 玩家名字：全局一份（本机），首页取名，所有地方都用它给球队加前缀。
const KEY = 'r2r.nick';
export const NICK_MIN = 2;
export const NICK_MAX = 12;

export function nickValid(v) {
  const nick = String(v || '').trim();
  return nick.length >= NICK_MIN && nick.length <= NICK_MAX;
}

export function loadNick() {
  try {
    return String(localStorage.getItem(KEY) || '').trim().slice(0, NICK_MAX);
  } catch (e) {
    return '';
  }
}

export function saveNick(v) {
  const nick = String(v || '').trim().slice(0, NICK_MAX);
  try {
    if (nick) localStorage.setItem(KEY, nick);
    else localStorage.removeItem(KEY);
  } catch (e) { /* 隐私模式就算了 */ }
  return nick;
}

/** 「老郑的西雅图猛犸」；没取名就是「西雅图猛犸」 */
export function teamLabel(run) {
  const base = run?.team ? `${run.team.city}${run.team.name}` : '';
  const nick = loadNick();
  return nick && base ? `${nick}的${base}` : base;
}
