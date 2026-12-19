/**
 * 记忆层：memory.jsonl 一行一条，append-only。
 * 只记「收录了什么」，不做摘要；摘要交给 cortex 或用户自己。
 */
import { appendFile, readFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { dayKey } from './diary.js';

const FILE = 'memory.jsonl';

export async function appendMemory(dataDir, entry) {
  await mkdir(dataDir, { recursive: true });
  await appendFile(join(dataDir, FILE), JSON.stringify(entry) + '\n', 'utf8');
}

export async function readMemory(dataDir, limit = 50) {
  try {
    const raw = await readFile(join(dataDir, FILE), 'utf8');
    const lines = raw.split('\n').filter((l) => l.trim());
    const tail = limit > 0 ? lines.slice(-limit) : lines;
    const out = [];
    for (const l of tail) {
      try {
        out.push(JSON.parse(l));
      } catch {
        // 坏行跳过但记数，不静默吞整份文件
        out.push({ _badLine: l.slice(0, 120) });
      }
    }
    return out;
  } catch (e) {
    if (e.code === 'ENOENT') return [];
    throw e;
  }
}

/** 已经收过的 mid 集合，用来判重 */
export async function knownMids(dataDir) {
  const list = await readMemory(dataDir, 5000);
  const set = new Set();
  for (const x of list) {
    if (x && x.mid) set.add(String(x.mid));
  }
  return set;
}

export async function memoryStats(dataDir) {
  const list = await readMemory(dataDir, 0);
  const today = dayKey(new Date());
  const todayCount = list.filter((x) => {
    const at = String(x?.at || '');
    return at && dayKey(at) === today;
  }).length;
  return { total: list.length, today: todayCount };
}
