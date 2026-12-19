// 登录与凭据：访客态、扫码登录、st 轮换、登录真值判定。
//
// 设计红线（相对 WeiboBot 的改进）：
//  1. 登录态的唯一真值是 /api/config 的 login 字段，不是"有没有 cookie"。
//  2. st 不做 10 分钟硬轮换；每次要写时现取，缓存 60 秒。
//  3. 每个接口响应都校验 ok/retcode，绝不把失败当成功返回。

import { getJson, getJsonp, request, HttpError } from './http.js';
import { CookieJar } from './cookies.js';

export const BASE = 'https://m.weibo.cn';
const PASSPORT = 'https://passport.weibo.com';
const VISITOR = 'https://visitor.passport.weibo.cn';

/** 扫码轮询的 retcode 语义（实测 + 参考） */
export const QR_STATE = {
  WAITING: 50114001, // 未扫码
  SCANNED: 50114002, // 已扫，待手机确认
  EXPIRED: 50114003, // 二维码过期
  OK: 20000000, // 成功
};

export class Auth {
  /**
   * @param {object} opts
   * @param {string} [opts.cookiePath]
   */
  constructor({ cookiePath } = {}) {
    this.jar = new CookieJar();
    this.cookiePath = cookiePath;
    /** @type {{login:boolean, st:string, uid:number, ts:number}} */
    this.config = { login: false, st: '', uid: 0, ts: 0 };
    this.stTtlMs = 60_000;
  }

  async load() {
    if (this.cookiePath) this.jar = await CookieJar.load(this.cookiePath);
    return this;
  }

  async save() {
    if (this.cookiePath) await this.jar.save(this.cookiePath);
  }

  headers(extra = {}) {
    const h = { ...extra };
    if (this.jar.size) h.Cookie = this.jar.header();
    return h;
  }

  // ── 访客态：拿到 SUB/SUBP，才能免登录读 ────────────────
  async ensureVisitor() {
    if (this.config.login) return this; // 已登录不需要访客身份
    const fp = {
      os: '1',
      browser: 'Chrome131,0,0,0',
      fonts: 'undefined',
      screenInfo: '1080*1920*24',
      plugins: '',
    };
    const data = await getJsonp(
      `${VISITOR}/visitor/genvisitor2`,
      {
        params: { cb: 'gen_callback', fp: JSON.stringify(fp) },
        referer: `${BASE}/`,
      jar: this.jar,
        bucket: 'visitor',
        ratePerMin: 10,
      },
    );
    if (data.retcode !== 20000000 || !data.data?.sub) {
      throw new HttpError(`genvisitor2 失败：${data.msg ?? data.retcode}`, {
        url: `${VISITOR}/visitor/genvisitor2`,
        body: JSON.stringify(data).slice(0, 200),
      });
    }
    this.jar.merge({ SUB: data.data.sub, SUBP: data.data.subp });
    return this;
  }

  // ── 扫码登录 ───────────────────────────────────────────
  async startQrLogin({ size = 300 } = {}) {
    const { text, res } = await request(`${PASSPORT}/sso/v2/qrcode/image`, {
      params: { entry: 'wapsso', size },
      referer: `${BASE}/`,
      jar: this.jar,
      bucket: 'qr',
      ratePerMin: 10,
    });
    this.jar.absorb(res);
    const data = JSON.parse(text);
    if (data.retcode !== 20000000 || !data.data?.qrid) {
      throw new HttpError(`出码失败：${data.msg ?? data.retcode}`, {
        body: text.slice(0, 200),
      });
    }
    return {
      qrid: data.data.qrid,
      // 这个 URL 直接就是 PNG，不用自己画码
      imageUrl: data.data.image,
      scanUrl: `https://passport.weibo.cn/signin/qrcode/scan?qr=${data.data.qrid}`,
    };
  }

  /**
   * 轮询一次。返回 { state, raw }，成功时附带 redirectUrl。
   * 不在这里死循环——循环交给调用方，好让上层能上报进度/超时。
   */
  async pollQrLogin(qrid) {
    const { text, res } = await request(`${PASSPORT}/sso/v2/qrcode/check`, {
      params: {
        entry: 'wapsso',
        source: 'wapsso',
        url: `${BASE}/`,
        qrid,
      },
      referer: `${BASE}/`,
      jar: this.jar,
      bucket: 'qr',
      ratePerMin: 30,
    });
    this.jar.absorb(res);
    const data = JSON.parse(text);
    const code = data.retcode;
    if (code === QR_STATE.WAITING) return { state: 'waiting', raw: data };
    if (code === QR_STATE.SCANNED) return { state: 'scanned', raw: data };
    if (code === QR_STATE.EXPIRED) return { state: 'expired', raw: data };
    if (code === QR_STATE.OK || data.data?.url) {
      return { state: 'ok', redirectUrl: data.data?.url, raw: data };
    }
    return { state: 'unknown', raw: data };
  }

  /** 访问成功后的跳转链，把登录 cookie 收进罐子 */
  async completeLogin(redirectUrl) {
    // request 传了 jar 会手动跟跳转并逐跳收 Set-Cookie
    const { trail, url: landing } = await request(redirectUrl, {
      referer: `${BASE}/`,
      jar: this.jar,
      retries: 1,
      timeoutMs: 30_000,
    });
    await this.save();
    const st = await this.checkLogin();
    return { ...st, trail, landing };
  }

  // ── 登录真值 + st ─────────────────────────────────────
  async fetchConfig({ force = false } = {}) {
    if (!force && this.config.login && Date.now() - this.config.ts < this.stTtlMs) {
      return this.config;
    }
    const { text, res } = await request(`${BASE}/api/config`, {
      headers: this.headers(),
      referer: `${BASE}/`,
      jar: this.jar,
      bucket: 'config',
      ratePerMin: 60,
    });
    this.jar.absorb(res);
    const data = JSON.parse(text);
    const d = data.data ?? {};
    this.config = {
      login: !!d.login,
      st: d.st ?? '',
      uid: Number(d.uid ?? 0),
      ts: Date.now(),
    };
    return this.config;
  }

  async checkLogin() {
    const c = await this.fetchConfig({ force: true });
    return c.login ? { ok: true, uid: c.uid } : { ok: false, uid: 0 };
  }

  /** 写操作用：st 同时进 query 和 x-xsrf-token 头 */
  async requireSt() {
    const c = await this.fetchConfig();
    if (!c.login) {
      throw new HttpError('未登录：需要一个已扫码登录的 cookie 才能执行写操作');
    }
    if (!c.st) throw new HttpError('/api/config 返回 login=true 但没有 st');
    return c.st;
  }
}
