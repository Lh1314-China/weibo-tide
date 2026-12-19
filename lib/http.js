// 底层 HTTP：超时、重试、退避、限速。
// 原则：错误一律抛出并带上服务端原文，绝不吞掉。
import { setDefaultResultOrder } from 'node:dns';

// 2026-12-19 实测：IPv6 到微博偶尔不通（curl 直连超时、加 -4 正常）。
// Node 的 fetch 默认可能先走 IPv6，会让「出码 / 读微博」偶发 fetch failed；统一优先 IPv4。
try {
  setDefaultResultOrder('ipv4first');
} catch {
  /* 老版本 Node 没有这个 API 就算了 */
}

const UA_MOBILE =
  'Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 ' +
  '(KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';

export class HttpError extends Error {
  constructor(message, { status, url, body } = {}) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.url = url;
    this.body = body;
  }
}

// ── 令牌桶：按 key 独立限速 ──────────────────────────────
class Bucket {
  constructor(ratePerMin) {
    this.intervalMs = 60_000 / ratePerMin;
    this.last = 0;
  }
  async take() {
    const now = Date.now();
    const wait = this.last + this.intervalMs - now;
    if (wait > 0) await sleep(wait);
    this.last = Date.now();
  }
}

export function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

const buckets = new Map();
function bucketFor(key, ratePerMin) {
  if (!buckets.has(key)) buckets.set(key, new Bucket(ratePerMin));
  return buckets.get(key);
}

/**
 * @param {string} url
 * @param {object} opts
 * @param {'GET'|'POST'} [opts.method]
 * @param {Record<string,string>} [opts.headers]
 * @param {Record<string,string>} [opts.params]
 * @param {number} [opts.timeoutMs]
 * @param {number} [opts.retries]
 * @param {string} [opts.bucket]   限速桶名
 * @param {number} [opts.ratePerMin]
 * @param {string} [opts.referer]
 * @param {{header():string,absorb(res:Response):any}} [opts.jar]
 *   传了 cookie 罐就手动跟重定向：Node 的 fetch 在 redirect:'follow'
 *   时会丢掉中间跳转的 Set-Cookie，登录 cookie 就发在跳转链里。
 */
export async function request(url, opts = {}) {
  const {
    method = 'GET',
    headers = {},
    params,
    timeoutMs = 20_000,
    retries = 2,
    bucket = 'default',
    ratePerMin = 60,
    referer = 'https://m.weibo.cn/',
    jar,
  } = opts;

  const u = new URL(url);
  if (params) {
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined && v !== null) u.searchParams.set(k, String(v));
    }
  }

  await bucketFor(bucket, ratePerMin).take();

  let lastErr;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), timeoutMs);
    try {
      let res;
      let text;
      let finalUrl = u.toString();
      const trail = [];

      if (jar) {
        // 手动跟跳转：每一跳都把 Set-Cookie 收进罐子
        let cur = finalUrl;
        let curMethod = method;
        for (let hop = 0; hop < 12; hop++) {
          const ck = jar.header();
          const hopRes = await fetch(cur, {
            method: curMethod,
            headers: {
              'User-Agent': headers['User-Agent'] ?? UA_MOBILE,
              Referer: referer,
              ...(ck ? { Cookie: ck } : {}),
              ...headers,
            },
            signal: ac.signal,
            redirect: 'manual',
          });
          jar.absorb(hopRes);
          const loc = hopRes.headers.get('location');
          trail.push({ url: cur, status: hopRes.status });
          if (loc && [301, 302, 303, 307, 308].includes(hopRes.status)) {
            finalUrl = new URL(loc, cur).toString();
            cur = finalUrl;
            // 303 语义上要转 GET
            if (hopRes.status === 303) curMethod = 'GET';
            continue;
          }
          res = hopRes;
          text = await hopRes.text();
          break;
        }
        if (!res) {
          throw new HttpError('重定向超过 12 跳', { url: finalUrl });
        }
        trail.push({ url: finalUrl, status: res.status, final: true });
      } else {
        res = await fetch(u, {
          method,
          headers: {
            'User-Agent': headers['User-Agent'] ?? UA_MOBILE,
            Referer: referer,
            ...headers,
          },
          signal: ac.signal,
          redirect: 'follow',
        });
        text = await res.text();
        finalUrl = res.url ?? u.toString();
      }

      // 5xx / 429 才重试；4xx 是确定性错误，直接抛
      if (res.status >= 500 || res.status === 429) {
        lastErr = new HttpError(`HTTP ${res.status}`, {
          status: res.status,
          url: u.toString(),
          body: text.slice(0, 300),
        });
        await sleep(400 * 2 ** attempt);
        continue;
      }
      if (!res.ok) {
        throw new HttpError(`HTTP ${res.status}`, {
          status: res.status,
          url: u.toString(),
          body: text.slice(0, 300),
        });
      }
      return { res, text, url: finalUrl, trail };
    } catch (err) {
      clearTimeout(timer);
      if (err instanceof HttpError) throw err;
      // 网络层错误（DNS / 超时 / 连接重置）→ 退避重试
      lastErr = err;
      if (attempt < retries) await sleep(400 * 2 ** attempt);
    } finally {
      clearTimeout(timer);
    }
  }
  throw new HttpError(`请求失败：${lastErr?.message ?? '未知'}`, {
    url: u.toString(),
    status: lastErr?.status,
    body: lastErr?.body,
  });
}

export async function getJson(url, opts = {}) {
  const { text } = await request(url, opts);
  return parseJson(text, url);
}

export async function getJsonp(url, opts = {}) {
  const { text } = await request(url, opts);
  return parseJsonp(text, url);
}

export function parseJson(text, url = '') {
  const t = text.trim();
  if (!t.startsWith('{') && !t.startsWith('[')) {
    throw new HttpError('返回不是 JSON（可能被拦到登录页/访客页）', {
      url,
      body: t.slice(0, 200),
    });
  }
  try {
    return JSON.parse(t);
  } catch (e) {
    throw new HttpError(`JSON 解析失败：${e.message}`, {
      url,
      body: t.slice(0, 200),
    });
  }
}

export function parseJsonp(text, url = '') {
  const m = text.match(/^[^(]*\(([\s\S]*)\)\s*;?\s*$/);
  if (!m) {
    throw new HttpError('不是 JSONP 响应', { url, body: text.slice(0, 200) });
  }
  return parseJson(m[1], url);
}
