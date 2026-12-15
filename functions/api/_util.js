// 提交校验的共享工具：设备签名 + 每日配额 + 合理性边界。
// 客户端和服务端用同一套「签名原文」拼法，任何一边改字段两边都要改。
// 注意：签名密钥在前端可见，它挡的是「随手伪造粘贴」，不是有心逆向的人；
// 真正的价值在于「按设备限流 + 分数合理性校验」，让刷榜成本变高。
//
// ⚠️ 验签必须用「客户端原样发来的值」，不能先 clamp / 取整 / 补默认值再验。
//    以前是先规范化再验签，结果任何超出 clamp 范围的合法值（0 分王朝、49 件以上球衣、
//    分差超过 99 的表演赛……）都会被算成 bad sig，客户端又把 bad sig 当成「未联网」，
//    成绩就永远只留在本机。规范化放到验签之后做。

export const SECRET = 'ring-road-sig-v1-2026';

/** SHA-256 十六进制（Workers 与浏览器都支持 crypto.subtle） */
export async function sha256hex(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** 签名字符串：字段固定顺序、用 | 连接，最后接密钥 */
export function canon(parts) {
  return `${parts.join('|')}|${SECRET}`;
}

export async function sign(parts) {
  return sha256hex(canon(parts));
}

export function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'access-control-allow-origin': '*',
    },
  });
}

export function cors() {
  return new Response(null, {
    status: 204,
    headers: {
      'access-control-allow-origin': '*',
      'access-control-allow-methods': 'GET,POST,OPTIONS',
      'access-control-allow-headers': 'content-type',
    },
  });
}

/** KV 绑定是否可用：没绑上时直接报 500 + 明确原因，别让客户端误以为是「没联网」 */
export function kvReady(env) {
  return !!(env && env.LB && typeof env.LB.get === 'function' && typeof env.LB.put === 'function');
}

// 只有键尚不存在才是空榜。读取异常时阻止后续写入覆盖已有成绩。
export async function readRows(env, key) {
  try {
    const rows = await env.LB.get(key, 'json');
    if (rows == null) return [];
    return Array.isArray(rows) ? rows : null;
  } catch {
    return null;
  }
}

/** 统一的错误响应 */
export function bad(msg, status = 400) {
  return json({ ok: false, msg }, status);
}

/** 校验签名；失败返回原因。parts 必须是客户端原样发来的值 */
export async function verify(body, parts) {
  const sig = String(body?.sig || '');
  const device = String(body?.device || '');
  if (!device || device.length < 8) return { ok: false, msg: 'missing device' };
  if (!sig) return { ok: false, msg: 'missing sig' };
  const expect = await sign([device, ...parts]);
  if (sig !== expect) return { ok: false, msg: 'bad sig' };
  return { ok: true };
}

/** 每天每台设备最多提交几次（KV 计数，带过期时间） */
export async function rateLimit(env, deviceId, kind, max) {
  const day = new Date().toISOString().slice(0, 10);
  const key = `rl|${kind}|${deviceId}|${day}`;
  try {
    const n = Number(await env.LB.get(key)) || 0;
    if (n >= max) return { ok: false, msg: 'daily limit reached' };
    await env.LB.put(key, String(n + 1), { expirationTtl: 60 * 60 * 30 });
    return { ok: true, used: n + 1, max };
  } catch (e) {
    return { ok: true, used: 0, max }; // KV 出错不要卡死正常玩家
  }
}
