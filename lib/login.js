/**
 * 扫码登录（面板用）：出码 + 下载 PNG + 轮询，不依赖 DSH，可独立单测。
 * 纪律：
 *   · 二维码图片下载失败要明确抛错，不返回空 data URI 冒充成功
 *   · 校验 PNG magic（89 50），不是 PNG 就抛
 *   · 不在这里写/打印 cookie 值
 * ============================================================================
 */
import { setDefaultResultOrder } from 'node:dns';
try {
  setDefaultResultOrder('ipv4first'); // 下载微博二维码图偶发 IPv6 不通，优先 IPv4
} catch {
  /* 老 Node 忽略 */
}

const UA_MOBILE =
  'Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 ' +
  '(KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';

/**
 * 出码并下载二维码 PNG。
 * @param {{ auth: object, fetchImpl?: Function }} opts
 * @returns {Promise<{ qrid: string, scanUrl: string, qr: string }>}
 */
export async function startLogin({ auth, fetchImpl = fetch } = {}) {
  if (!auth || typeof auth.startQrLogin !== 'function') {
    throw new Error('登录模块不可用（auth 缺失）');
  }
  const r = await auth.startQrLogin({ size: 300 });
  if (!r || !r.qrid || !r.imageUrl) {
    throw new Error('出码失败：接口未返回 qrid/imageUrl');
  }

  let res;
  try {
    res = await fetchImpl(r.imageUrl, {
      method: 'GET',
      headers: {
        'User-Agent': UA_MOBILE,
        Referer: 'https://m.weibo.cn/',
      },
    });
  } catch (e) {
    throw new Error('下载二维码失败：' + String(e?.message ?? e));
  }
  if (!res || res.ok === false || Number(res.status) >= 400) {
    throw new Error('下载二维码失败：HTTP ' + String(res?.status ?? '?'));
  }

  let buf;
  try {
    if (typeof res.arrayBuffer === 'function') {
      buf = Buffer.from(await res.arrayBuffer());
    } else if (typeof res.buffer === 'function') {
      buf = Buffer.from(await res.buffer());
    } else {
      throw new Error('响应不支持读取字节');
    }
  } catch (e) {
    throw new Error('下载二维码失败：' + String(e?.message ?? e));
  }

  if (!buf || buf.length < 2 || buf[0] !== 0x89 || buf[1] !== 0x50) {
    throw new Error('二维码响应不是合法 PNG');
  }

  return {
    qrid: String(r.qrid),
    scanUrl: String(r.scanUrl ?? ''),
    qr: 'data:image/png;base64,' + buf.toString('base64'),
  };
}

/**
 * 轮询扫码状态；state=ok 时完成登录（收 cookie + 校验）。
 * @param {{ auth: object, qrid: string }} opts
 * @returns {Promise<{ state: string, ok?: boolean, uid?: number }>}
 */
export async function pollLogin({ auth, qrid } = {}) {
  if (!auth || typeof auth.pollQrLogin !== 'function') {
    throw new Error('登录模块不可用（auth 缺失）');
  }
  if (!qrid || !String(qrid).trim()) {
    throw new Error('缺 qrid');
  }
  const r = await auth.pollQrLogin(String(qrid));
  const state = String(r?.state ?? 'unknown');
  if (state === 'ok') {
    if (!r.redirectUrl) throw new Error('扫码成功但没有 redirectUrl');
    if (typeof auth.completeLogin !== 'function') throw new Error('登录模块不可用（completeLogin 缺失）');
    const done = await auth.completeLogin(r.redirectUrl);
    return {
      state: 'ok',
      ok: done?.ok === true,
      uid: Number(done?.uid ?? 0) || 0,
    };
  }
  return { state };
}
