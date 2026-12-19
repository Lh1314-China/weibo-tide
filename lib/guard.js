/**
 * 评论区守护 + 圈地自萌。
 * 纪律：
 *   · 永远只做楼中楼回复（api.comment({mid, text, reply: commentId})），不发新楼
 *   · 不冒充号主：说明「号主这会儿在忙，我是微博小助手，先替他回一句」
 *   · 成功才记 answered 和进额度；失败如实记日志，不假装成功
 *   · 额度 0 = 不限，不设硬顶
 * ============================================================================
 */
import { appendFile, readFile, writeFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { dayKey } from './diary.js';
import * as realModel from './model.js';

const STATE_FILE = 'guard-state.json';
const LOG_FILE = 'guard-log.jsonl';
const MAX_ANSWERED = 2000;

/** 回复模板池（确定性取模，不用随机；不用黄色圆脸 emoji；≤100 字；不冒充号主） */
export const REPLY_TEMPLATES = [
  '号主这会儿在忙，我是微博小助手，先替他回一句：谢谢你来找他呀。',
  '号主这会儿在忙，我是微博小助手，先替他回一句：话我记下了，回头转告他。',
  '号主这会儿在忙，我是微博小助手，先替他回一句：欢迎来玩，等他回来细聊。',
  '号主这会儿在忙，我是微博小助手，先替他回一句：看到啦，谢谢你惦记。',
  '号主这会儿在忙，我是微博小助手，先替他回一句：收到，等他回来跟你说。',
];

const NEGATIVE = ['别来', '不要来', '别刷', '别叫', '滚'];
const WATER_RE =
  /^(?:哈+|h{2,}|嘿+|嘻+|呵+|6+|前排|沙发|路过|飘过|支持(?:一下|你)?|好的?|好吧|嗯+|哦+|啊+|收到|顶+|赞+|打卡|来了+)+$/i;
const AD_RE = /加群|微信|链接|https?:\/\/|http|代购|优惠|加v|vx/i;

function visibleChars(s) {
  // 去掉空白、标点、符号和 emoji，只留真正的内容字符
  return String(s ?? '')
    .replace(/[\p{Extended_Pictographic}\p{Emoji_Component}\uFE0F\u200D]/gu, '')
    .replace(/[\p{P}\p{S}\s]/gu, '');
}

/** 垃圾评论判定：空、纯表情/标点、长度<3、纯水、广告 */
// 2 字以内的短问候/直接问话不算纯水（实测：评论「在吗」曾被当纯水跳过）
const SHORT_OK_RE = /^(在吗|在不在|在嘛|在么|你好|您好|hi|hello)$/i;

export function isJunk(text) {
  const raw = String(text ?? '').trim();
  if (!raw) return true;
  const visible = visibleChars(raw);
  if (!visible) return true; // 纯表情/标点
  if (SHORT_OK_RE.test(visible)) return false;
  if ([...visible].length < 3) return true;
  if (WATER_RE.test(visible)) return true;
  if (AD_RE.test(raw)) return true;
  return false;
}

/** 是不是在邀请（含任一名字，且没有否定词） */
export function isInvite(text, names = []) {
  const s = String(text ?? '');
  if (!s.trim()) return false;
  if (NEGATIVE.some((w) => s.includes(w))) return false;
  const list = (Array.isArray(names) ? names : [names])
    .map((n) => String(n ?? '').trim())
    .filter(Boolean);
  if (!list.length) return false;
  const lower = s.toLowerCase();
  return list.some((n) => lower.includes(n.toLowerCase()));
}

function hasAtMe(text, names) {
  const s = String(text ?? '');
  if (!s.includes('@')) return false;
  const lower = s.toLowerCase();
  return names.some((n) => lower.includes('@' + n.toLowerCase()));
}

export function emptyGuardState() {
  return {
    day: '',
    repliesToday: 0,
    lastScan: '',
    lastResult: '',
    lastError: '',
    answered: {},
  };
}

/**
 * 读守护状态。文件不存在 = 首次，返回空状态；
 * 文件读坏/读不到其他错误一律抛错，不能当成「全都没回过」。
 */
export async function loadGuardState(dataDir) {
  try {
    const raw = await readFile(join(dataDir, STATE_FILE), 'utf8');
    let parsed;
    try {
      parsed = JSON.parse(raw);
    } catch (e) {
      throw new Error(`guard-state.json 解析失败：${e.message}`);
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('guard-state.json 结构不对（不是对象）');
    }
    const st = { ...emptyGuardState(), ...parsed };
    if (!st.answered || typeof st.answered !== 'object' || Array.isArray(st.answered)) st.answered = {};
    st.repliesToday = Number(st.repliesToday) || 0;
    const today = dayKey();
    if (st.day !== today) {
      st.day = today;
      st.repliesToday = 0;
    }
    return st;
  } catch (e) {
    if (e.code === 'ENOENT') return { ...emptyGuardState(), day: dayKey() };
    throw e;
  }
}

export async function saveGuardState(dataDir, st) {
  const out = { ...st, answered: { ...(st.answered || {}) } };
  const keys = Object.keys(out.answered);
  if (keys.length > MAX_ANSWERED) {
    const drop = keys.slice(0, keys.length - MAX_ANSWERED);
    for (const k of drop) delete out.answered[k];
  }
  const text = JSON.stringify(out, null, 2);
  JSON.parse(text); // 写前复验
  await mkdir(dataDir, { recursive: true });
  await writeFile(join(dataDir, STATE_FILE), text, 'utf8');
  return out;
}

export async function readGuardLog(dataDir) {
  let raw;
  try {
    raw = await readFile(join(dataDir, LOG_FILE), 'utf8');
  } catch (e) {
    if (e.code === 'ENOENT') return [];
    throw e;
  }
  const out = [];
  let bad = 0;
  for (const line of raw.split(/\r?\n/)) {
    if (!line.trim()) continue;
    try {
      const obj = JSON.parse(line);
      if (obj && typeof obj === 'object' && !Array.isArray(obj)) out.push(obj);
      else bad++;
    } catch {
      // 坏行跳过但计数，不静默吞整份文件
      bad++;
    }
  }
  out.badLines = bad;
  return out;
}

export async function appendGuardLog(dataDir, entry) {
  const line = JSON.stringify(entry);
  JSON.parse(line);
  await mkdir(dataDir, { recursive: true });
  await appendFile(join(dataDir, LOG_FILE), line + '\n', 'utf8');
  return entry;
}

async function appendGuardLogs(dataDir, entries) {
  const list = (entries || []).filter(Boolean);
  if (list.length === 0) return 0;
  const text = list
    .map((e) => {
      const line = JSON.stringify(e);
      JSON.parse(line);
      return line + '\n';
    })
    .join('');
  await mkdir(dataDir, { recursive: true });
  await appendFile(join(dataDir, LOG_FILE), text, 'utf8');
  return list.length;
}

function replyTextFor(index) {
  const t = REPLY_TEMPLATES[index % REPLY_TEMPLATES.length];
  return t.length <= 100 ? t : t.slice(0, 100);
}

/**
 * 跑一轮评论区守护。
 * @param {{api:any, dataDir:string, settings:object, force?:boolean, modelDeps?:object}} o
 */
export async function runGuard({ api, dataDir, settings, force = false, modelDeps }) {
  const md = { ...realModel, ...(modelDeps && typeof modelDeps === 'object' ? modelDeps : {}) };
  const cfgO = settings || {};
  if (!cfgO.guardOn && !force) {
    return { ok: false, skipped: 'guardOn=false' };
  }

  const cfg = await api.auth.fetchConfig();
  if (!cfg || !cfg.login) {
    throw new Error('守护：微博未登录，先去扫码（cookie 失效）');
  }
  const uid = String(cfg.uid ?? '');

  const st = await loadGuardState(dataDir); // 读坏会在这里抛错
  const today = dayKey();
  if (st.day !== today) {
    st.day = today;
    st.repliesToday = 0;
  }

  const me = await api.user(uid);
  const ownName = String(me?.name ?? '');
  const scope = Math.min(10, Math.max(1, Math.floor(Number(cfgO.guardScope) || 1)));
  const posts = Array.isArray(me?.recent) ? me.recent.slice(0, scope) : [];

  // 圈地自萌的“邀请名”：用户在设置里绑定的 mentionName + 当前账号昵称
  const names = [cfgO.mentionName, ownName]
    .map((s) => String(s ?? '').trim())
    .filter(Boolean);
  const whitelist = new Set(
    (Array.isArray(cfgO.guardWhitelist) ? cfgO.guardWhitelist : []).map((s) => String(s).trim()).filter(Boolean),
  );
  if (String(cfgO.mentionUid ?? '').trim()) whitelist.add(String(cfgO.mentionUid).trim());
  // 私信收件人（号主）的评论也算邀请：号主在自己微博下说一句「在吗」不该被当路人
  if (String(cfgO.dmUid ?? '').trim()) whitelist.add(String(cfgO.dmUid).trim());

  const mode = ['off', 'circle', 'comment'].includes(cfgO.commentMode) ? cfgO.commentMode : 'off';
  const skipped = { junk: 0, self: 0, seen: 0, notWhitelist: 0 };
  const seenInRun = new Set();
  const candidates = [];
  let totalComments = 0;

  for (const post of posts) {
    const mid = String(post?.mid ?? '');
    if (!mid) continue;
    const r = await api.comments(mid, { count: 30 });
    const items = Array.isArray(r?.items) ? r.items : [];
    for (const c of items) {
      totalComments++;
      const commentId = String(c?.id ?? '');
      if (!commentId) continue;
      const cUid = String(c?.uid ?? '');
      const text = String(c?.text ?? '');

      if (uid && cUid === uid) {
        skipped.self++;
        continue;
      }
      if (st.answered[commentId]) {
        skipped.seen++;
        continue;
      }
      // 直接点名邀请（如账号名 / mentionName）哪怕只有两个字，也不算纯水
      const invite = isInvite(text, names);
      if (isJunk(text) && !invite && !whitelist.has(cUid)) {
        skipped.junk++;
        continue;
      }
      if (seenInRun.has(commentId)) {
        skipped.seen++;
        continue;
      }
      seenInRun.add(commentId);

      let eligible = false;
      if (mode === 'off') {
        eligible = false;
      } else if (mode === 'circle') {
        // 白名单 UID（含 mentionUid / dmUid）的评论也算邀请，否则圈地自萌里 mentionUid 永远失效
        eligible = invite || whitelist.has(cUid);
      } else if (mode === 'comment') {
        eligible =
          invite ||
          Boolean(cfgO.guardOwnAll) ||
          whitelist.has(cUid) ||
          hasAtMe(text, names);
      }
      if (!eligible) {
        skipped.notWhitelist++;
        continue;
      }
      candidates.push({
        mid,
        commentId,
        uid: cUid,
        uname: String(c?.user ?? ''),
        text,
      });
    }
  }

  const scanTs = new Date().toISOString();
  const queueEntries = candidates.map((c) => ({
    ts: scanTs,
    type: 'queue',
    mid: c.mid,
    commentId: c.commentId,
    uname: c.uname,
    text: c.text,
  }));

  // 额度：每轮 guardPerRound、每天 guardDailyCap；0 = 不限
  // 额度只按「成功」扣；失败的尝试不写 answered、不占每轮/每日额度
  const perRound = Math.max(0, Math.floor(Number(cfgO.guardPerRound) || 0));
  const dailyCap = Math.max(0, Math.floor(Number(cfgO.guardDailyCap) || 0));

  const replies = [];
  const replyEntries = [];
  const errors = [];
  let replied = 0;
  let failed = 0;
  let attemptIndex = 0;

  const useSmartReply = Boolean(cfgO.modelOn) && Boolean(cfgO.smartReply);

  for (const cand of candidates) {
    if (perRound > 0 && replied >= perRound) break;
    if (dailyCap > 0 && st.repliesToday >= dailyCap) break;
    const template = replyTextFor(attemptIndex++);
    let text = template;
    let ai = false;
    let aiError = '';
    if (useSmartReply) {
      try {
        const model = md.resolveModel(cfgO);
        const system = [
          '你是这个微博账号的 AI 小助手，此刻替号主在自己的微博评论区回一句。',
          '不能冒充号主本人，要表明你是小助手 / 号主这会儿在忙；公开回复里不要提号主的真名，称「号主」即可。',
          '不超过 60 字；只输出回复正文（不要引号、前缀、解释）。',
          '不编造事实、不承诺做不到的事；不用黄色圆脸 emoji；对方是提问就简短接住。',
        ].join('\n');
        const user = `对方昵称：${cand.uname}\n对方评论：${cand.text}\n模式：${mode === 'circle' ? '圈地自萌' : '普通评论'}`;
        const r = await md.chat(model, { system, user, maxTokens: 200, temperature: 0.4 });
        const t = String(r?.text ?? '').trim();
        if (!t) throw new Error('模型返回空内容');
        text = t.length > 100 ? t.slice(0, 100) : t;
        ai = true;
      } catch (e) {
        aiError = String(e?.message ?? e);
        errors.push('AI 回复失败：' + aiError);
        text = template;
      }
    }
    const aiFields = useSmartReply ? { ai, ...(aiError ? { aiError } : {}) } : {};
    const ts = new Date().toISOString();
    try {
      const posted = await api.comment({ mid: cand.mid, text, reply: cand.commentId });
      const replyId = String(posted?.id ?? '').trim();
      replied++;
      st.repliesToday += 1;
      st.answered[cand.commentId] = { at: ts, mid: cand.mid, replyId, text };
      replies.push({
        mid: cand.mid,
        commentId: cand.commentId,
        uname: cand.uname,
        text,
        ok: true,
        ...(replyId ? { replyId } : {}),
        ...aiFields,
      });
      replyEntries.push({
        ts,
        type: 'reply',
        mid: cand.mid,
        commentId: cand.commentId,
        ok: true,
        text,
        ...(replyId ? { replyId } : {}),
        ...aiFields,
      });
      // 自动复核：只影响 verify 记录，失败/异常绝不回滚已成功的回复
      if (cfgO.verifyReplies !== false && typeof api.verifyReply === 'function' && (replyId || text)) {
        const vat = new Date().toISOString();
        let verify;
        try {
          const vr = await api.verifyReply({
            mid: cand.mid,
            commentId: cand.commentId,
            replyId,
            text,
          });
          verify = { ok: true, at: vat, found: Boolean(vr?.found) };
        } catch (ve) {
          verify = { ok: false, at: vat, error: String(ve?.message ?? ve).slice(0, 200) };
        }
        st.answered[cand.commentId].verify = verify;
        replyEntries.push({
          ts: vat,
          type: 'verify',
          mid: cand.mid,
          commentId: cand.commentId,
          replyId,
          ok: verify.ok,
          ...(verify.ok ? { found: verify.found } : { error: verify.error }),
        });
      }
    } catch (e) {
      const msg = String(e?.message ?? e);
      failed++;
      errors.push(msg);
      replies.push({
        mid: cand.mid,
        commentId: cand.commentId,
        uname: cand.uname,
        text,
        ok: false,
        error: msg,
        ...aiFields,
      });
      replyEntries.push({
        ts,
        type: 'reply',
        mid: cand.mid,
        commentId: cand.commentId,
        ok: false,
        text,
        error: msg,
        ...aiFields,
      });
    }
  }

  const queued = candidates.length;
  const scanEntry = {
    ts: scanTs,
    type: 'scan',
    posts: posts.length,
    comments: totalComments,
    queued,
    skipped: { ...skipped },
  };

  st.lastScan = scanTs;
  st.lastResult = `扫 ${posts.length} 帖 ${totalComments} 评 → 待回 ${queued} → 回了 ${replied}（失败 ${failed}）`;
  st.lastError = errors.join('；');

  await appendGuardLogs(dataDir, [scanEntry, ...queueEntries, ...replyEntries]);
  await saveGuardState(dataDir, st);

  return {
    ok: true,
    scanned: { posts: posts.length, comments: totalComments },
    queued,
    replied,
    failed,
    skipped,
    replies,
  };
}
