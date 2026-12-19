/**
 * weibo-tide —— 微博潮
 * ============================================================================
 * 把微博 H5 接口注册成 DSH 工具：看热搜、读微博、评论、私信、巡检与评论区守护。
 *
 * 设计红线：
 *   ① 懒加载：插件激活时不发任何网络请求，第一次调工具才读 cookie。
 *   ② 失败要说出来：接口失败一律抛出并带服务端原文，不返回空数组冒充成功。
 *   ③ 输出有界：列表默认截断并标明总数，详情不带原始 JSON。
 * ============================================================================
 */
import { join, dirname, isAbsolute } from 'node:path'
import { fileURLToPath } from 'node:url'
import { readFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'

import { Auth } from './lib/auth.js'
import { WeiboApi } from './lib/api.js'
import { loadSettings, saveSettings, normalize, SESSION_ID_RE } from './lib/settings.js'
import { loadPatrolState, runPatrol } from './lib/patrol.js'
import { readHistory, readMemory, backfillFromMemory } from './lib/history.js'
import { dayKey, readDiary, readSay, readArchive, listArchiveMonths } from './lib/diary.js'
import { likeState, recordLike, recordUndo, favState, recordFav, recordFavUndo } from './lib/likes.js'
import { runGuard, loadGuardState, saveGuardState, readGuardLog, appendGuardLog } from './lib/guard.js'
import { createLocks } from './lib/lock.js'
import { testModel, keyStatus, routeStatus, setModelKey, clearModelKey, bindUnboundModelKey } from './lib/model.js'
import { currentRisk, clearRisk } from './lib/risk.js'
import { readRunLog } from './lib/runlog.js'
import { startLogin, pollLogin } from './lib/login.js'
import {
  inQuietHours,
  pollInbox,
  buildWakeText,
  readPending,
  markDelivered,
  canWake,
  readWakeState,
  saveWakeState,
  recordWake,
  appendWakeLog,
} from './lib/inbox.js'

export const inject = ['tools']

/** 包根目录（不用 URL().pathname —— 中文路径会被百分号编码） */
const PKG_DIR = dirname(fileURLToPath(import.meta.url))

/** 输出渲染：统一成一段文本，模型和人看同一份 */
const textOutput = {
  schema: { type: 'object', properties: {}, additionalProperties: true },
  render: (_args, value) => [
    {
      type: 'text',
      text: typeof value === 'string' ? value : JSON.stringify(value, null, 2),
    },
  ],
}

/**
 * 数据目录解析：
 *   ① config.dataDir 显式指定 → 直接用；
 *   ② 旧版兼容：包目录下已有 data/（旧版本默认位置）且新的家目录还不存在时沿用旧目录，数据不丢；
 *   ③ 默认：$DSH_HOME/weibo-tide（DSH_HOME 未设则 ~/.dsh/weibo-tide）——
 *      放在用户目录而不是 npm 包目录里，升级/重装插件不会把 cookie、设置、密钥冲掉。
 */
function defaultDataDir() {
  const envHome = String(process.env.DSH_HOME ?? '').trim()
  const dshHome = envHome && isAbsolute(envHome) ? envHome : join(homedir(), '.dsh')
  return join(dshHome, 'weibo-tide')
}
function dataDirOf(config) {
  const raw = String(config?.dataDir ?? '').trim()
  if (raw) return raw
  const homeDir = defaultDataDir()
  const legacy = join(PKG_DIR, 'data')
  try {
    if (!existsSync(homeDir) && existsSync(legacy)) return legacy
  } catch {
    /* 探测失败就按新默认走 */
  }
  return homeDir
}

/** 懒加载的登录态 + 接口实例 */
let apiPromise = null

/**
 * 取接口实例。
 * ⚠️ 2026-12-18 实测：进程启动时读进内存的 cookie 罐不会自己变——扫码登录成功后
 *    cookie 文件已经换成新会话，但工具仍报 login:false，非得重启 DSH 才行。
 *    所以每次取用前都从磁盘重读一遍 cookie（~600B，很便宜），
 *    只有内容真的变了才替换 jar 并清掉 /api/config 缓存，扫码后不用再重启。
 */
function getApi(config) {
  if (!apiPromise) {
    apiPromise = (async () => {
      const auth = new Auth({ cookiePath: join(dataDirOf(config), 'weibo-cookies.json') })
      await auth.load()
      return new WeiboApi(auth, {
        dataDir: dataDirOf(config),
        riskSettings: async () => await loadSettings(dataDirOf(config)),
      })
    })()
    // 加载失败要让下一次重试，不能把失败缓存成永久状态
    apiPromise.catch(() => {
      apiPromise = null
    })
  }
  return apiPromise.then(async (api) => {
    try {
      const fresh = new Auth({ cookiePath: join(dataDirOf(config), 'weibo-cookies.json') })
      await fresh.load()
      const oldHeader = typeof api.auth.jar?.header === 'function' ? api.auth.jar.header() : ''
      const newHeader = typeof fresh.jar?.header === 'function' ? fresh.jar.header() : ''
      if (fresh.jar && fresh.jar.size > 0 && newHeader !== oldHeader) {
        api.auth.jar = fresh.jar
        // 换了 cookie，旧会话的 login/uid/st 缓存作废，下次现取
        api.auth.config = { login: false, st: '', uid: 0, ts: 0 }
      }
    } catch (e) {
      console.warn('[weibo-tide] 重读 cookie 失败（沿用内存里的旧 jar）：' + (e?.message ?? e))
    }
    return api
  })
}

/** 把微博那条长正文压成一行，工具输出里别铺满屏幕 */
const oneLine = (s, n = 120) => String(s ?? '').replace(/\s+/g, ' ').slice(0, n)

export function apply(ctx, config) {
  if (!ctx?.tools?.register) {
    // 没有 tools 服务就什么都不注册 —— 但要留一条明确日志，不静默
    console.warn('[weibo-tide] ctx.tools 不可用，工具未注册')
    return
  }

  const register = (spec) => {
    try {
      ctx.tools.register(spec)
      return true
    } catch (e) {
      console.warn(`[weibo-tide] 注册 ${spec.name} 失败：${e?.message ?? e}`)
      return false
    }
  }

  // ── 热搜 ────────────────────────────────────────────────
  register({
    name: 'weibo_hot',
    description:
      '微博实时热搜榜。返回排名、词条、备注。用于看当下大家在聊什么。不需要登录。',
    parameters: {
      limit: {
        type: 'number',
        description: '返回前几条，默认 20，最大 50。',
        default: 20,
      },
    },
    output: textOutput,
    async execute(args) {
      const api = await getApi(config)
      const n = Math.min(Math.max(Number(args?.limit) || 20, 1), 50)
      const all = await api.hotSearch()
      if (all.length === 0) throw new Error('热搜返回 0 条（接口结构可能变了）')
      return {
        total: all.length,
        shown: Math.min(n, all.length),
        items: all.slice(0, n).map((h) => ({ rank: h.rank, word: h.word, note: h.note })),
      }
    },
  })

  // ── 热门流 ──────────────────────────────────────────────
  register({
    name: 'weibo_feed',
    description:
      '微博热门流（不依赖关注关系）。返回作者、正文摘要、转评赞数、mid。mid 可以喂给 weibo_detail / weibo_comments / weibo_like。',
    parameters: {
      limit: {
        type: 'number',
        description: '返回前几条，默认 8，最大 30。',
        default: 8,
      },
    },
    output: textOutput,
    async execute(args) {
      const api = await getApi(config)
      const n = Math.min(Math.max(Number(args?.limit) || 8, 1), 30)
      const posts = await api.hotFeed()
      if (posts.length === 0) throw new Error('热门流返回 0 条')
      return {
        total: posts.length,
        shown: Math.min(n, posts.length),
        items: posts.slice(0, n).map((p) => ({
          mid: p.mid,
          author: p.user.name,
          text: oneLine(p.text),
          reposts: p.stats.reposts,
          comments: p.stats.comments,
          likes: p.stats.likes,
        })),
      }
    },
  })

  // ── 单条详情 ────────────────────────────────────────────
  register({
    name: 'weibo_detail',
    description: '读单条微博的完整正文与互动数。mid 从 weibo_feed / weibo_comments 拿。',
    parameters: {
      mid: { type: 'string', description: '微博 mid（纯数字串）', required: true },
    },
    output: textOutput,
    async execute(args) {
      const mid = String(args?.mid ?? '').trim()
      if (!mid) throw new Error('缺 mid')
      const api = await getApi(config)
      const p = await api.status(mid)
      return {
        mid: p.mid,
        author: p.user.name,
        createdAt: p.createdAt,
        text: p.text,
        reposts: p.stats.reposts,
        comments: p.stats.comments,
        likes: p.stats.likes,
        pics: p.picCount,
        retweeted: p.retweeted,
        ...(p.extendError ? { extendError: p.extendError } : {}),
      }
    },
  })

  // ── 评论 ────────────────────────────────────────────────
  register({
    name: 'weibo_comments',
    description: '读一条微博的评论（按热度）。返回作者、正文、点赞数、评论 id。',
    parameters: {
      mid: { type: 'string', description: '微博 mid', required: true },
      limit: { type: 'number', description: '返回前几条，默认 10，最大 50。', default: 10 },
    },
    output: textOutput,
    async execute(args) {
      const mid = String(args?.mid ?? '').trim()
      if (!mid) throw new Error('缺 mid')
      const api = await getApi(config)
      const r = await api.comments(mid, { count: Math.min(Math.max(Number(args?.limit) || 10, 1), 50) })
      // 无损 JSON：maxId 为 0 时不能塞 undefined 进来
      const out = {
        total: r.total,
        shown: r.items.length,
        items: r.items.map((c) => ({
          id: c.id,
          user: c.user,
          text: oneLine(c.text, 160),
          likes: c.likes,
        })),
      }
      if (r.maxId) out.nextMaxId = r.maxId
      return out
    },
  })

  // ── 用户 ────────────────────────────────────────────────
  register({
    name: 'weibo_user',
    description: '读一个用户的资料和最近微博。不给 uid 就读当前登录账号。',
    parameters: {
      uid: { type: 'string', description: '用户 uid；不填 = 当前登录账号。' },
      limit: { type: 'number', description: '最近微博返回几条，默认 5，最大 20。', default: 5 },
    },
    output: textOutput,
    async execute(args) {
      const api = await getApi(config)
      let uid = String(args?.uid ?? '').trim()
      if (!uid) {
        const cfg = await api.auth.fetchConfig()
        if (!cfg.login) throw new Error('未登录：先扫码，或者显式给一个 uid')
        uid = String(cfg.uid)
      }
      const u = await api.user(uid)
      const n = Math.min(Math.max(Number(args?.limit) || 5, 1), 20)
      return {
        uid: u.id,
        name: u.name,
        followers: u.followers,
        following: u.following,
        posts: u.posts,
        bio: u.bio,
        recent: u.recent.slice(0, n).map((p) => ({
          mid: p.mid,
          text: oneLine(p.text),
          likes: p.stats.likes,
        })),
        ...(u.recentError ? { recentError: u.recentError } : {}),
      }
    },
  })

  // ── 当前登录者 ──────────────────────────────────────────
  register({
    name: 'weibo_me',
    description: '看当前微博登录态：谁登录着、uid、st 是否可取。用来判断 cookie 还活着没。',
    parameters: {},
    output: textOutput,
    async execute() {
      const api = await getApi(config)
      const cfg = await api.auth.fetchConfig({ force: true })
      return {
        login: cfg.login,
        uid: cfg.uid || null,
        stPresent: Boolean(cfg.st),
        cookies: api.auth.jar.size,
      }
    },
  })

  // ── 点赞 ────────────────────────────────────────────────
  register({
    name: 'weibo_like',
    description:
      '给一条微博点赞。会真的点在那个账号上，重复点赞不会撤。需要已登录，未登录会直接报错。',
    parameters: {
      mid: { type: 'string', description: '微博 mid', required: true },
    },
    output: textOutput,
    async execute(args) {
      const mid = String(args?.mid ?? '').trim()
      if (!mid) throw new Error('缺 mid')
      const api = await getApi(config)
      const r = await api.like(mid)
      return { ok: r.ok, mid: r.mid }
    },
  })

  // ── 发博 ────────────────────────────────────────────────
  register({
    name: 'weibo_post',
    description:
      '发一条微博。真实发布，会出现在账号主页上。visible=1 是「仅自己可见」，拿来试接口最稳；默认 0 是公开。',
    parameters: {
      content: { type: 'string', description: '微博正文。', required: true },
      visible: {
        type: 'number',
        description: '可见范围：0 公开（默认）/ 1 仅自己可见 / 6 好友圈 / 10 仅粉丝。',
        default: 0,
      },
      pic: { type: 'string', description: '可选：本地图片路径，会自动上传并附上（单图）。' },
    },
    output: textOutput,
    async execute(args) {
      const content = String(args?.content ?? '')
      const picPath = String(args?.pic ?? '').trim()
      if (!content.trim() && !picPath) throw new Error('内容为空')
      const visible = Number(args?.visible ?? 0)
      const api = await getApi(config)
      let picId
      if (picPath) picId = await api.uploadPicture(picPath)
      const p = await api.post({ content, visible, picId })
      // 返回给宿主的必须是「无损 JSON」：undefined 会把它弄坏，所以只放存在的字段
      const out = { mid: p.mid, id: p.id, text: p.text, visible }
      if (picId) out.picId = picId
      return out
    },
  })

  // ── 评论 ────────────────────────────────────────────────
  register({
    name: 'weibo_comment',
    description:
      '在一条微博下发表评论。真实评论，公开可见。reply 传某条评论的 id 就是回复那条（楼中楼）。',
    parameters: {
      mid: { type: 'string', description: '要评论的微博 mid', required: true },
      text: { type: 'string', description: '评论正文', required: true },
      reply: { type: 'string', description: '可选：要回复的评论 id，填了就是楼中楼。' },
      pic: { type: 'string', description: '可选：本地图片路径，会自动上传并附上。' },
    },
    output: textOutput,
    async execute(args) {
      const mid = String(args?.mid ?? '').trim()
      const text = String(args?.text ?? '')
      const picPath = String(args?.pic ?? '').trim()
      if (!mid) throw new Error('缺 mid')
      if (!text.trim() && !picPath) throw new Error('评论内容为空')
      const api = await getApi(config)
      let picId
      if (picPath) picId = await api.uploadPicture(picPath)
      const c = await api.comment({ mid, text, reply: args?.reply, picId })
      const out = { id: c.id, user: c.user, text: c.text, createdAt: c.createdAt }
      if (picId) out.picId = picId
      return out
    },
  })

  // ── 转发 ────────────────────────────────────────────────
  register({
    name: 'weibo_repost',
    description: '转发一条微博。content 留空就是纯转发。真实转发，公开可见。',
    parameters: {
      mid: { type: 'string', description: '要转发的微博 mid', required: true },
      content: { type: 'string', description: '转发语，留空 = 纯转发。' },
      dualPost: { type: 'boolean', description: '是否同时作为评论发送，默认 false。' },
    },
    output: textOutput,
    async execute(args) {
      const mid = String(args?.mid ?? '').trim()
      if (!mid) throw new Error('缺 mid')
      const api = await getApi(config)
      const p = await api.repost({
        mid,
        content: String(args?.content ?? ''),
        dualPost: Boolean(args?.dualPost),
      })
      return { mid: p.mid, text: p.text }
    },
  })

  // ── 删博 ────────────────────────────────────────────────
  register({
    name: 'weibo_del',
    description: '删除自己发的一条微博。只对自己发的内容有效，删别人会失败。',
    parameters: {
      mid: { type: 'string', description: '要删的微博 mid', required: true },
    },
    output: textOutput,
    async execute(args) {
      const mid = String(args?.mid ?? '').trim()
      if (!mid) throw new Error('缺 mid')
      const api = await getApi(config)
      const r = await api.del(mid)
      return { ok: r.ok, mid: r.mid }
    },
  })

  // ── 搜索 ────────────────────────────────────────────────
  register({
    name: 'weibo_search',
    description:
      '搜微博内容。关键词、话题（传「#话题#」）、人名都行。返回作者、正文摘要、转评赞、mid。sort=realtime 按最新，默认按综合。',
    parameters: {
      q: { type: 'string', description: '搜索词；搜话题就传带井号的，如 #考研#', required: true },
      limit: { type: 'number', description: '返回前几条，默认 10，最大 30。', default: 10 },
      sort: {
        type: 'string',
        description: 'default 综合（默认）/ realtime 最新',
        enum: ['default', 'realtime'],
      },
      page: { type: 'number', description: '页码，默认 1。', default: 1 },
    },
    output: textOutput,
    async execute(args) {
      const q = String(args?.q ?? '').trim()
      if (!q) throw new Error('缺搜索词')
      const n = Math.min(Math.max(Number(args?.limit) || 10, 1), 30)
      const api = await getApi(config)
      const posts = await api.search(q, {
        page: Math.max(Number(args?.page) || 1, 1),
        sort: args?.sort === 'realtime' ? 'realtime' : 'default',
      })
      return {
        query: q,
        total: posts.length,
        shown: Math.min(n, posts.length),
        items: posts.slice(0, n).map((p) => ({
          mid: p.mid,
          author: p.user.name,
          text: oneLine(p.text, 140),
          reposts: p.stats.reposts,
          comments: p.stats.comments,
          likes: p.stats.likes,
          createdAt: p.createdAt,
        })),
      }
    },
  })

  // ── 传图 ────────────────────────────────────────────────
  register({
    name: 'weibo_upload',
    description: '上传一张本地图片，返回 pic_id。pic_id 可以喂给 weibo_post / weibo_comment 的本地参数自动带图，不用手填。',
    parameters: {
      path: { type: 'string', description: '本地图片绝对路径', required: true },
    },
    output: textOutput,
    async execute(args) {
      const path = String(args?.path ?? '').trim()
      if (!path) throw new Error('缺 path')
      const api = await getApi(config)
      const picId = await api.uploadPicture(path)
      return { picId }
    },
  })

  // ── 私信：会话列表 ──────────────────────────────────────
  register({
    name: 'weibo_dm_threads',
    description:
      '列出私信会话：谁最近来找过我。返回 uid、昵称、最后一句、时间。uid 是后面 weibo_dm_inbox / weibo_dm_send 要用的钥匙。',
    parameters: {
      limit: { type: 'number', description: '返回前几个，默认 10，最大 30。', default: 10 },
    },
    output: textOutput,
    async execute(args) {
      const n = Math.min(Math.max(Number(args?.limit) || 10, 1), 30)
      const api = await getApi(config)
      const all = await api.dmThreads()
      return {
        total: all.length,
        shown: Math.min(n, all.length),
        items: all.slice(0, n),
      }
    },
  })

  // ── 私信：读某个会话 ────────────────────────────────────
  register({
    name: 'weibo_dm_inbox',
    description:
      '读「我」和某个 uid 之间的私信内容。uid 从 weibo_dm_threads 拿，或者直接给。只读，不发。',
    parameters: {
      uid: { type: 'string', description: '对话对方的 uid', required: true },
      limit: { type: 'number', description: '最多返回几条，默认 20，最大 50。', default: 20 },
    },
    output: textOutput,
    async execute(args) {
      const uid = String(args?.uid ?? '').trim()
      if (!uid) throw new Error('缺 uid')
      const n = Math.min(Math.max(Number(args?.limit) || 20, 1), 50)
      const api = await getApi(config)
      const r = await api.dmInbox(uid, { count: n })
      return {
        uid: r.uid,
        name: r.name,
        messages: r.messages.slice(0, n),
      }
    },
  })

  // ── 私信：发 ────────────────────────────────────────────
  register({
    name: 'weibo_dm_send',
    description:
      '给指定 uid 发私信。真实发送，对方会收到。uid 必须自己给（从 weibo_dm_threads 挑），不会默认发给任何人。可以带一张图。',
    parameters: {
      uid: { type: 'string', description: '收件人 uid', required: true },
      text: { type: 'string', description: '私信正文；如果只发图可以留空。' },
      pic: { type: 'string', description: '可选：本地图片路径。' },
    },
    output: textOutput,
    async execute(args) {
      const uid = String(args?.uid ?? '').trim()
      const text = String(args?.text ?? '')
      const picPath = String(args?.pic ?? '').trim()
      if (!uid) throw new Error('缺 uid')
      if (!text.trim() && !picPath) throw new Error('正文和图片至少给一个')
      const api = await getApi(config)
      const r = await api.dmSend({ uid, text, file: picPath || undefined })
      return { ok: r.ok, uid: r.uid }
    },
  })

  // ── 关注 / 取关 ─────────────────────────────────────────
  register({
    name: 'weibo_follow',
    description:
      '关注或取关一个用户。关注会真的加进关注列表，对方可能收到通知。action 不填就是关注。',
    parameters: {
      uid: { type: 'string', description: '目标用户 uid', required: true },
      action: {
        type: 'string',
        description: "'follow' 关注（默认）或 'unfollow' 取关。",
        enum: ['follow', 'unfollow'],
      },
    },
    output: textOutput,
    async execute(args) {
      const uid = String(args?.uid ?? '').trim()
      if (!uid) throw new Error('缺 uid')
      const action = args?.action === 'unfollow' ? 'unfollow' : 'follow'
      const api = await getApi(config)
      const r = await api.follow(uid, action)
      return { ok: r.ok, uid: r.uid, action: r.action }
    },
  })

  // ── 收藏 / 取消收藏 ─────────────────────────────────────
  register({
    name: 'weibo_fav',
    description:
      '收藏或取消收藏一条微博。fav 不填默认收藏；取消收藏传 fav=false。真实写操作；风控冷却中会直接拒绝。',
    parameters: {
      mid: { type: 'string', description: '微博 mid', required: true },
      fav: { type: 'boolean', description: 'true 收藏（默认），false 取消收藏。', default: true },
    },
    output: textOutput,
    async execute(args) {
      const mid = String(args?.mid ?? '').trim()
      if (!mid) throw new Error('缺 mid')
      const on = !(args?.fav === false || args?.fav === 'false' || args?.fav === 0 || args?.fav === '0')
      const dir = dataDirOf(config)
      const api = await getApi(config)
      if (on) {
        await api.favorite(mid)
        await recordFav(dir, { mid, ok: true, reason: '工具手动收藏', rule: 'manual' })
        return { ok: true, mid, favorited: true }
      }
      await api.unfavorite(mid)
      await recordFavUndo(dir, { mid, ok: true, reason: '工具手动取消收藏' })
      return { ok: true, mid, favorited: false }
    },
  })

  // ── 收件箱：待处理事件（v0.4.0 唤醒通道的队列） ────────
  register({
    name: 'weibo_inbox_pending',
    description:
      '查看唤醒通道收集的待处理事件（新私信 / 自己微博新评论）。mark=true 时把返回的这些条目标记为已投递；处理完再用 weibo_inbox_ack 确认。',
    parameters: {
      limit: { type: 'number', description: '最多返回几条，默认 20，1..50。', default: 20 },
      mark: { type: 'boolean', description: '是否把返回的条目标记为已投递，默认 false。', default: false },
    },
    output: textOutput,
    async execute(args) {
      const dir = dataDirOf(config)
      const n = Math.min(Math.max(Math.floor(Number(args?.limit)) || 20, 1), 50)
      const pending = await readPending(dir)
      const slice = pending.items.slice(0, n)
      const items = slice.map((it) => ({
        seq: Number(it.seq) || 0,
        id: String(it.id ?? ''),
        type: it.type === 'dm' ? 'dm' : 'comment',
        uname: String(it.uname ?? ''),
        text: String(it.text ?? ''),
        ...(it.mid ? { mid: String(it.mid) } : {}),
        ...(it.commentId ? { commentId: String(it.commentId) } : {}),
        at: String(it.at ?? ''),
      }))
      const doMark = args?.mark === true || args?.mark === 'true'
      if (doMark && items.length) {
        await markDelivered(dir, items.map((it) => it.id))
      }
      return { total: pending.items.length, shown: items.length, items }
    },
  })

  register({
    name: 'weibo_inbox_ack',
    description: '确认处理完某些收件箱事件，把它们从待处理队列移除。ids 来自 weibo_inbox_pending。',
    parameters: {
      ids: {
        type: 'array',
        description: '要确认的 pending id 列表（必填，不能为空数组）',
        required: true,
      },
    },
    output: textOutput,
    async execute(args) {
      const raw = args?.ids
      if (!Array.isArray(raw) || raw.length === 0) throw new Error('ids 必填且不能为空数组')
      const ids = raw.map((x) => String(x ?? '').trim()).filter(Boolean)
      if (!ids.length) throw new Error('ids 必填且不能为空数组')
      const dir = dataDirOf(config)
      const r = await markDelivered(dir, ids)
      return { ok: true, acked: r.removed, pending: r.pending }
    },
  })

  // 自动定时器和面板手动路由共用同一把 single-flight 锁
  const locks = createLocks()

  // ── 左侧栏面板要用的路由 ────────────────────────────────
  // webServer 可能比本插件晚就绪：先试早的，拿不到就 inject 等它。
  // 判断能力用 .register —— 这个版本的契约是 register({kind,path,resource})，没有 .get/.post。
  ctx.effect(() => {
    let dispose = null
    const mount = (server) => {
      try {
        dispose = mountRoutes(server, config, locks, ctx)
      } catch (e) {
        console.warn('[weibo-tide] 挂路由失败：' + (e?.message ?? e))
      }
    }
    try {
      const early = typeof ctx.get === 'function' ? ctx.get('webServer') : undefined
      if (early && typeof early.register === 'function') mount(early)
      else if (typeof ctx.inject === 'function') {
        ctx.inject(['webServer'], (webCtx) => {
          const late = webCtx.get('webServer')
          if (late && typeof late.register === 'function') mount(late)
        })
      } else {
        console.warn('[weibo-tide] 没有 webServer 也无法 inject，面板数据路由未挂')
      }
    } catch (e) {
      console.warn('[weibo-tide] webServer 挂载异常：' + (e?.message ?? e))
    }
    return () => {
      if (typeof dispose === 'function') dispose()
    }
  })

  // ── 自动巡检的定时器 ────────────────────────────────────
  // 每分钟醒一次，自己判断「该不该跑」：开关、间隔、每天轮数、每天条数。
  // 不在 setInterval 里写死间隔，这样面板改了设置立刻生效，不用重启。
  ctx.effect(() => {
    const tick = async () => {
      const dir = dataDirOf(config)
      let settings
      try {
        settings = await loadSettings(dir)
      } catch (e) {
        console.warn('[weibo-tide] 读设置失败：' + (e?.message ?? e))
        return
      }

      // ── v0.4.0 闸门：总闸 / 静默时段 ──────────────────
      // 本轮跳过自动巡检和自动守护（不写错误；手动路由 /__weibo/patrol、/__weibo/guard/scan 不受影响）
      if (settings.autoPaused || inQuietHours(settings.quietHours)) return

      // ── 自动巡检 ──────────────────────────────────────
      if (settings.autoRun && !locks.isHeld('patrol')) {
        try {
          const st = await loadPatrolState(dir)
          const runsMax = Number(settings.runsPerDay) || 0
          const gapMin = Math.max(5, Number(settings.autoEveryMinutes) || 60)
          const last = st.lastRun ? new Date(st.lastRun).getTime() : 0
          const due = !(runsMax > 0 && st.runsToday >= runsMax) && !(last && Date.now() - last < gapMin * 60_000)
          // tryAcquire 是同步的：读到 due 后立刻抢锁，不让手动请求插进来
          if (due && locks.tryAcquire('patrol')) {
            try {
              const api = await getApi(config)
              const r = await runPatrol({ api, dataDir: dir, settings, manual: false })
              stateCache = { at: 0, value: null }
              console.log(`[weibo-tide] 巡检完成：${r.lastResult}`)
            } finally {
              locks.release('patrol')
            }
          }
        } catch (e) {
          console.warn('[weibo-tide] 巡检失败：' + (e?.message ?? e))
        }
      }

      // ── 评论区守护（独立 single-flight） ───────────────
      if (settings.guardOn && !locks.isHeld('guard')) {
        try {
          const gs = await loadGuardState(dir)
          const gapMin = Math.max(1, Math.min(1440, Number(settings.guardPollMinutes) || 3))
          const last = gs.lastScan ? new Date(gs.lastScan).getTime() : 0
          if ((!last || Date.now() - last >= gapMin * 60_000) && locks.tryAcquire('guard')) {
            try {
              const api = await getApi(config)
              const gr = await runGuard({ api, dataDir: dir, settings, force: false })
              if (gr?.ok) {
                stateCache = { at: 0, value: null }
                console.log(`[weibo-tide] 守护完成：${gr.replied ?? 0} 回 / ${gr.failed ?? 0} 失败`)
              }
            } finally {
              locks.release('guard')
            }
          }
        } catch (e) {
          console.warn('[weibo-tide] 守护失败：' + (e?.message ?? e))
        }
      }
    }

    const timer = setInterval(tick, 60_000)
    // 激活 20 秒后先探一次（用户可能刚开 autoRun / guardOn）
    const boot = setTimeout(tick, 20_000)
    return () => {
      clearInterval(timer)
      clearTimeout(boot)
    }
  })

  // ── 唤醒通道（v0.4.0）：有新私信/评论就叫醒负责会话 ──────
  // 独立递归 setTimeout（unref），间隔每轮重读 wakeIntervalSec（至少 20s）。
  ctx.effect(() => {
    let stopped = false
    let timer = null
    let inFlight = false
    let fails = 0
    let nextAllowedAt = 0

    const schedule = (ms) => {
      if (stopped) return
      timer = setTimeout(tick, Math.max(1000, ms))
      if (timer && typeof timer.unref === 'function') timer.unref()
    }

    const tick = async () => {
      if (stopped || inFlight) return
      inFlight = true
      let baseIntervalMs = 45_000
      try {
        const dir = dataDirOf(config)
        let settings
        try {
          settings = await loadSettings(dir)
        } catch (e) {
          fails += 1
          nextAllowedAt = Date.now() + Math.min(15 * 60_000, 120_000 * 2 ** Math.min(fails - 1, 5))
          return
        }
        const sec = Math.max(20, Math.min(300, Number(settings.wakeIntervalSec) || 45))
        baseIntervalMs = sec * 1000

        if (!settings.wakeOn) {
          fails = 0
          return
        }
        // 前闸门：总闸 / 静默 / 只暂停唤醒 / 没有合法负责会话 → 安静返回（不调 sc）
        if (settings.autoPaused || settings.wakePaused || inQuietHours(settings.quietHours)) return
        if (!SESSION_ID_RE.test(String(settings.wakeSessionId || ''))) return
        if (Date.now() < nextAllowedAt) return

        // 上一轮 prompt 成功但 mark 失败：先补记账，别重复叫醒
        let wst = await readWakeState(dir)
        if (wst.pendingMark && Array.isArray(wst.pendingMark.ids) && wst.pendingMark.ids.length) {
          try {
            await markDelivered(dir, wst.pendingMark.ids)
            wst.pendingMark = null
            await saveWakeState(dir, wst)
          } catch (e) {
            await appendWakeLog(dir, {
              type: 'error',
              sessionId: settings.wakeSessionId,
              why: '补记 pending 标记失败：' + String(e?.message ?? e),
            }).catch(() => {})
            return
          }
        }

        // 拉新事件（未登录/接口失败按 2 倍退避，封顶 15 分钟，不刷屏）
        let polled
        try {
          const api = await getApi(config)
          polled = await pollInbox({ api, dataDir: dir, settings })
        } catch (e) {
          fails += 1
          const msg = String(e?.message ?? e)
          wst.lastError = '拉取收件箱失败：' + msg
          await saveWakeState(dir, wst).catch(() => {})
          await appendWakeLog(dir, { type: 'error', sessionId: settings.wakeSessionId, why: msg }).catch(() => {})
          nextAllowedAt = Date.now() + Math.min(15 * 60_000, baseIntervalMs * 2 ** Math.min(fails, 6))
          return
        }
        if (polled && Array.isArray(polled.errors) && polled.errors.length) {
          wst.lastError = polled.errors.join('；')
          await saveWakeState(dir, wst).catch(() => {})
        }

        // 取 pending 并按 wakeTypes 过滤
        const pend = await readPending(dir)
        const types = Array.isArray(settings.wakeTypes) ? settings.wakeTypes : ['dm', 'comment']
        const items = pend.items.filter((it) => types.includes(it?.type))
        const gate = canWake({ settings, state: wst, now: new Date(), pendingCount: items.length })
        if (!gate.ok) {
          if (items.length > 0 && (gate.why === 'gap' || gate.why === 'hourly')) {
            await appendWakeLog(dir, {
              type: 'skip',
              sessionId: settings.wakeSessionId,
              count: items.length,
              why: gate.why,
            }).catch(() => {})
          }
          return
        }

        const sc = typeof ctx.get === 'function' ? ctx.get('sessionController') : undefined
        if (!sc || typeof sc.prompt !== 'function') {
          wst.lastResult = '无 sessionController'
          await saveWakeState(dir, wst).catch(() => {})
          await appendWakeLog(dir, {
            type: 'skip',
            sessionId: settings.wakeSessionId,
            count: items.length,
            why: '无 sessionController',
          }).catch(() => {})
          fails += 1
          nextAllowedAt = Date.now() + Math.min(15 * 60_000, baseIntervalMs * 2 ** Math.min(fails, 6))
          return
        }

        // 目标会话正在跑 → 跳过本轮，事件留在队列里
        if (typeof sc.state === 'function') {
          try {
            const st = await sc.state({ sessionId: settings.wakeSessionId }, AbortSignal.timeout(8000))
            if (st && st.running === true) {
              await appendWakeLog(dir, {
                type: 'skip',
                sessionId: settings.wakeSessionId,
                count: items.length,
                why: 'running',
              }).catch(() => {})
              return
            }
          } catch {
            /* 读不到状态也继续，prompt 失败会留痕 */
          }
        }

        const shown = items.slice(0, Math.max(1, Math.min(10, Number(settings.wakeMaxItems) || 3)))
        const text = buildWakeText({ count: items.length, items: shown, maxItems: settings.wakeMaxItems })
        const ids = items.map((it) => String(it.id))
        const now = new Date()
        const requestId =
          'weibo-tide-wake-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6)
        try {
          await sc.prompt(
            {
              requestId,
              sessionId: settings.wakeSessionId,
              mode: 'queue',
              content: [{ type: 'text', text }],
            },
            AbortSignal.timeout(20000),
          )
        } catch (e) {
          fails += 1
          const msg = String(e?.message ?? e)
          wst.lastError = '唤醒失败：' + msg
          wst.lastResult = '唤醒失败'
          await saveWakeState(dir, wst).catch(() => {})
          await appendWakeLog(dir, {
            type: 'error',
            sessionId: settings.wakeSessionId,
            count: items.length,
            why: msg,
          }).catch(() => {})
          nextAllowedAt = Date.now() + Math.min(15 * 60_000, baseIntervalMs * 2 ** Math.min(fails, 6))
          return
        }

        // 投递成功后才记账 + 标已投递；mark 失败留 pendingMark 下轮补
        wst = await recordWake(dir, wst, { at: now, count: items.length })
        try {
          await markDelivered(dir, ids)
        } catch (e) {
          wst.pendingMark = { ids, at: now.toISOString() }
          await saveWakeState(dir, wst).catch(() => {})
        }
        await appendWakeLog(dir, {
          type: 'wake',
          sessionId: settings.wakeSessionId,
          count: items.length,
          text,
        }).catch(() => {})
        fails = 0
        nextAllowedAt = 0
      } catch (e) {
        fails += 1
        nextAllowedAt = Date.now() + Math.min(15 * 60_000, 120_000 * 2 ** Math.min(fails, 6))
        console.warn('[weibo-tide] 唤醒轮次异常：' + (e?.message ?? e))
      } finally {
        inFlight = false
        const delay = Date.now() < nextAllowedAt ? nextAllowedAt - Date.now() : baseIntervalMs
        schedule(delay)
      }
    }

    // 激活 20 秒后先探一次（不阻塞激活）
    schedule(20_000)
    return () => {
      stopped = true
      if (timer) clearTimeout(timer)
    }
  })
}

// ── 面板数据 ──────────────────────────────────────────────
// 60 秒缓存：面板每 60 秒刷一次，别让它把微博接口打成筛子。
let stateCache = { at: 0, value: null }

async function buildState(config) {
  const api = await getApi(config)
  const cfg = await api.auth.fetchConfig()
  const settings = await loadSettings(dataDirOf(config))
  const patrol = await loadPatrolState(dataDirOf(config))
  const rk = currentRisk(dataDirOf(config))
  const out = {
    login: { login: cfg.login, uid: cfg.uid, name: '' },
    settings,
    patrol,
    cookies: api.auth.jar.size,
    risk: {
      cooling: Boolean(rk.cooling),
      until: rk.until || '',
      reason: rk.reason || '',
      remainingMs: Number(rk.remainingMs) || 0,
      cooldownMinutes: Number(settings.riskCooldownMinutes) || 30,
    },
    hot: [],
    feed: [],
    at: new Date().toISOString(),
  }
  if (cfg.login) {
    try {
      const me = await api.user(cfg.uid)
      out.login.name = me.name
    } catch (e) {
      out.loginError = String(e?.message ?? e)
    }
  }
  try {
    out.hot = (await api.hotSearch()).slice(0, 12)
  } catch (e) {
    out.hotError = String(e?.message ?? e)
  }
  try {
    out.feed = (await api.hotFeed()).slice(0, 6).map((p) => ({
      mid: p.mid,
      author: p.user.name,
      text: String(p.text ?? '').replace(/\s+/g, ' ').slice(0, 120),
      reposts: p.stats.reposts,
      comments: p.stats.comments,
      likes: p.stats.likes,
      favorited: !!p.favorited,
    }))
  } catch (e) {
    out.feedError = String(e?.message ?? e)
  }
  return out
}

/** package.json 版本号（读一次缓存） */
let pkgVersionPromise = null
function pkgVersion() {
  if (!pkgVersionPromise) {
    pkgVersionPromise = readFile(join(PKG_DIR, 'package.json'), 'utf8')
      .then((t) => String(JSON.parse(t).version ?? ''))
      .catch(() => '0.0.0')
  }
  return pkgVersionPromise
}

/**
 * 面板整包：/__weibo/pond?limit=120
 * 形状固定，client 只发这一个请求拿全。
 */
async function buildPond(config, limit = 120) {
  const dir = dataDirOf(config)
  const today = dayKey(new Date())

  await backfillFromMemory(dir)
  const settings = await loadSettings(dir)
  const allItems = await readHistory(dir) // 旧→新
  const pst = await loadPatrolState(dir)
  const guardLog = await readGuardLog(dir)
  const likeSt = await likeState(dir)
  const favSt = await favState(dir)
  const rk = currentRisk(dir)

  // 评论复核状态：优先读 guard-state.json 的 answered[].verify，旧数据回退到 verify 日志
  let guardState = null
  try {
    guardState = await loadGuardState(dir)
  } catch (e) {
    guardState = null
    console.warn('[weibo-tide] 读守护状态失败（复核状态留空）：' + String(e?.message ?? e))
  }
  const answeredMap =
    guardState && guardState.answered && typeof guardState.answered === 'object' ? guardState.answered : {}
  const verifyEvents = new Map()
  for (const e of guardLog) {
    if (e && e.type === 'verify' && e.commentId) verifyEvents.set(String(e.commentId), e)
  }
  const verifyOf = (commentId) => {
    const cid = String(commentId ?? '')
    if (!cid) return null
    const fromState = answeredMap[cid]?.verify
    if (fromState && typeof fromState === 'object') {
      return {
        ok: fromState.ok === true,
        at: String(fromState.at ?? ''),
        ...(fromState.ok === true ? { found: fromState.found === true } : {}),
        ...(fromState.error ? { error: String(fromState.error) } : {}),
      }
    }
    const ev = verifyEvents.get(cid)
    if (!ev) return null
    return {
      ok: ev.ok === true,
      at: String(ev.ts ?? ''),
      ...(ev.ok === true ? { found: ev.found === true } : {}),
      ...(ev.error ? { error: String(ev.error) } : {}),
    }
  }

  const repliedMids = new Set()
  for (const e of guardLog) {
    if (e && e.type === 'reply' && e.ok === true && e.mid) repliedMids.add(String(e.mid));
  }

  const recent = allItems.slice(-Math.max(1, limit)).reverse(); // 最新在前
  const items = recent.map((e) => ({
    mid: String(e.mid ?? ''),
    date: String(e.date ?? ''),
    at: String(e.at ?? ''),
    author: String(e.author ?? ''),
    text: String(e.text ?? ''),
    likes: Number(e.likes ?? 0) || 0,
    comments: Number(e.comments ?? 0) || 0,
    reposts: Number(e.reposts ?? 0) || 0,
    pics: Array.isArray(e.pics) ? e.pics : [],
    keyword: String(e.keyword ?? ''),
    picked: Boolean(e.picked),
    skipReason: String(e.skipReason ?? ''),
    aiReason: String(e.aiReason ?? ''),
    valueNote: String(e.valueNote ?? ''),
    replied: repliedMids.has(String(e.mid ?? '')),
    liked: likeSt.liked.has(String(e.mid ?? '')),
    favorited:
      favSt.faved.has(String(e.mid ?? '')) ||
      (e.favorited === true && !favSt.decided.has(String(e.mid ?? ''))),
  }));

  const totalItems = allItems.length;
  const pickedCount = allItems.filter((e) => e && e.picked === true).length;
  const skippedCount = allItems.filter((e) => !e || e.picked !== true).length;
  const replyEvents = guardLog.filter((e) => e && e.type === 'reply');
  const okReplies = replyEvents.filter((e) => e.ok === true);
  const days = new Set(allItems.map((e) => String(e?.date ?? '')).filter(Boolean)).size;
  const STEP = 200;
  const xp = totalItems * 10 + okReplies.length * 5 + days * 20;

  const kw = new Map();
  for (const e of allItems) {
    const k = String(e?.keyword ?? '').trim() || '未标';
    kw.set(k, (kw.get(k) || 0) + 1);
  }
  const keywords = [...kw.entries()]
    .map(([k, n]) => ({ k, n }))
    .sort((a, b) => b.n - a.n);

  const now = new Date();
  const week = [];
  for (let i = 6; i >= 0; i--) {
    const dt = new Date(now.getTime());
    dt.setHours(12, 0, 0, 0);
    dt.setDate(dt.getDate() - i);
    const key = dayKey(dt);
    week.push({ date: key, n: allItems.filter((e) => e && e.date === key).length });
  }

  const dailyReplies = okReplies.filter((e) => {
    const d = new Date(e.ts ?? '');
    return !Number.isNaN(d.getTime()) && dayKey(d) === today;
  }).length;

  const memory = await readMemory(dir, 100);
  const diaryText = await readDiary(dir, today);
  const sayText = await readSay(dir);

  const scans = guardLog
    .filter((e) => e && e.type === 'scan')
    .slice(-20)
    .reverse()
    .map((e) => ({
      ts: e.ts ?? '',
      posts: Number(e.posts ?? 0) || 0,
      comments: Number(e.comments ?? 0) || 0,
      queued: Number(e.queued ?? 0) || 0,
      skipped:
        e.skipped && typeof e.skipped === 'object'
          ? e.skipped
          : { junk: 0, self: 0, seen: 0, notWhitelist: 0 },
    }));

  const queue = new Map();
  for (const e of guardLog) {
    if (e && e.type === 'queue' && e.commentId) queue.set(String(e.commentId), e);
  }
  const replies = replyEvents
    .slice(-40)
    .reverse()
    .map((r) => {
      const q = queue.get(String(r.commentId ?? '')) || {};
      return {
        ts: r.ts ?? '',
        mid: String(r.mid ?? ''),
        ok: r.ok === true,
        uname: q.uname || '',
        quote: q.text || '',
        text: r.text || '',
        commentId: r.commentId ? String(r.commentId) : '',
        // 复核状态：旧数据没有就是 null
        verify: verifyOf(r.commentId),
        // 失败原因只在有值时带上，别让路由冒烟里出现空的 error 字段
        ...(r.error ? { error: String(r.error) } : {}),
      };
    });
  const repliesVerified = replies.filter((r) => r.ok && r.verify && r.verify.ok === true && r.verify.found === true).length;

  // 账号信息：失败记 accountError，不拖垮整包
  let account = { login: false, uid: '', name: '' };
  let accountError = '';
  try {
    const api = await getApi(config);
    const cfg = await api.auth.fetchConfig();
    account = { login: !!cfg.login, uid: cfg.uid ? String(cfg.uid) : '', name: '' };
    if (cfg.login) {
      try {
        const me = await api.user(cfg.uid);
        account.name = String(me?.name ?? '');
      } catch (e) {
        accountError = String(e?.message ?? e);
      }
    }
  } catch (e) {
    accountError = String(e?.message ?? e);
  }

  const out = {
    ok: true,
    version: await pkgVersion(),
    account,
    config: settings,
    patrol: {
      runsToday: pst.runsToday ?? 0,
      pickedToday: pst.pickedToday ?? 0,
      lastRun: pst.lastRun ?? '',
      lastResult: pst.lastResult ?? '',
      lastError: pst.lastError ?? '',
      runsPerDay: settings.runsPerDay ?? 0,
    },
    stats: {
      xp,
      step: STEP,
      level: Math.floor(xp / STEP) + 1,
      xpIn: xp % STEP,
      days,
      items: totalItems,
      picked: pickedCount,
      skipped: skippedCount,
      replies: okReplies.length,
      repliesVerified,
      likesFavToday: favSt.today,
      keywords,
      week,
    },
    daily: {
      date: today,
      replies: dailyReplies,
      replyCap: Number(settings.guardDailyCap) || 0,
      likes: likeSt.today,
      likeCap: Number(settings.likePerDay) || 0,
      favs: favSt.today,
      favCap: Number(settings.favPerDay) || 0,
    },
    likes: {
      today: likeSt.today,
      perDay: Number(settings.likePerDay) || 0,
      likedMids: [...likeSt.liked],
    },
    favs: {
      today: favSt.today,
      perDay: Number(settings.favPerDay) || 0,
      perRound: Number(settings.favPerRound) || 0,
      favedMids: [...favSt.faved],
    },
    risk: {
      cooling: Boolean(rk.cooling),
      until: rk.until || '',
      reason: rk.reason || '',
      remainingMs: Number(rk.remainingMs) || 0,
      cooldownMinutes: Number(settings.riskCooldownMinutes) || 30,
    },
    items,
    memory,
    diary: { date: today, text: diaryText },
    say: { date: today, text: sayText },
    scans,
    replies,
  };
  // v0.4.0：唤醒状态 + 模型密钥状态（只报来源，绝不含 key 原文）
  const wst = await readWakeState(dir);
  const pend = await readPending(dir);
  out.wake = {
    on: !!settings.wakeOn,
    sessionId: settings.wakeSessionId || '',
    pending: pend.items.length,
    lastWakeAt: wst.lastWakeAt || '',
    lastResult: wst.lastResult || '',
    lastError: wst.lastError || '',
    paused: !!settings.wakePaused,
    autoPaused: !!settings.autoPaused,
    quietHours: settings.quietHours || '',
  };
  out.modelStatus = keyStatus(settings, { dataDir: dir, profile: settings.modelProfile });
  if (accountError) out.accountError = accountError;
  return out;
}

/** 唤醒设置可写字段（POST /__weibo/wake 只认这些） */
const WAKE_PATCH_KEYS = [
  'wakeOn',
  'wakeSessionId',
  'wakeIntervalSec',
  'wakeTypes',
  'wakeMaxItems',
  'wakeMinGapSec',
  'wakeMaxPerHour',
  'wakePaused',
];

/** 唤醒状态对外形状（设置 + 运行态，不含任何敏感信息） */
function wakeStateOf(settings, wst, pendingCount) {
  const s = settings && typeof settings === 'object' ? settings : {};
  const st = wst && typeof wst === 'object' ? wst : {};
  return {
    wakeOn: !!s.wakeOn,
    wakeSessionId: s.wakeSessionId || '',
    wakeIntervalSec: Number(s.wakeIntervalSec) || 45,
    wakeTypes: Array.isArray(s.wakeTypes) ? s.wakeTypes : ['dm', 'comment'],
    wakeMaxItems: Number(s.wakeMaxItems) || 3,
    wakeMinGapSec: Number(s.wakeMinGapSec ?? 60) || 0,
    wakeMaxPerHour: Number(s.wakeMaxPerHour ?? 20) || 0,
    wakePaused: !!s.wakePaused,
    autoPaused: !!s.autoPaused,
    quietHours: s.quietHours || '',
    pending: Number(pendingCount) || 0,
    lastWakeAt: st.lastWakeAt || '',
    lastResult: st.lastResult || '',
    lastError: st.lastError || '',
    source: 'settings',
  };
}

/** 列出可见会话（负责会话下拉用）；拿不到返回 null，不假装成功 */
async function listSessionBriefs(ctx) {
  try {
    const sc = typeof ctx?.get === 'function' ? ctx.get('sessionController') : undefined;
    if (!sc || typeof sc.list !== 'function') return null;
    const value = await sc.list({}, AbortSignal.timeout(8000));
    const items = Array.isArray(value?.items) ? value.items : [];
    return items
      .map((s) => ({
        sessionId: String(s?.sessionId || ''),
        title: String(s?.projections?.values?.title ?? ''),
        running: s?.running === true,
        blank: s?.blank === true,
        agentAvailable: s?.agentAvailable === true,
        updatedAt: Number(s?.updatedAt) || 0,
      }))
      .filter((s) => s.sessionId);
  } catch (e) {
    console.warn('[weibo-tide] 列会话失败：' + (e?.message ?? e));
    return null;
  }
}

/**
 * 挂路由。
 * 注意：DSH 这个版本的 webServer 契约是 register({ kind, path, resource })，
 * resource 是 Fetch 风格的 (request) => Response。
 * 不要写成 server.get(path, handler)——那是可选调用，写错了会静默 404。
 */
function mountRoutes(server, config, locks = createLocks(), ctx = null) {
  // ⚠️ webServer 的 resource 路由只处理 GET/HEAD（其它方法直接 405），
  //    所以写操作一律走 handler（Node 的 IncomingMessage/ServerResponse）。
  //
  // ⚠️ 类型表里 ServerResponse 有两个同名同姓的：RPC 的和 Node 的。这里要的是 Node 的。
  //    所以输出层做兼容判断，认不出来就抛错——不静默丢响应。
  const send = (res, data, status = 200) => {
    const payload = JSON.stringify(data)
    const headers = {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
    }
    if (res && typeof res.writeHead === 'function' && typeof res.end === 'function') {
      res.writeHead(status, headers)
      res.end(payload)
      return
    }
    if (res && typeof res.setHeader === 'function' && typeof res.end === 'function') {
      res.statusCode = status
      res.setHeader('content-type', headers['content-type'])
      res.setHeader('cache-control', headers['cache-control'])
      res.end(payload)
      return
    }
    const keys = Object.keys(Object(res)).join(',')
    throw new Error('webServer handler 收到的 res 不是 Node ServerResponse，键：' + (keys || '(空)'))
  }

  // ⚠️ webServer 的 resource 路由只处理 GET/HEAD（其它方法直接 405），
  //    所以写操作一律走 handler（Node 的 IncomingMessage/ServerResponse）。
  const route = (fn) => async (req, res) => {
    try {
      const chunks = []
      for await (const c of req) chunks.push(c)
      const raw = Buffer.concat(chunks).toString('utf8')
      let body = {}
      if (raw.trim()) {
        try {
          body = JSON.parse(raw)
        } catch {
          return send(res, { error: 'body 不是合法 JSON' }, 400)
        }
      }
      const out = await fn({ body, req })
      send(res, out?.body ?? out, out?.status ?? 200)
    } catch (e) {
      send(res, { error: String(e?.message ?? e) }, 500)
    }
  }

  const routes = {
    '/__weibo/settings': route(async ({ body, req }) => {
      const dir = dataDirOf(config)
      if ((req.method || 'GET').toUpperCase() === 'GET') {
        return { body: await loadSettings(dir) }
      }
      // 模型密钥是「只写字段」：绝不写进 settings.json，也不回显 key
      const b = body && typeof body === 'object' ? body : {}
      const { modelApiKey, clearModelKey: clearKey, ...rest } = b
      let keySaved = false
      const cur = await loadSettings(dir)
      if (clearKey === true) await clearModelKey(dir)
      if (typeof modelApiKey === 'string' && modelApiKey.trim()) {
        // 密钥必须绑定到明确的非 auto 线路；auto 下走 DSH profile / ~/.dsh/.env，面板手填直接拒绝，
        // 绝不允许写入「未记 provider」的密钥（否则会被任意 provider 误用）。
        const requested = rest.modelProvider !== undefined ? rest.modelProvider : cur.modelProvider
        if (!['qwen', 'zhipu', 'custom'].includes(requested)) {
          return {
            status: 400,
            body: { error: '自动线路（auto）使用 DSH profile 与 ~/.dsh/.env 的密钥；要手填密钥请先把模型线路选为 Qwen / 智谱 / 自定义' },
          }
        }
        await setModelKey(dir, modelApiKey.trim(), requested)
        keySaved = true
      }
      // 从明确的旧线路切到 auto 时：旧版未记 provider 的本地密钥先绑定回原线路，避免升级后自动线路误用别家
      if (rest.modelProvider === 'auto' && ['qwen', 'zhipu', 'custom'].includes(cur.modelProvider)) {
        try { bindUnboundModelKey(dir, cur.modelProvider) } catch { /* 迁移失败不阻塞设置保存；密钥仍只对原线路生效 */ }
      }
      const next = await saveSettings(dir, rest)
      stateCache = { at: 0, value: null }
      return { body: { ...next, keySaved } }
    }),

    '/__weibo/login/start': route(async () => {
      const api = await getApi(config)
      // 已登录也允许重新扫码刷新 cookie：先让状态缓存作废
      api.auth.config = { login: false, st: '', uid: 0, ts: 0 }
      const r = await startLogin({ auth: api.auth })
      stateCache = { at: 0, value: null }
      return { body: { ok: true, qrid: r.qrid, qr: r.qr, scanUrl: r.scanUrl } }
    }),

    '/__weibo/login/poll': route(async ({ body }) => {
      const qrid = String(body?.qrid ?? '').trim()
      if (!qrid) return { status: 400, body: { error: 'qrid 必填' } }
      const api = await getApi(config)
      const r = await pollLogin({ auth: api.auth, qrid })
      if (r.state === 'ok') {
        // 清掉旧 auth 缓存；下次现取新登录态
        api.auth.config = { login: false, st: '', uid: 0, ts: 0 }
        stateCache = { at: 0, value: null }
        if (!r.ok) {
          return {
            body: { ok: true, state: 'ok', uid: r.uid ?? 0, login: false, message: '扫码完成但登录校验未通过' },
          }
        }
        return { body: { ok: true, state: 'ok', uid: r.uid ?? 0, login: true } }
      }
      return { body: { ok: true, state: r.state } }
    }),

    '/__weibo/model/status': route(async () => {
      const dir = dataDirOf(config)
      const settings = await loadSettings(dir)
      const ks = keyStatus(settings, { dataDir: dir, profile: settings.modelProfile })
      return { body: { ok: true, ...ks } }
    }),

    '/__weibo/model/routes': route(async () => {
      const dir = dataDirOf(config)
      const settings = await loadSettings(dir)
      return { body: routeStatus(settings, { dataDir: dir, profile: settings.modelProfile }) }
    }),

    '/__weibo/patrol': route(async () => {
      if (!locks.tryAcquire('patrol')) {
        return { status: 409, body: { error: '巡检正在进行中，稍后再试' } }
      }
      try {
        const api = await getApi(config)
        const dir = dataDirOf(config)
        const settings = await loadSettings(dir)
        const r = await runPatrol({ api, dataDir: dir, settings, manual: true })
        stateCache = { at: 0, value: null }
        return {
          body: {
            ok: true,
            message: r.lastResult,
            picked: r.picked ?? 0,
            pool: r.pool ?? 0,
            fresh: r.fresh ?? 0,
            skipped: r.skipped ?? 0,
            liked: Array.isArray(r.liked) ? r.liked : [],
            faved: Array.isArray(r.faved) ? r.faved : [],
            errors: Array.isArray(r.errors) ? r.errors : [],
          },
        }
      } finally {
        locks.release('patrol')
      }
    }),

    '/__weibo/state': route(async () => {
      const now = Date.now()
      if (stateCache.value && now - stateCache.at < 60000) return { body: stateCache.value }
      const value = await buildState(config)
      stateCache = { at: now, value }
      return { body: value }
    }),

    '/__weibo/like': route(async ({ body }) => {
      const mid = String(body?.mid ?? '').trim()
      if (!mid) return { status: 400, body: { error: 'mid 必填' } }
      const dir = dataDirOf(config)
      const api = await getApi(config)
      await api.like(mid)
      await recordLike(dir, { mid, ok: true, reason: '面板手动点赞', rule: 'manual' })
      stateCache = { at: 0, value: null }
      return { body: { ok: true, message: '已点赞 ' + mid } }
    }),

    '/__weibo/comment': route(async ({ body }) => {
      const mid = String(body?.mid ?? '').trim()
      const text = String(body?.text ?? '')
      if (!mid || !text.trim()) return { status: 400, body: { error: 'mid 与 text 必填' } }
      const dir = dataDirOf(config)
      const api = await getApi(config)
      const c = await api.comment({ mid, text, ...(body?.reply ? { reply: body.reply } : {}) })
      await appendGuardLog(dir, {
        ts: new Date().toISOString(),
        type: 'reply',
        mid,
        ok: true,
        text,
        manual: true,
      })
      stateCache = { at: 0, value: null }
      return { body: { ok: true, message: '已评论 ' + c.id } }
    }),

    '/__weibo/post': route(async ({ body }) => {
      const content = String(body?.content ?? '')
      if (!content.trim()) return { status: 400, body: { error: 'content 必填' } }
      const visible = Number(body?.visible ?? 0)
      const api = await getApi(config)
      const p = await api.post({ content, visible })
      stateCache = { at: 0, value: null }
      return { body: { ok: true, mid: p.mid, message: '已发布 ' + p.mid } }
    }),

    '/__weibo/pond': route(async ({ req }) => {
      const url = new URL(req?.url ?? '/', 'http://127.0.0.1')
      const rawLimit = Number(url.searchParams.get('limit') || 120)
      const limit = Math.max(1, Math.min(1000, Number.isFinite(rawLimit) ? Math.floor(rawLimit) : 120))
      return { body: await buildPond(config, limit) }
    }),

    '/__weibo/guard/scan': route(async () => {
      if (!locks.tryAcquire('guard')) {
        return { status: 409, body: { error: '守护扫描正在进行中，稍后再试' } }
      }
      try {
        const dir = dataDirOf(config)
        const api = await getApi(config)
        const settings = await loadSettings(dir)
        const r = await runGuard({ api, dataDir: dir, settings, force: true })
        stateCache = { at: 0, value: null }
        return { body: r }
      } finally {
        locks.release('guard')
      }
    }),

    '/__weibo/model/test': route(async () => {
      const dir = dataDirOf(config)
      const settings = await loadSettings(dir)
      const r = await testModel(settings, { dataDir: dir, profile: settings.modelProfile })
      return {
        body: {
          ok: true,
          reply: r.reply,
          provider: r.provider,
          model: r.model,
          routeSource: r.routeSource || '',
          ms: r.ms,
        },
      }
    }),

    '/__weibo/wake': route(async ({ body, req }) => {
      const dir = dataDirOf(config)
      const method = (req?.method || 'GET').toUpperCase()
      if (method === 'GET' || method === 'HEAD') {
        const settings = await loadSettings(dir)
        const wst = await readWakeState(dir)
        const pend = await readPending(dir)
        const sessions = await listSessionBriefs(ctx)
        const out = {
          ok: true,
          state: wakeStateOf(settings, wst, pend.items.length),
          sessions,
        }
        if (sessions === null) out.sessionsError = '读不到会话列表（sessionController 不可用或列出失败）'
        return { body: out }
      }
      const cur = await loadSettings(dir)
      const patch = {}
      for (const k of WAKE_PATCH_KEYS) {
        if (body && typeof body === 'object' && k in body) patch[k] = body[k]
      }
      const next = normalize(patch, cur)
      if (next.wakeOn === true) {
        if (!SESSION_ID_RE.test(next.wakeSessionId)) {
          return {
            status: 400,
            body: { error: '开启唤醒前需要绑定合法的负责会话（session-... 格式）' },
          }
        }
        const sessions = await listSessionBriefs(ctx)
        if (sessions !== null && !sessions.some((s) => s.sessionId === next.wakeSessionId)) {
          return { status: 400, body: { error: '负责会话不存在：' + next.wakeSessionId } }
        }
      }
      const saved = await saveSettings(dir, patch)
      stateCache = { at: 0, value: null }
      const wst = await readWakeState(dir)
      const pend = await readPending(dir)
      return { body: { ok: true, state: wakeStateOf(saved, wst, pend.items.length) } }
    }),

    '/__weibo/wake/test': route(async () => {
      const dir = dataDirOf(config)
      const settings = await loadSettings(dir)
      const sid = String(settings.wakeSessionId || '').trim()
      if (!sid) return { status: 400, body: { error: '还没绑定负责会话（wakeSessionId）' } }
      if (!SESSION_ID_RE.test(sid)) {
        return { status: 400, body: { error: '负责会话 id 不合法（需要 session-... 格式）' } }
      }
      const sessions = await listSessionBriefs(ctx)
      if (sessions !== null && !sessions.some((s) => s.sessionId === sid)) {
        return { status: 400, body: { error: '负责会话不存在：' + sid } }
      }
      const sc = typeof ctx?.get === 'function' ? ctx.get('sessionController') : undefined
      if (!sc || typeof sc.prompt !== 'function') {
        return { status: 409, body: { error: 'sessionController 不可用，无法发送测试唤醒' } }
      }
      if (typeof sc.state === 'function') {
        try {
          const st = await sc.state({ sessionId: sid }, AbortSignal.timeout(8000))
          if (st && st.running === true) {
            return { status: 409, body: { error: '负责会话正在运行，稍后再试' } }
          }
        } catch {
          /* 读不到状态不拦测试，prompt 失败会如实报 */
        }
      }
      const requestId =
        'weibo-tide-test-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6)
      await sc.prompt(
        {
          requestId,
          sessionId: sid,
          mode: 'queue',
          content: [{ type: 'text', text: '微博潮：唤醒通道测试（来自面板）' }],
        },
        AbortSignal.timeout(20000),
      )
      return { body: { ok: true, sent: true, sessionId: sid } }
    }),

    '/__weibo/likes/undo': route(async ({ body }) => {
      const mid = String(body?.mid ?? '').trim()
      if (!mid) return { status: 400, body: { error: 'mid 必填' } }
      const dir = dataDirOf(config)
      const api = await getApi(config)
      await api.unlike(mid)
      await recordUndo(dir, { mid, ok: true })
      stateCache = { at: 0, value: null }
      return { body: { ok: true, mid } }
    }),

    // ── v0.5.0：收藏 / 风控 / 运行日志 / 月报归档 / 评论复核 ──

    '/__weibo/fav': route(async ({ body }) => {
      const mid = String(body?.mid ?? '').trim()
      if (!mid) return { status: 400, body: { error: 'mid 必填' } }
      const on = !(body?.on === false || body?.on === 'false' || body?.on === 0 || body?.on === '0')
      const dir = dataDirOf(config)
      const api = await getApi(config)
      if (on) {
        await api.favorite(mid)
        await recordFav(dir, { mid, ok: true, reason: '面板手动收藏', rule: 'manual' })
      } else {
        await api.unfavorite(mid)
        await recordFavUndo(dir, { mid, ok: true, reason: '面板手动取消收藏' })
      }
      stateCache = { at: 0, value: null }
      return { body: { ok: true, mid, favorited: on } }
    }),

    '/__weibo/risk': route(async () => {
      const dir = dataDirOf(config)
      const settings = await loadSettings(dir)
      const r = currentRisk(dir)
      return {
        body: {
          ok: true,
          cooling: Boolean(r.cooling),
          until: r.until || '',
          reason: r.reason || '',
          remainingMs: Number(r.remainingMs) || 0,
          cooldownMinutes: Number(settings.riskCooldownMinutes) || 30,
        },
      }
    }),

    '/__weibo/risk/clear': route(async () => {
      const dir = dataDirOf(config)
      clearRisk(dir, { by: 'manual' })
      const r = currentRisk(dir)
      stateCache = { at: 0, value: null }
      return { body: { ok: true, risk: r } }
    }),

    '/__weibo/runlog': route(async ({ req }) => {
      const url = new URL(req?.url ?? '/', 'http://127.0.0.1')
      const nRaw = Number(url.searchParams.get('n') || 20)
      const n = Math.max(1, Math.min(100, Number.isFinite(nRaw) ? Math.floor(nRaw) : 20))
      const entries = await readRunLog(dataDirOf(config), { limit: n })
      return { body: { ok: true, entries } }
    }),

    '/__weibo/archive': route(async ({ req }) => {
      const dir = dataDirOf(config)
      const url = new URL(req?.url ?? '/', 'http://127.0.0.1')
      const month = String(url.searchParams.get('month') ?? '').trim()
      const months = await listArchiveMonths(dir)
      if (month) {
        if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
          return { status: 400, body: { error: 'month 格式应为 YYYY-MM' } }
        }
        const r = await readArchive(dir, month)
        return { body: { ok: true, months, month, content: r.content, exists: r.exists } }
      }
      const latest = months[0] || ''
      const r = latest ? await readArchive(dir, latest) : { content: '', exists: false }
      return { body: { ok: true, months, month: latest, content: r.content, exists: latest ? r.exists : false } }
    }),

    '/__weibo/guard/verify': route(async ({ body }) => {
      const dir = dataDirOf(config)
      const rawLimit = Number(body?.limit)
      const limit = Number.isFinite(rawLimit) ? Math.max(1, Math.min(20, Math.floor(rawLimit))) : 5
      const st = await loadGuardState(dir)
      const answered = st.answered && typeof st.answered === 'object' ? st.answered : {}
      const all = Object.entries(answered)
        .map(([commentId, v]) => ({ commentId, ...(v && typeof v === 'object' ? v : {}) }))
        .filter((x) => x && typeof x === 'object')
      // 未复核/复核未通过的优先，其次按回复时间降序
      const prio = (x) => (x.verify && x.verify.ok === true ? 1 : 0)
      all.sort((a, b) => prio(a) - prio(b) || String(b.at ?? '').localeCompare(String(a.at ?? '')))
      const picked = all.slice(0, limit)
      const api = await getApi(config)
      const items = []
      let checked = 0
      let verified = 0
      let missing = 0
      let failed = 0
      let skipped = 0
      for (const a of picked) {
        const commentId = String(a.commentId ?? '')
        const mid = String(a.mid ?? '')
        const replyId = String(a.replyId ?? '')
        const text = String(a.text ?? '')
        if (!replyId && !text.trim()) {
          skipped++
          items.push({ commentId, mid, replyId, ok: false, found: false, skipped: true })
          continue
        }
        checked++
        const at = new Date().toISOString()
        try {
          const vr = await api.verifyReply({ mid, commentId, replyId, text })
          const verify = { ok: true, at, found: Boolean(vr?.found) }
          answered[commentId] = { ...(answered[commentId] && typeof answered[commentId] === 'object' ? answered[commentId] : {}), verify }
          verified++
          if (!verify.found) missing++
          await appendGuardLog(dir, {
            ts: at,
            type: 'verify',
            mid,
            commentId,
            replyId,
            ok: true,
            found: verify.found,
            manual: true,
          })
          items.push({ commentId, mid, replyId, ok: true, found: verify.found })
        } catch (e) {
          const msg = String(e?.message ?? e).slice(0, 200)
          answered[commentId] = {
            ...(answered[commentId] && typeof answered[commentId] === 'object' ? answered[commentId] : {}),
            verify: { ok: false, at, error: msg },
          }
          failed++
          await appendGuardLog(dir, {
            ts: at,
            type: 'verify',
            mid,
            commentId,
            replyId,
            ok: false,
            error: msg,
            manual: true,
          }).catch(() => {})
          items.push({ commentId, mid, replyId, ok: false, found: false, error: msg })
        }
      }
      st.answered = answered
      await saveGuardState(dir, st)
      stateCache = { at: 0, value: null }
      return { body: { ok: true, checked, verified, missing, failed, skipped, items } }
    }),
  }

  const disposers = []
  for (const [path, handler] of Object.entries(routes)) {
    try {
      const d = server.register({ kind: 'exact', path, handler })
      if (typeof d === 'function') disposers.push(d)
    } catch (e) {
      console.warn(`[weibo-tide] 注册路由 ${path} 失败：${e?.message ?? e}`)
    }
  }
  return () => {
    for (const d of disposers) {
      try {
        d()
      } catch {
        /* 卸载失败不影响主流程 */
      }
    }
  }
}
