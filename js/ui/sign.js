// 客户端签名：和服务端 functions/api/_util.js 用同一套拼法
export const SECRET = 'ring-road-sig-v1-2026';

export async function sha256hex(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function sign(parts) {
  return sha256hex(`${parts.join('|')}|${SECRET}`);
}
