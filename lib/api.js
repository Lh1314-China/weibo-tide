// 微博接口层：每个函数 = 一个真实接口，参数名照服务端，返回值标准化。
// 红线：失败一律抛错并带服务端原文；不把 ok=0 当成功。

import { getJson, request, HttpError } from './http.js';
import { BASE } from './auth.js';
import { readFile } from 'node:fs/promises';
import { basename } from 'node:path';
import { currentRisk, detectRisk, tripRisk } from './risk.js';

const READ = { bucket: 'read', ratePerMin: 30 };
const WRITE = { bucket: 'write', ratePerMin: 6 };

/** 微博正文里带着 HTML 标签，统一洗掉 */
export function cleanText(html = '') {
  return String(html)
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function assertOk(j, what) {
  if (j?.ok === undefined) {
    // 裸 JSON 接口（如 statuses/show）没有 ok 字段
    if (j && typeof j === 'object' && j.mid) return j;
    throw new HttpError(`${what} 返回结构异常`, { body: JSON.stringify(j).slice(0, 200) });
  }
  if (j.ok !== 1) {
    throw new HttpError(`${what} 失败：${j.msg ?? j.error ?? 'ok=' + j.ok}`, {
      body: JSON.stringify(j).slice(0, 200),
    });
  }
  return j;
}

function shapePost(m) {
  if (!m) return null;
  const retweeted = m.retweeted_status
    ? {
        id: m.retweeted_status.id,
        mid: m.retweeted_status.mid,
        text: cleanText(m.retweeted_status.text),
        user: m.retweeted_status.user?.screen_name,
      }
    : null;
  return {
    id: String(m.id ?? ''),
    mid: String(m.mid ?? ''),
    text: cleanText(m.text),
    createdAt: m.created_at ?? '',
    source: cleanText(m.source ?? ''),
    user: {
      id: String(m.user?.id ?? ''),
      name: m.user?.screen_name ?? '',
      followers: m.user?.followers_count ?? 0,
    },
    stats: {
      reposts: m.reposts_count ?? 0,
      comments: m.comments_count ?? 0,
      likes: m.attitudes_count ?? 0,
    },
    picCount: (m.pic_ids ?? []).length || (m.pics ?? []).length,
    pics: (m.pics ?? [])
      .map((x) => x?.url || x?.pic_big?.url || x?.large?.url || '')
      .filter((u) => typeof u === 'string' && u.trim()),
    retweeted,
    favorited: !!m.favorited,
    isLongText: !!m.isLongText,
  };
}

function fmtLocalTime(iso) {
  const d = new Date(String(iso ?? ''));
  if (Number.isNaN(d.getTime())) return String(iso ?? '');
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

export class WeiboApi {
  /**
   * @param {import('./auth.js').Auth} auth
   * @param {{dataDir?:string, cooldownMinutes?:number, riskSettings?:Function}} [opts]
   */
  constructor(auth, opts = {}) {
    this.auth = auth;
    this.HOT_CID = '106003type=25&t=3&disable_hot=1&filter_type=realtimehot';
    this.HOME_CID = '102803';
    /** 风控状态目录（可选；为空时跳过熔断检查，旧调用完全兼容） */
    this.dataDir = String(opts?.dataDir ?? '').trim();
    const cm = Number(opts?.cooldownMinutes);
    this.cooldownMinutes = Number.isFinite(cm) && cm > 0 ? Math.min(1440, Math.max(1, Math.floor(cm))) : 30;
    /** 可选回调：返回最新 settings（读 riskCooldownMinutes） */
    this.riskSettings = typeof opts?.riskSettings === 'function' ? opts.riskSettings : null;
  }

  /** 当前风控冷却状态（无 dataDir 视为未冷却） */
  riskNow() {
    if (!this.dataDir) return { cooling: false };
    return currentRisk(this.dataDir);
  }

  /** 写操作前检查：冷却中直接抛错，不发网络请求 */
  async guardWrite() {
    if (!this.dataDir) return;
    const r = this.riskNow();
    if (r.cooling) {
      throw new HttpError(`风控冷却中：${r.reason || '触发风控'}（至 ${fmtLocalTime(r.until)}）`);
    }
  }

  async _cooldownMinutes() {
    if (this.riskSettings) {
      try {
        const st = await this.riskSettings();
        const n = Number(st?.riskCooldownMinutes);
        if (Number.isFinite(n) && n > 0) return Math.min(1440, Math.max(1, Math.floor(n)));
      } catch {
        /* 读设置失败就用默认分钟数 */
      }
    }
    return this.cooldownMinutes;
  }

  /** 捕获写操作异常：命中风控就触发熔断（原错误仍向上抛） */
  async recordRisk(e, source) {
    if (!this.dataDir) return;
    const hit = detectRisk({ status: e?.status, message: e?.message, body: e?.body });
    if (!hit) return;
    const cur = this.riskNow();
    if (cur.cooling && cur.reason === hit) return;
    const minutes = await this._cooldownMinutes();
    try {
      tripRisk(this.dataDir, { reason: hit, source: String(source ?? ''), minutes });
      if (e && typeof e === 'object') e.riskTripped = true;
    } catch (err) {
      console.warn('[weibo-tide] 写风控状态失败：' + String(err?.message ?? err));
    }
  }

  async _write(name, fn) {
    await this.guardWrite();
    try {
      return await fn();
    } catch (e) {
      await this.recordRisk(e, name);
      throw e;
    }
  }

  // ── 读 ────────────────────────────────────────────────

  /** 热搜榜 —— 注意条目字段是 desc；老版本才有 word */
  async hotSearch() {
    const j = await getJson(`${BASE}/api/container/getIndex`, {
      params: { containerid: this.HOT_CID },
      headers: this.auth.headers(),
      ...READ,
    });
    assertOk(j, '热搜');
    const items = (j.data?.cards ?? [])
      .flatMap((c) => c.card_group ?? [])
      .filter((g) => g.word || g.desc)
      .map((g, i) => ({
        rank: i + 1,
        word: g.word ?? g.desc,
        note: g.word ? (g.desc ?? '') : '',
        scheme: g.scheme ?? '',
      }));
    return items;
  }

  /** 热门微博流 */
  async hotFeed({ page = 0 } = {}) {
    const j = await getJson(`${BASE}/api/container/getIndex`, {
      params: { containerid: this.HOME_CID, since_id: page || undefined },
      headers: this.auth.headers(),
      ...READ,
    });
    assertOk(j, '热门流');
    return (j.data?.cards ?? []).filter((c) => c.mblog).map((c) => shapePost(c.mblog));
  }

  /**
   * 搜索微博。
   * 关键：必须带 page_type=searchall，否则只返回聚合卡片（没有 mblog）。
   * 微博藏在 cards[].card_group[] 里，要递归挖。
   * @param {string} q
   * @param {{page?:number, sort?:'default'|'realtime'}} opts
   */
  async search(q, { page = 1, sort = 'default' } = {}) {
    const kw = String(q ?? '').trim();
    if (!kw) throw new HttpError('搜索词为空');
    const cid =
      sort === 'realtime'
        ? `100103type=1&t=1&q=${encodeURIComponent(kw)}`
        : `100103type=1&q=${encodeURIComponent(kw)}`;
    const j = await getJson(`${BASE}/api/container/getIndex`, {
      params: { containerid: cid, page_type: 'searchall', page },
      headers: this.auth.headers(),
      ...READ,
    });
    assertOk(j, '搜索');
    const posts = [];
    const seen = new Set();
    const walk = (list) => {
      for (const c of list || []) {
        if (c.mblog) {
          const p = shapePost(c.mblog);
          if (p.mid && !seen.has(p.mid)) {
            seen.add(p.mid);
            posts.push(p);
          }
        }
        if (Array.isArray(c.card_group)) walk(c.card_group);
      }
    };
    walk(j.data?.cards || []);
    return posts;
  }

  /** 单条微博详情（JSON，不碰 HTML）。长文会自动补全全文 */
  async status(mid) {
    const j = await getJson(`${BASE}/api/statuses/show`, {
      params: { id: mid },
      headers: this.auth.headers(),
      ...READ,
    });
    if (j?.error || j?.errno) {
      throw new HttpError(`微博 ${mid} 读不到：${j.error ?? j.errno}`);
    }

    // show 只给摘要（长文会被截到一百多字），全文在 /statuses/extend
    let extendError = null;
    if (j.isLongText) {
      try {
        const e = await getJson(`${BASE}/statuses/extend`, {
          params: { id: mid },
          headers: this.auth.headers(),
          ...READ,
        });
        if (e?.ok === 1 && typeof e.data?.longTextContent === 'string' && e.data.longTextContent) {
          j.text = e.data.longTextContent;
        } else {
          extendError = `extend ok=${e?.ok ?? '?'}，没拿到 longTextContent`;
        }
      } catch (err) {
        extendError = String(err?.message ?? err);
      }
    }

    const p = shapePost(j);
    if (extendError) p.extendError = extendError;
    return p;
  }

  /** 评论（按热度翻页） */
  async comments(mid, { count = 20, maxId = 0, maxIdType = 0 } = {}) {
    const j = await getJson(`${BASE}/comments/hotflow`, {
      params: { id: mid, mid, max_id: maxId, max_id_type: maxIdType },
      headers: this.auth.headers(),
      ...READ,
    });
    // 微博对「还没有人评论」的帖子返回 ok:0 + msg「还没有人评论哦~快来抢沙发！」——
    // 这是空评论，不是接口失败（2026-12-19 实测：守护扫自己零评论的微博会因此 500）
    if (j && j.ok !== 1 && /还没有人评论|快来抢沙发/.test(String(j.msg ?? j.error ?? ''))) {
      return { total: 0, maxId: 0, maxIdType: 0, items: [] };
    }
    assertOk(j, '评论');
    const d = j.data ?? {};
    return {
      total: d.total_number ?? 0,
      maxId: d.max_id ?? 0,
      maxIdType: d.max_id_type ?? 0,
      items: (d.data ?? []).slice(0, count).map((c) => ({
        id: String(c.id ?? ''),
        text: cleanText(c.text),
        user: c.user?.screen_name ?? '',
        uid: String(c.user?.id ?? ''),
        likes: c.like_counts ?? 0,
        createdAt: c.created_at ?? '',
      })),
    };
  }

  /** 用户资料（100505 容器）+ 最近微博（107603 容器） */
  async user(uid, { page = 1 } = {}) {
    // 资料容器是 100505{uid}；注意 /profile/info 这条老路已经 403 了
    const j = await getJson(`${BASE}/api/container/getIndex`, {
      params: { type: 'uid', value: uid, containerid: `100505${uid}` },
      headers: this.auth.headers(),
      ...READ,
    });
    assertOk(j, '用户资料');
    const u = j.data?.userInfo ?? {};

    // 最近微博单独取；拿不到要显式记下来，不静默当空
    let recent = [];
    let recentError = null;
    try {
      const t = await getJson(`${BASE}/api/container/getIndex`, {
        params: { type: 'uid', value: uid, containerid: `107603${uid}`, page },
        headers: this.auth.headers(),
        ...READ,
      });
      if (t?.ok === 1) {
        recent = (t.data?.cards ?? []).filter((c) => c.mblog).map((c) => shapePost(c.mblog));
      } else {
        recentError = `getIndex ok=${t?.ok}`;
      }
    } catch (e) {
      recentError = e.message;
    }

    return {
      id: String(u.id ?? uid),
      name: u.screen_name ?? '',
      // 微博这些计数有时是字符串，统一转成数字，别让工具返回 "1"
      followers: Number(u.followers_count ?? 0),
      following: Number(u.follow_count ?? 0),
      posts: Number(u.statuses_count ?? 0),
      bio: cleanText(u.description ?? ''),
      recent,
      ...(recentError ? { recentError } : {}),
    };
  }

  // ── 写 ────────────────────────────────────────────────

  /** 点赞。需要登录 + st */
  async like(mid) {
    return this._write('like', async () => {
      const st = await this.auth.requireSt();
      const j = await getJson(`${BASE}/api/attitudes/create`, {
        method: 'POST',
        params: { id: mid, attitude: 'heart', st },
        headers: this.auth.headers({ 'x-xsrf-token': st }),
        ...WRITE,
      });
      assertOk(j, '点赞');
      return { ok: true, mid, result: j };
    });
  }

  /**
   * 取消点赞（attitudes/destroy）。
   * ⚠️ 线上未实测：路径按微博接口惯例写的，第一次用请先拿一条自己点的试。
   */
  async unlike(mid) {
    return this._write('unlike', async () => {
      const st = await this.auth.requireSt();
      const j = await getJson(`${BASE}/api/attitudes/destroy`, {
        method: 'POST',
        params: { id: mid, attitude: 'heart', st },
        headers: this.auth.headers({ 'x-xsrf-token': st }),
        ...WRITE,
      });
      assertOk(j, '取消点赞');
      return { ok: true, mid };
    });
  }

  /** 收藏一条微博（2026-12-19 实测：POST /api/statuses/createfav {id, st}） */
  async favorite(mid) {
    return this._write('favorite', async () => {
      const st = await this.auth.requireSt();
      const j = await getJson(`${BASE}/api/statuses/createfav`, {
        method: 'POST',
        params: { id: mid, st },
        headers: this.auth.headers({ 'x-xsrf-token': st }),
        ...WRITE,
      });
      assertOk(j, '收藏');
      return { ok: true, mid: String(mid), favorited: true };
    });
  }

  /** 取消收藏（POST /api/statuses/destroyfav {id, st}） */
  async unfavorite(mid) {
    return this._write('unfavorite', async () => {
      const st = await this.auth.requireSt();
      const j = await getJson(`${BASE}/api/statuses/destroyfav`, {
        method: 'POST',
        params: { id: mid, st },
        headers: this.auth.headers({ 'x-xsrf-token': st }),
        ...WRITE,
      });
      assertOk(j, '取消收藏');
      return { ok: true, mid: String(mid), favorited: false };
    });
  }

  /**
   * 复核一条楼中楼回复是否出现在评论列表里（读操作）。
   * GET /comments/hotFlowChild?cid=<一级评论id>&max_id=0&max_id_type=0
   * 匹配 replyId，否则按清洗后的 text 包含/等于匹配；都没给是参数错误。
   */
  async verifyReply({ mid, commentId, replyId, text } = {}) {
    const cid = String(commentId ?? '').trim();
    const wantId = String(replyId ?? '').trim();
    const wantText = cleanText(text ?? '').trim();
    if (!cid) throw new HttpError('复核缺少 commentId');
    if (!wantId && !wantText) throw new HttpError('复核需要 replyId 或 text');
    const j = await getJson(`${BASE}/comments/hotFlowChild`, {
      params: { cid, max_id: 0, max_id_type: 0 },
      headers: this.auth.headers(),
      ...READ,
    });
    if (!j || j.ok !== 1) {
      const msg = String(j?.msg ?? j?.error ?? '');
      // 空评论列表：不是协议错误，按「未查到」返回
      if (/还没有人评论|快来抢沙发|没有更多评论|暂无评论|no comment/i.test(msg)) {
        return { ok: true, found: false, replyId: '', checked: 0 };
      }
      throw new HttpError(`复核回复失败：${msg || 'ok=' + j?.ok}`, {
        status: undefined,
        body: JSON.stringify(j ?? {}).slice(0, 200),
      });
    }
    // 实测（2026-12-19）：hotFlowChild 成功响应是 { ok:1, data:[...] }（数组直接挂在 data 下）；
    // 兼容旧猜想/其它版本可能出现的 data.data 嵌套形状。
    const rawData = j.data;
    const list = Array.isArray(rawData)
      ? rawData
      : Array.isArray(rawData?.data)
        ? rawData.data
        : Array.isArray(rawData?.data?.data)
          ? rawData.data.data
          : [];
    const children = list.slice(0, 50);
    let hit = null;
    if (wantId) {
      hit = children.find((c) => String(c?.id ?? '') === wantId) || null;
    } else {
      hit =
        children.find((c) => {
          const ct = cleanText(c?.text ?? '').trim();
          return ct && (ct === wantText || ct.includes(wantText));
        }) || null;
    }
    return {
      ok: true,
      found: Boolean(hit),
      replyId: hit ? String(hit.id ?? '') : '',
      checked: children.length,
    };
  }

  /**
   * 发一条微博。
   * ⚠️ 正文必须走 form body：拼进 query 会 HTTP 414（URI 太长，800 字就爆）。
   * @param {{content:string, visible?:number, picId?:string}} p
   */
  async post({ content, visible = 0, picId }) {
    if (!String(content ?? '').trim() && !picId) throw new HttpError('发博内容为空');
    return this._write('post', async () => {
      const st = await this.auth.requireSt();
      const form = new URLSearchParams();
      form.set('content', String(content ?? ''));
      form.set('visible', String(visible));
      form.set('st', st);
      if (picId) form.set('picId', String(picId));

      const res = await fetch(`${BASE}/api/statuses/update`, {
        method: 'POST',
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
          Referer: `${BASE}/`,
          Cookie: this.auth.jar.header(),
          'x-xsrf-token': st,
          'content-type': 'application/x-www-form-urlencoded',
        },
        body: form.toString(),
      });
      const text = await res.text();
      if (!res.ok) {
        throw new HttpError(`发博失败 HTTP ${res.status}`, { status: res.status, body: text.slice(0, 200) });
      }
      const j = JSON.parse(text);
      assertOk(j, '发博');
      return shapePost(j.data);
    });
  }

  /**
   * 评论一条微博。
   * @param {{mid:string, text:string, reply?:string|number}} p
   *   reply 传楼中楼的评论 id，就是回复那条评论
   */
  async comment({ mid, text, reply, picId }) {
    if (!String(text ?? '').trim() && !picId) throw new HttpError('评论内容为空');
    return this._write(reply ? 'reply' : 'comment', async () => {
      const st = await this.auth.requireSt();
      let j;
      if (reply) {
        // ⚠️ 回复评论（楼中楼）走 /api/comments/reply，被回复评论 id 的参数名是 cid。
        // 2026-12-19 从微博 H5 composer 源码核实：api/comments/reply {content, mid, cid}。
        // 此前用 comments/create + reply=… 只会发成新楼（不是回复，对方收不到通知）——实测踩过。
        const params = { mid, cid: String(reply), content: text, st };
        if (picId) params.picId = picId;
        j = await getJson(`${BASE}/api/comments/reply`, {
          method: 'POST',
          params,
          headers: this.auth.headers({ 'x-xsrf-token': st }),
          ...WRITE,
        });
        assertOk(j, '回复评论');
      } else {
        // 注意：评论正文的参数名是 content（不是 comment），id 和 mid 都要带
        const params = { id: mid, mid, content: text, st };
        if (picId) params.picId = picId;
        j = await getJson(`${BASE}/api/comments/create`, {
          method: 'POST',
          params,
          headers: this.auth.headers({ 'x-xsrf-token': st }),
          ...WRITE,
        });
        assertOk(j, '评论');
      }
      return {
        id: String(j.data?.id ?? ''),
        text: cleanText(j.data?.text ?? text),
        user: j.data?.user?.screen_name ?? '',
        createdAt: j.data?.created_at ?? '',
      };
    });
  }

  /** 转发一条微博（content 为空就是纯转发） */
  async repost({ mid, content = '', dualPost = false }) {
    return this._write('repost', async () => {
      const st = await this.auth.requireSt();
      const j = await getJson(`${BASE}/api/statuses/repost`, {
        method: 'POST',
        params: { id: mid, mid, content, st, dualPost: dualPost ? 1 : 0 },
        headers: this.auth.headers({ 'x-xsrf-token': st }),
        ...WRITE,
      });
      assertOk(j, '转发');
      return shapePost(j.data);
    });
  }

  /** 删自己发的一条微博 */
  async del(mid) {
    return this._write('del', async () => {
      const st = await this.auth.requireSt();
      const j = await getJson(`${BASE}/profile/delMyblog`, {
        method: 'POST',
        params: { mid, st },
        headers: this.auth.headers({ 'x-xsrf-token': st }),
        ...WRITE,
      });
      assertOk(j, '删博');
      return { ok: true, mid };
    });
  }

  // ── 图片 ──────────────────────────────────────────────

  /**
   * 上传一张图，返回 pic_id。给发博/评论用。
   * 注意：multipart 不能手写 content-type，boundary 交给 fetch。
   */
  async uploadPicture(path) {
    return this._write('uploadPicture', async () => {
      const st = await this.auth.requireSt();
      const buf = await readFile(path);
      const form = new FormData();
      form.append('pic', new Blob([buf], { type: 'image/jpeg' }), basename(path));
      form.append('type', 'json');
      form.append('st', st);

      const res = await fetch(`${BASE}/api/statuses/uploadPic`, {
        method: 'POST',
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
          Referer: `${BASE}/`,
          Cookie: this.auth.jar.header(),
          'x-xsrf-token': st,
        },
        body: form,
      });
      const text = await res.text();
      if (!res.ok) {
        throw new HttpError(`上传失败 HTTP ${res.status}`, {
          status: res.status,
          body: text.slice(0, 200),
        });
      }
      const j = JSON.parse(text);
      const picId = j?.pic_id ?? j?.data?.pic_id;
      if (!picId) {
        throw new HttpError(`上传没拿到 pic_id：${j?.msg ?? j?.error ?? JSON.stringify(j).slice(0, 120)}`, {
          body: text.slice(0, 200),
        });
      }
      return String(picId);
    });
  }

  // ── 私信 ──────────────────────────────────────────────

  /** 私信会话列表：谁最近来找过我 */
  async dmThreads({ page = 1 } = {}) {
    const j = await getJson(`${BASE}/message/msglist`, {
      params: { page },
      headers: this.auth.headers(),
      ...READ,
    });
    assertOk(j, '私信列表');
    const arr = Array.isArray(j.data) ? j.data : [];
    // 注意结构：{ user:{id,screen_name}, text, created_at, unread, scheme }
    return arr.map((c) => ({
      uid: String(c.user?.id ?? ''),
      name: c.user?.screen_name ?? '',
      lastText: cleanText(c.text ?? ''),
      lastAt: c.created_at ?? '',
      unread: Number(c.unread ?? 0),
      scheme: c.scheme ?? '',
    }));
  }

  /**
   * 和某个 uid 的私信内容。
   * ⚠️ 这个接口返回的是历史消息；刚发出去的那条可能还没进这里，
   *    要确认最新一句请用 dmThreads 的 lastText。
   */
  async dmInbox(uid, { sinceId = 0, count = 20 } = {}) {
    const cfg = await this.auth.fetchConfig();
    const j = await getJson(`${BASE}/api/chat/list`, {
      params: { count, uid, since_id: sinceId, is_continuous: 0 },
      headers: this.auth.headers(),
      ...READ,
    });
    assertOk(j, '私信内容');
    const d = j.data ?? {};
    const msgs = Array.isArray(d.msgs) ? d.msgs : [];
    const myUid = String(cfg?.uid ?? '');
    return {
      uid: String(d.user?.id ?? uid),
      name: d.user?.screen_name ?? '',
      total: d.total_number ?? msgs.length,
      messages: msgs.map((m) => ({
        id: String(m.id ?? ''),
        text: cleanText(m.text ?? ''),
        mine: !!myUid && String(m.sender_id ?? '') === myUid,
        from: m.sender_screen_name ?? '',
        recipient: m.recipient_screen_name ?? '',
        createdAt: m.created_at ?? '',
      })),
    };
  }

  /** 私信传图，返回 fids */
  async dmUpload(uid, path) {
    return this._write('dmUpload', async () => {
      const st = await this.auth.requireSt();
      const buf = await readFile(path);
      const form = new FormData();
      form.append('file', new Blob([buf], { type: 'image/jpeg' }), basename(path));
      form.append('tuid', String(uid));
      form.append('st', st);
      const res = await fetch(`${BASE}/api/chat/upload`, {
        method: 'POST',
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
          Referer: `${BASE}/`,
          Cookie: this.auth.jar.header(),
          'x-xsrf-token': st,
        },
        body: form,
      });
      const text = await res.text();
      if (!res.ok) {
        throw new HttpError(`私信传图失败 HTTP ${res.status}`, {
          status: res.status,
          body: text.slice(0, 200),
        });
      }
      const j = JSON.parse(text);
      const fids = j?.data?.fids;
      if (!fids) throw new HttpError(`私信传图没拿到 fids：${j?.msg ?? ''}`, { body: text.slice(0, 200) });
      return String(fids);
    });
  }

  /** 发私信。可以带一张图（file 或 pic 别名都认）。 */
  async dmSend({ uid, text, file, pic }) {
    return this._write('dmSend', async () => {
      const st = await this.auth.requireSt();
      const picPath = file || pic;
      const params = { uid: String(uid), content: String(text ?? ''), st };
      if (picPath) {
        const fids = await this.dmUpload(uid, picPath);
        params.content = '';
        params.media_type = 1;
        params.fids = fids;
      }
      if (!params.content && !params.fids) throw new HttpError('私信内容为空');
      const j = await getJson(`${BASE}/api/chat/send`, {
        method: 'POST',
        params,
        headers: this.auth.headers({ 'x-xsrf-token': st }),
        ...WRITE,
      });
      assertOk(j, '发私信');
      return { ok: true, uid: String(uid) };
    });
  }

  // ── 关注关系 ──────────────────────────────────────────

  /** action: 'follow' 或 'unfollow' */
  async follow(uid, action = 'follow') {
    return this._write(action === 'unfollow' ? 'unfollow' : 'follow', async () => {
      const st = await this.auth.requireSt();
      // 注意：取关路径是 destory（新浪自己拼错了），写 destroy 会 404
      const path = action === 'unfollow' ? 'friendships/destory' : 'friendships/create';
      const j = await getJson(`${BASE}/api/${path}`, {
        method: 'POST',
        params: { uid: String(uid), st },
        headers: this.auth.headers({ 'x-xsrf-token': st }),
        ...WRITE,
      });
      assertOk(j, action === 'unfollow' ? '取关' : '关注');
      return { ok: true, uid: String(uid), action };
    });
  }
}

export { shapePost };
