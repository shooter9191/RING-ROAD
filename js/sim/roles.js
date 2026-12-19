// 进攻角色：由位置、能力和特征推出来，不存档；老档自动得到同一套角色。
// 角色决定基础球权倾向，位置决定出手偏好；强中锋、强控卫照样能当主攻。

export const ATTACK_ROLES = {
  star: { name: '主攻核心', min: 1.25, max: 1.45 },
  second: { name: '副攻', min: 1.05, max: 1.2 },
  creator: { name: '组织后卫', min: 0.8, max: 0.95 },
  big: { name: '内线终结', min: 0.85, max: 1.05 },
  glue: { name: '3D/蓝领', min: 0.55, max: 0.75 },
  stretch: { name: '空间型内线', min: 0.85, max: 1.0 },
};

function clamp01(x) {
  return Math.max(0, Math.min(1, x));
}

export function attackRoleOf(p) {
  const r = p?.r || {};
  const pos = p?.pos || p?.slot || '';
  const traits = (p?.traits || []).join(' ');
  const off = Number(r.off) || 70;
  const play = Number(r.play) || 70;
  const shooter = /三分|射手|空间|投射|外线/.test(traits);
  const blue = /防守|3D|蓝领|护框|锁防|拼抢/i.test(traits);
  let key;
  if (pos === 'C' || pos === 'PF') {
    if (shooter && !(off >= 96 && play >= 82)) key = 'stretch';
    else if (off >= 92) key = 'star';
    else key = 'big';
  } else if (pos === 'PG' || pos === 'SG') {
    if (play >= 84 && off < 90) key = 'creator';
    else if (off >= 93 || (off >= 90 && play >= 86)) key = 'star';
    else if (off >= 82) key = 'second';
    else key = 'glue';
  } else {
    if (off >= 93 && play >= 78) key = 'star';
    else if (off < 80 || (blue && off < 84)) key = 'glue';
    else key = 'second';
  }
  const def = ATTACK_ROLES[key];
  const t = clamp01((off - 76) / 12);
  const p2 = clamp01((play - 80) / 10);
  const usage = {
    star: def.min + (def.max - def.min) * t,
    second: def.min + (def.max - def.min) * t,
    creator: def.min + (def.max - def.min) * p2,
    big: def.min + (def.max - def.min) * t,
    glue: def.min + (def.max - def.min) * t,
    stretch: def.min + (def.max - def.min) * t,
  }[key];
  return { key, name: def.name, usage };
}
