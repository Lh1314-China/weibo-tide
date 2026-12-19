/**
 * 看过墙（history.jsonl）：巡检看过的每一条都在这里，挑中的和跳过的都记。
 * 一行一条：
 * {mid, date, at, author, text, likes, comments, reposts, pics, keyword, picked, skipReason, source}
 * ============================================================================
 */
import { appendFile, readFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { readMemory as memoryRead } from './memory.js';
import { dayKey } from './diary.js';

const FILE = 'history.jsonl';

function toEntry(e, fallbackDate = '') {
  const at = String(e?.at ?? '');
  // 本地时区日期（不能用 at.slice(0,10)，那是 UTC，凌晨会差一天）
  const date = String(e?.date ?? '') || dayKey(at) || fallbackDate;
  return {
    mid: String(e?.mid ?? ''),
    date,
    at,
    author: String(e?.author ?? ''),
    text: String(e?.text ?? ''),
    likes: Number(e?.likes ?? 0) || 0,
    comments: Number(e?.comments ?? 0) || 0,
    reposts: Number(e?.reposts ?? 0) || 0,
    pics: Array.isArray(e?.pics) ? e.pics.map(String) : [],
    keyword: String(e?.keyword ?? ''),
    picked: Boolean(e?.picked),
    skipReason: String(e?.skipReason ?? ''),
    source: String(e?.source ?? 'auto'),
  };
}

/** 追加历史条目；空数组不写文件 */
export async function appendHistory(dataDir, entries) {
  const list = Array.isArray(entries) ? entries : [];
  if (list.length === 0) return 0;
  await mkdir(dataDir, { recursive: true });
  const lines = list.map((e) => {
    const line = JSON.stringify(e);
    JSON.parse(line); // 复验：坏对象宁可抛错也不写进文件
    return line + '\n';
  });
  await appendFile(join(dataDir, FILE), lines.join(''), 'utf8');
  return list.length;
}

/**
 * 读 history。跳过坏行并计数（计数挂在返回数组的 badLines 属性上），
 * 不静默整份丢。limit>0 返回最后 limit 条；按时间旧→新。
 */
export async function readHistory(dataDir, limit = 0) {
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
  const lines = raw.split(/\r?\n/).filter((l) => l.trim());
  const out = [];
  let bad = 0;
  for (const line of lines) {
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
  // 按时间旧→新（稳定排序，at 相同的保持原顺序）
  out.sort((a, b) => {
    const ta = Date.parse(a?.at ?? '') || 0;
    const tb = Date.parse(b?.at ?? '') || 0;
    return ta - tb;
  });
  const sliced = limit > 0 ? out.slice(-limit) : out;
  sliced.badLines = bad;
  return sliced;
}

/** history + memory 两边的 mid 并集 */
export async function knownMids(dataDir) {
  const set = new Set();
  const h = await readHistory(dataDir);
  for (const x of h) if (x && x.mid) set.add(String(x.mid));
  const m = await memoryRead(dataDir, 0);
  for (const x of m) if (x && x.mid) set.add(String(x.mid));
  return set;
}

/** 把 memory.jsonl 里还没进过 history 的条目补进 history（幂等） */
export async function backfillFromMemory(dataDir) {
  const mem = await memoryRead(dataDir, 0);
  const have = new Set((await readHistory(dataDir)).map((x) => String(x.mid)));
  const add = [];
  for (const m of mem) {
    const mid = String(m?.mid ?? '');
    if (!mid || have.has(mid)) continue;
    have.add(mid);
    add.push(
      toEntry(
        {
          mid,
          date: dayKey(m?.at ?? ''),
          at: m?.at ?? '',
          author: m?.author ?? '',
          text: m?.text ?? '',
          likes: m?.likes,
          comments: m?.comments,
          reposts: m?.reposts,
          pics: m?.pics,
          keyword: m?.keyword ?? '',
          picked: true,
          skipReason: '',
          source: 'legacy',
        },
        dayKey(m?.at ?? ''),
      ),
    );
  }
  if (add.length) await appendHistory(dataDir, add);
  return add.length;
}

/** 复用 memory.js 的读法，统一默认 100 条 */
export async function readMemory(dataDir, limit = 100) {
  return memoryRead(dataDir, limit);
}

export { toEntry };
