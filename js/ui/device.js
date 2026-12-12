// 设备身份：本机一个持久 UUID，用来给提交签名（换浏览器/清缓存就是新设备）。
const KEY = 'r2r.device';

export function deviceId() {
  try {
    let id = localStorage.getItem(KEY);
    if (!id || id.length < 8) {
      id = (crypto.randomUUID ? crypto.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`).replace(/-/g, '').slice(0, 24);
      localStorage.setItem(KEY, id);
    }
    return id;
  } catch (e) {
    return 'nodevice00000000';
  }
}
