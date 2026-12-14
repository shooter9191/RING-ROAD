// 稳定字符串哈希（FNV-1a，32 位无符号）：选秀种子、球员外观、球探报告、出手动画都用它。
// 之前这份实现被复制了 5 份，统一到这里。
export function hashStr(s) {
  let h = 2166136261;
  const str = String(s);
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}
