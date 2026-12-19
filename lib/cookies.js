// Cookie 罐：收、存、带。
// 只收 weibo 域名下的；持久化成 JSON，方便下次免扫码。

import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname } from 'node:path';

export class CookieJar {
  constructor(initial = {}) {
    /** @type {Record<string,string>} */
    this.map = { ...initial };
  }

  /**
   * 从 fetch Response 里吸收 Set-Cookie。
   * @param {Response} res
   */
  absorb(res) {
    const list = res.headers.getSetCookie?.() ?? [];
    for (const raw of list) {
      const [pair, ...attrs] = raw.split(';');
      const eq = pair.indexOf('=');
      if (eq <= 0) continue;
      const name = pair.slice(0, eq).trim();
      const value = pair.slice(eq + 1).trim();
      // 服务端用空值/expired 删 cookie，这里跟着删
      const expired = attrs.some((a) => /^\s*max-age\s*=\s*0\s*$/i.test(a));
      if (expired) delete this.map[name];
      else if (value !== '') this.map[name] = value;
    }
    return this;
  }

  merge(obj) {
    Object.assign(this.map, obj);
    return this;
  }

  header() {
    return Object.entries(this.map)
      .map(([k, v]) => `${k}=${v}`)
      .join('; ');
  }

  get(name) {
    return this.map[name];
  }

  get size() {
    return Object.keys(this.map).length;
  }

  async save(path) {
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, JSON.stringify(this.map, null, 2), 'utf8');
  }

  static async load(path) {
    try {
      const raw = await readFile(path, 'utf8');
      return new CookieJar(JSON.parse(raw));
    } catch (e) {
      if (e.code === 'ENOENT') return new CookieJar();
      throw e;
    }
  }
}
