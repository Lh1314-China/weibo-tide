/**
 * 日记 / 鱼说 / 日报：全用本地模板生成，不接模型，不编造不存在的内容。
 * 数据落盘：
 *   data/diary/<date>.md
 *   data/out/<date>.md
 *   data/say.txt
 * ============================================================================
 */
import { readFile, writeFile, mkdir, readdir } from 'node:fs/promises';
import { join } from 'node:path';

/** 本地时区的 YYYY-MM-DD（不用 toISOString 切片，那是 UTC） */
export function dayKey(d = new Date()) {
  const dt = d instanceof Date ? d : new Date(d);
  if (Number.isNaN(dt.getTime())) return '';
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const day = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

const oneLine = (s, n = 60) =>
  String(s ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, n);

export async function writeDiary(dataDir, date, text) {
  await mkdir(join(dataDir, 'diary'), { recursive: true });
  await writeFile(join(dataDir, 'diary', `${date}.md`), String(text ?? ''), 'utf8');
  return `${date}`;
}

export async function readDiary(dataDir, date) {
  try {
    return await readFile(join(dataDir, 'diary', `${date}.md`), 'utf8');
  } catch (e) {
    if (e.code === 'ENOENT') return '';
    throw e;
  }
}

/**
 * 生成日记（确定性模板）。
 * @param {{date:string, items?:any[], todayItems?:any[], replies?:number}} o
 */
export function generateDiary({ date, items = [], todayItems, replies } = {}) {
  const day = date || dayKey();
  const list = Array.isArray(todayItems)
    ? todayItems
    : Array.isArray(items)
      ? items
      : [];
  const total = list.length;
  if (total === 0) {
    return `# ${day}\n\n今天没去微博逛，风平浪静。\n`;
  }
  const picked = list.filter((x) => x && x.picked === true);
  const replyCount =
    typeof replies === 'number' && Number.isFinite(replies)
      ? Math.max(0, Math.floor(replies))
      : list.filter((x) => x && x.replied === true).length;

  const lines = [];
  lines.push(`# ${day}`);
  lines.push('');
  lines.push(`今天在微博看了 ${total} 条，挑中 ${picked.length} 条，回过 ${replyCount} 条。`);
  if (picked.length) {
    lines.push('');
    lines.push('## 挑中的');
    for (const p of picked) {
      const author = String(p?.author ?? '').trim() || '某位博主';
      lines.push(`- @${author}：${oneLine(p?.text, 60)}`);
    }
  }
  lines.push('');
  lines.push('微博上的风一阵一阵的，今天这些先收进潮里。');
  return lines.join('\n') + '\n';
}

/** 把月报归档文件拆成 [{ date, body }]；格式异常时尽量保住已有日期小节 */
function parseDigestSections(text) {
  const raw = String(text ?? '').replace(/\r\n/g, '\n');
  const lines = raw.split('\n');
  const sections = [];
  let cur = null;
  for (const line of lines) {
    const m = /^##\s+(\d{4}-\d{2}-\d{2})\s*$/.exec(line);
    if (m) {
      if (cur) sections.push({ date: cur.date, body: cur.lines.join('\n').trim() });
      cur = { date: m[1], lines: [] };
      continue;
    }
    if (cur) cur.lines.push(line);
  }
  if (cur) sections.push({ date: cur.date, body: cur.lines.join('\n').trim() });
  return sections;
}

function buildDigestText(month, sections) {
  const parts = [`# 微博潮 · 月报归档 ${month}`];
  for (const s of sections) {
    parts.push(`## ${s.date}\n\n${String(s.body ?? '').trim()}`);
  }
  return parts.join('\n\n') + '\n';
}

/**
 * 写 Markdown 日报到 data/out/<date>.md，同时归档进 data/digest/<YYYY-MM>.md。
 * 同一天重复写是幂等替换；新的一天追加；跨月写新文件。失败会抛出，不静默吞。
 * @param {{items?:any[], picked?:any[]|number, replies?:any[]|number}} o
 */
export async function writeReport(dataDir, date, { items = [], picked, replies } = {}) {
  const day = date || dayKey();
  const all = Array.isArray(items) ? items : [];
  const pickedList = Array.isArray(picked) ? picked : all.filter((x) => x && x.picked === true);
  const replyList = Array.isArray(replies) ? replies : [];
  const replyCount = typeof replies === 'number' ? replies : replyList.length;

  const lines = [];
  lines.push(`# 微博潮日报 · ${day}`);
  lines.push('');
  lines.push('## 数字');
  lines.push(`- 看过：${all.length} 条`);
  lines.push(`- 挑中：${pickedList.length} 条`);
  lines.push(`- 回复：${replyCount} 条`);
  lines.push('');
  lines.push('## 挑中的');
  if (pickedList.length === 0) {
    lines.push('- 今天没有挑中的。');
  } else {
    for (const p of pickedList) {
      const author = String(p?.author ?? '').trim() || '某位博主';
      const likes = Number(p?.likes ?? 0) || 0;
      const comments = Number(p?.comments ?? 0) || 0;
      lines.push(`- @${author}：${oneLine(p?.text, 80)}（赞 ${likes} · 评 ${comments}）`);
    }
  }
  lines.push('');
  lines.push('## 回复');
  if (replyList.length === 0) {
    lines.push('- 今天没有回复。');
  } else {
    for (const r of replyList) {
      const who = String(r?.uname ?? r?.author ?? '').trim();
      const quote = oneLine(r?.quote ?? r?.sourceText ?? '', 40);
      const text = oneLine(r?.text ?? '', 80);
      const mid = String(r?.mid ?? '');
      lines.push(`- ${who ? '@' + who : '某条评论'}：${text}${quote ? `（回「${quote}」）` : ''}${mid ? ` · mid ${mid}` : ''}`);
    }
  }
  const reportText = lines.join('\n') + '\n';
  await mkdir(join(dataDir, 'out'), { recursive: true });
  await writeFile(join(dataDir, 'out', `${day}.md`), reportText, 'utf8');

  // 月度归档：digest/<YYYY-MM>.md
  const dm = /^(\d{4}-\d{2})-\d{2}$/.exec(day);
  if (dm) {
    const month = dm[1];
    const dir = join(dataDir, 'digest');
    const file = join(dir, `${month}.md`);
    let existing = '';
    let exists = true;
    try {
      existing = await readFile(file, 'utf8');
    } catch (e) {
      if (e && e.code === 'ENOENT') exists = false;
      else throw e;
    }
    const sections = exists ? parseDigestSections(existing) : [];
    // 去掉日报的一级标题，归档小节里只留正文
    const bodyLines = reportText.replace(/\r\n/g, '\n').split('\n');
    if (bodyLines[0] && bodyLines[0].startsWith('# ')) bodyLines.shift();
    const body = bodyLines.join('\n').trim();
    const idx = sections.findIndex((s) => s.date === day);
    if (idx >= 0) sections[idx] = { date: day, body };
    else sections.push({ date: day, body });
    const text = buildDigestText(month, sections);
    await mkdir(dir, { recursive: true });
    await writeFile(file, text, 'utf8');
  }
  return `${day}`;
}

/** 列出可用的月报归档月份（降序） */
export async function listArchiveMonths(dataDir) {
  try {
    const entries = await readdir(join(dataDir, 'digest'), { withFileTypes: true });
    return entries
      .filter((d) => d && d.isFile() && /^\d{4}-\d{2}\.md$/.test(d.name))
      .map((d) => d.name.slice(0, 7))
      .sort()
      .reverse();
  } catch (e) {
    if (e && e.code === 'ENOENT') return [];
    throw e;
  }
}

/** 读某个月的归档内容；不存在返回 content:'' + exists:false */
export async function readArchive(dataDir, month) {
  const m = String(month ?? '').trim();
  if (!/^\d{4}-\d{2}$/.test(m)) return { month: m, content: '', exists: false };
  try {
    const content = await readFile(join(dataDir, 'digest', `${m}.md`), 'utf8');
    return { month: m, content, exists: true };
  } catch (e) {
    if (e && e.code === 'ENOENT') return { month: m, content: '', exists: false };
    throw e;
  }
}

/** 写鱼说：单行、≤60 字 */
export async function writeSay(dataDir, text) {
  const line = oneLine(text, 60);
  await mkdir(dataDir, { recursive: true });
  await writeFile(join(dataDir, 'say.txt'), line + '\n', 'utf8');
  return line;
}

export async function readSay(dataDir) {
  try {
    return (await readFile(join(dataDir, 'say.txt'), 'utf8')).trim();
  } catch (e) {
    if (e.code === 'ENOENT') return '';
    throw e;
  }
}

/** 从当天真实数据生成一句 ≤60 字的鱼说 */
export function makeSay({ items = [], date } = {}) {
  const list = Array.isArray(items) ? items : [];
  if (list.length === 0) return '今天没去微博逛，风平浪静。';
  const picked = list.filter((x) => x && x.picked === true);
  if (picked.length === 0) {
    return oneLine(`今天在微博看了 ${list.length} 条，暂时没挑中合眼的。`, 60);
  }
  const top = picked[picked.length - 1] || picked[0];
  const author = String(top?.author ?? '').trim() || '某位博主';
  const snippet = oneLine(top?.text, 20);
  const raw =
    picked.length === 1
      ? `今天在微博看了 ${list.length} 条，挑中 @${author}：${snippet}`
      : `今天在微博看了 ${list.length} 条，挑中 ${picked.length} 条，最中意 @${author}：${snippet}`;
  return oneLine(raw, 60);
}
