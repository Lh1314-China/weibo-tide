/**
 * 带理由的赞：每一笔点赞/取消都记账（data/likes.jsonl），理由必须说清楚。
 * 档位只决定阈值，不设硬上限；每个理由至少 6 个字。
 * ============================================================================
 */
import { appendFile, readFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { dayKey } from './diary.js';

const FILE = 'likes.jsonl';

/** 三档阈值：赞、评 两个都要过 */
export const LIKE_RULES = {
  strict: { likes: 5000, comments: 150, label: '严格档高互动' },
  standard: { likes: 1000, comments: 30, label: '标准档互动达标' },
  loose: { likes: 100, comments: 0, label: '宽松档值得一赞' },
};

function fieldOf(item, key) {
  const v = item?.stats?.[key] ?? item?.[key] ?? 0;
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

/**
 * 按档位判断值不值得赞。
 * @param {any} item 巡检帖子或 history 条目
 * @param {{likeRule?:string, likeRuleExtra?:string}} opts
 * @returns {{ok:boolean, reason:string}}
 */
export function judgeLike(item, { likeRule = 'standard', likeRuleExtra = '' } = {}) {
  const ruleName = Object.prototype.hasOwnProperty.call(LIKE_RULES, likeRule) ? likeRule : 'standard';
  const rule = LIKE_RULES[ruleName];
  const likes = fieldOf(item, 'likes');
  const comments = fieldOf(item, 'comments');
  const ok = likes >= rule.likes && comments >= rule.comments;
  if (!ok) return { ok: false, reason: '' };

  let reason = `${rule.label}：赞 ${likes} · 评 ${comments}`;
  const extra = String(likeRuleExtra ?? '').trim().slice(0, 300);
  if (extra) reason += `（${extra}）`;
  if (reason.length < 6) reason = `互动达标：赞 ${likes} · 评 ${comments}`;
  return { ok: true, reason };
}

/** 读点赞事件（坏行跳过，计数挂在 badLines 上） */
export async function readLikeEvents(dataDir) {
  let raw;
  try {
    raw = await readFile(join(dataDir, FILE), 'utf8');
  } catch (e) {
    if (e.code === 'ENOENT') {
      const empty = [];
      empty.badLines = 0;
      return empty;
    }
    throw e;
  }
  const out = [];
  let bad = 0;
  for (const line of raw.split(/\r?\n/)) {
    if (!line.trim()) continue;
    try {
      const obj = JSON.parse(line);
      if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
        bad++;
        continue;
      }
      out.push(obj);
    } catch {
      bad++;
    }
  }
  out.badLines = bad;
  return out;
}

async function appendEvent(dataDir, event) {
  const line = JSON.stringify(event);
  JSON.parse(line); // 写前复验
  await mkdir(dataDir, { recursive: true });
  await appendFile(join(dataDir, FILE), line + '\n', 'utf8');
  return event;
}

/** 每个 mid 看最后一条事件：最后是 like 且 ok=true 才算已赞 */
export async function likeState(dataDir) {
  const events = await readLikeEvents(dataDir);
  const last = new Map();
  for (const e of events) {
    if (!e || !e.mid) continue;
    // 收藏事件与点赞共用一个账本文件，计算点赞状态时忽略它们
    if (e.type === 'fav' || e.type === 'unfav') continue;
    last.set(String(e.mid), e);
  }
  const liked = new Set();
  for (const [mid, e] of last) {
    if (e.type === 'like' && e.ok === true) liked.add(mid);
  }
  const todayKey = dayKey(new Date());
  let today = 0;
  for (const e of events) {
    if (e.type !== 'like' || e.ok !== true) continue;
    const at = String(e.at ?? '');
    const d = new Date(at);
    if (!Number.isNaN(d.getTime()) && dayKey(d) === todayKey) today++;
  }
  return { liked, events, today };
}

export async function recordLike(dataDir, { mid, ok, reason = '', rule = '' } = {}) {
  return appendEvent(dataDir, {
    at: new Date().toISOString(),
    mid: String(mid ?? ''),
    ok: Boolean(ok),
    reason: String(reason ?? ''),
    rule: String(rule ?? ''),
    type: 'like',
  });
}

export async function recordUndo(dataDir, { mid, ok } = {}) {
  return appendEvent(dataDir, {
    at: new Date().toISOString(),
    mid: String(mid ?? ''),
    ok: Boolean(ok),
    type: 'undo',
  });
}

// ── 收藏记账（与点赞共用 likes.jsonl，事件 type=fav / unfav）─────────

/** 记录一次收藏尝试（成功/失败都记）；type:'fav' */
export async function recordFav(dataDir, { mid, ok = true, reason = '', rule = '' } = {}) {
  return appendEvent(dataDir, {
    at: new Date().toISOString(),
    mid: String(mid ?? ''),
    ok: Boolean(ok),
    reason: String(reason ?? ''),
    rule: String(rule ?? ''),
    type: 'fav',
  });
}

/** 记录一次取消收藏（type:'unfav'） */
export async function recordFavUndo(dataDir, { mid, ok = true, reason = '' } = {}) {
  return appendEvent(dataDir, {
    at: new Date().toISOString(),
    mid: String(mid ?? ''),
    ok: Boolean(ok),
    reason: String(reason ?? ''),
    type: 'unfav',
  });
}

/** 每个 mid 看最后一条收藏事件：最后是 fav 且 ok=true 才算已收藏 */
export async function favState(dataDir) {
  const events = await readLikeEvents(dataDir);
  const last = new Map();
  const decided = new Set();
  for (const e of events) {
    if (!e || !e.mid) continue;
    if (e.type !== 'fav' && e.type !== 'unfav') continue;
    const mid = String(e.mid);
    last.set(mid, e);
    decided.add(mid);
  }
  const faved = new Set();
  for (const [mid, e] of last) {
    if (e.type === 'fav' && e.ok === true) faved.add(mid);
  }
  const todayKey = dayKey(new Date());
  let today = 0;
  for (const e of events) {
    if (e.type !== 'fav' || e.ok !== true) continue;
    const at = String(e.at ?? '');
    const d = new Date(at);
    if (!Number.isNaN(d.getTime()) && dayKey(d) === todayKey) today++;
  }
  return { faved, decided, events, today };
}
