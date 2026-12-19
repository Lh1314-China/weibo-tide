/**
 * 运行日志：每次巡检/运行写一行 JSON（run-log.jsonl），最多保留最近 200 行。
 * 只记录运行摘要（数量、耗时、结果、错误、模型线路名），不记录密钥或 cookie。
 * 读坏行跳过不崩溃；写失败抛出，由调用方决定怎么如实报告。
 * ============================================================================
 */
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';

export const RUN_LOG_FILE = 'run-log.jsonl';
export const RUN_LOG_MAX = 200;

/**
 * 追加运行日志，超过 200 行保留最近 200 行（坏行丢弃，不崩溃）。
 */
export async function appendRunLog(dataDir, entry) {
  const dir = String(dataDir ?? '').trim();
  if (!dir) throw new Error('缺 dataDir，无法写运行日志');
  const line = JSON.stringify(entry);
  JSON.parse(line); // 写前复验
  const file = join(dir, RUN_LOG_FILE);
  let lines = [];
  try {
    const raw = await readFile(file, 'utf8');
    for (const ln of raw.split(/\r?\n/)) {
      if (!ln.trim()) continue;
      try {
        const obj = JSON.parse(ln);
        if (obj && typeof obj === 'object' && !Array.isArray(obj)) lines.push(ln);
      } catch {
        /* 坏行跳过 */
      }
    }
  } catch (e) {
    if (!e || e.code !== 'ENOENT') throw e;
  }
  lines.push(line);
  if (lines.length > RUN_LOG_MAX) lines = lines.slice(-RUN_LOG_MAX);
  await mkdir(dir, { recursive: true });
  await writeFile(file, lines.join('\n') + '\n', 'utf8');
  return entry;
}

/**
 * 读运行日志（最新在前）。坏行跳过；文件不存在返回 []。
 * @param {string} dataDir
 * @param {{limit?:number}} [opts]
 */
export async function readRunLog(dataDir, { limit = 20 } = {}) {
  const dir = String(dataDir ?? '').trim();
  if (!dir) return [];
  let raw;
  try {
    raw = await readFile(join(dir, RUN_LOG_FILE), 'utf8');
  } catch (e) {
    if (e && e.code === 'ENOENT') return [];
    throw e;
  }
  const out = [];
  for (const ln of raw.split(/\r?\n/)) {
    if (!ln.trim()) continue;
    try {
      const obj = JSON.parse(ln);
      if (obj && typeof obj === 'object' && !Array.isArray(obj)) out.push(obj);
    } catch {
      /* 坏行跳过 */
    }
  }
  const nRaw = Number(limit);
  const n = Number.isFinite(nRaw) && nRaw > 0 ? Math.floor(nRaw) : 20;
  return out.slice(-n).reverse();
}
