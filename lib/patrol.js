/**
 * 自动巡检：按关键词（或热门流）逛一圈，挑几条收进 memory.jsonl。
 * ============================================================================
 * 纪律：
 *   · 不设硬上限 —— 数字是用户自己的节奏；0 表示不限
 *   · 判重靠 mid（history + memory 并集），不重复收录
 *   · 每轮都写状态（lastRun/lastResult），失败写 lastError，面板能看到
 *   · 看过的进 history.jsonl，日记/日报/鱼说都从真实数据生成
 * ============================================================================
 */
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { appendMemory, memoryStats } from './memory.js';
import { appendHistory, readHistory, knownMids, backfillFromMemory } from './history.js';
import { dayKey, generateDiary, writeDiary, writeReport, writeSay, makeSay } from './diary.js';
import { judgeLike, likeState, recordLike, favState, recordFav } from './likes.js';
import { readGuardLog } from './guard.js';
import { appendRunLog } from './runlog.js';
import * as realModel from './model.js';

const STATE = 'patrol-state.json';

export const EMPTY_STATE = {
  day: '',
  runsToday: 0,
  pickedToday: 0,
  lastRun: '',
  lastResult: '',
  lastError: '',
  history: [],
};

/** 本地日期 YYYY-MM-DD */
export function todayStr() {
  return dayKey(new Date());
}

export async function loadPatrolState(dataDir) {
  try {
    const raw = await readFile(join(dataDir, STATE), 'utf8');
    const parsed = JSON.parse(raw);
    const st = { ...EMPTY_STATE, ...parsed };
    // 跨天：计数归零
    if (st.day !== todayStr()) {
      st.day = todayStr();
      st.runsToday = 0;
      st.pickedToday = 0;
    }
    if (!Array.isArray(st.history)) st.history = [];
    return st;
  } catch (e) {
    if (e.code === 'ENOENT') return { ...EMPTY_STATE, day: todayStr() };
    return { ...EMPTY_STATE, day: todayStr(), lastError: `巡检状态读取失败：${e.message}` };
  }
}

export async function savePatrolState(dataDir, st) {
  await mkdir(dataDir, { recursive: true });
  // history 只留最近 20 条
  if (Array.isArray(st.history) && st.history.length > 20) st.history = st.history.slice(-20);
  await writeFile(join(dataDir, STATE), JSON.stringify(st, null, 2), 'utf8');
  return st;
}

const oneLine = (s, n = 300) =>
  String(s ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, n);

/**
 * 跑一轮。
 * @param {{api:any, dataDir:string, settings:object, maxPick?:number, manual?:boolean, modelDeps?:object}} o
 */
export async function runPatrol({ api, dataDir, settings, maxPick, manual = false, modelDeps }) {
  const startedAt = Date.now();
  const md = { ...realModel, ...(modelDeps && typeof modelDeps === 'object' ? modelDeps : {}) };
  const st = await loadPatrolState(dataDir);
  const today = todayStr();
  st.day = today;

  /** 运行日志里的模型线路名（只记 provider/model/来源，不含密钥）；拿不到就记 null */
  const modelTag = () => {
    if (!settings?.modelOn) return null;
    try {
      const m = md.resolveModel(settings, undefined, dataDir);
      return {
        provider: String(m?.provider ?? ''),
        model: String(m?.model ?? ''),
        routeSource: String(m?.routeSource ?? ''),
      };
    } catch {
      return null;
    }
  };
  /** 巡检结束时写运行日志；写失败不把巡检变失败，把错误如实挂到 logError 上 */
  const writeRunLog = async (out, summary) => {
    const entry = {
      ts: new Date(startedAt).toISOString(),
      kind: 'patrol',
      manual: Boolean(manual),
      durationMs: Date.now() - startedAt,
      ...summary,
      model: modelTag(),
    };
    try {
      await appendRunLog(dataDir, entry);
      return '';
    } catch (e) {
      const msg = String(e?.message ?? e);
      console.warn('[weibo-tide] 写运行日志失败：' + msg);
      if (out && typeof out === 'object') out.logError = msg;
      return msg;
    }
  };

  const dayMax = Number(settings.pickPerDay) || 0;
  const left = dayMax > 0 ? Math.max(0, dayMax - st.pickedToday) : Number.POSITIVE_INFINITY;
  const roundMax = Number(settings.pickPerRound) || 0;
  const cap = Math.min(roundMax, left, Number.isFinite(maxPick) ? maxPick : Number.POSITIVE_INFINITY);

  if (cap <= 0) {
    st.lastResult = dayMax > 0 && left <= 0 ? '今天的额度用完了' : '每轮上限是 0，没挑';
    await savePatrolState(dataDir, st);
    const stats = await memoryStats(dataDir);
    const early = {
      ...st,
      picked: 0,
      pool: 0,
      fresh: 0,
      skipped: 0,
      liked: [],
      faved: [],
      errors: [],
      stats,
    };
    await writeRunLog(early, {
      pool: 0,
      fresh: 0,
      picked: 0,
      skipped: 0,
      errors: [],
      liked: 0,
      faved: 0,
      result: st.lastResult,
    });
    return early;
  }

  // 把旧 memory 里没进过 history 的条目补进来看过墙（幂等）
  await backfillFromMemory(dataDir);

  // ① 素材
  const pool = [];
  const errors = [];
  const kws = Array.isArray(settings.keywords) ? settings.keywords.filter(Boolean) : [];

  if (kws.length) {
    for (const kw of kws.slice(0, 5)) {
      try {
        const r = await api.search(kw, { sort: 'realtime' });
        for (const p of r) pool.push({ ...p, _kw: kw });
      } catch (e) {
        errors.push(`搜索「${kw}」失败：${e.message}`);
      }
    }
  } else {
    try {
      const r = await api.hotFeed();
      for (const p of r) pool.push({ ...p, _kw: '(热门流)' });
    } catch (e) {
      errors.push(`热门流失败：${e.message}`);
    }
  }

  // ② 判重（history + memory 并集）
  const known = await knownMids(dataDir);
  const fresh = [];
  const seen = new Set();
  const source = manual ? 'manual' : 'auto';
  for (const p of pool) {
    const mid = String(p?.mid ?? '');
    if (!mid || known.has(mid) || seen.has(mid)) continue;
    seen.add(mid);
    fresh.push({ ...p, mid, source });
  }

  // ③ 挑：默认按赞数排取前 cap 条；开了模型智能则交给模型挑 / 写价值判断
  fresh.sort((a, b) => (b.stats?.likes || 0) - (a.stats?.likes || 0));
  const smartPickOn = Boolean(settings.modelOn) && Boolean(settings.smartPick);
  const valueNoteOn = Boolean(settings.modelOn) && Boolean(settings.valueNote);
  const aiActive = smartPickOn || valueNoteOn;
  const aiMeta = new Map(); // mid -> { aiReason, valueNote }
  const clipText = (v, n) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
  const candidateList = fresh.slice(0, 20).map((p, index) => ({
    index,
    mid: String(p.mid),
    author: String(p.user?.name ?? ''),
    text: oneLine(p.text ?? '', 180),
    likes: Number(p.stats?.likes ?? 0) || 0,
    comments: Number(p.stats?.comments ?? 0) || 0,
    keyword: String(p._kw ?? ''),
  }));
  const candidateMids = new Set(candidateList.map((c) => c.mid));
  let picked = [];
  let modelPickedOk = false;
  let valueNoteOk = false;

  if (aiActive && smartPickOn) {
    try {
      const model = md.resolveModel(settings);
      const system = [
        `你是微博潮的挑帖助手。使用者的口味 / 关注方向：${model.taste}`,
        `按信息价值、技术直觉挑内容，不编造；符合口味就收下，最多 ${cap} 条，不必硬凑但也别过分保守；有明显信息价值/技术看点就选；不要只看赞数。`,
        valueNoteOn
          ? '只回 JSON，格式：{"picks":[{"index":0,"reason":"为什么挑它（≤40字）","value":"价值判断（≤50字）"}]}'
          : '只回 JSON，格式：{"picks":[{"index":0,"reason":"为什么挑它（≤40字）"}]}',
        `index 是候选列表里的 index；最多挑 ${cap} 条；没有合眼的就返回空数组。`,
      ].join('\n');
      const user = JSON.stringify({ taste: model.taste, candidates: candidateList });
      const r = await md.chat(model, { system, user, maxTokens: 800, temperature: 0.2 });
      const parsed = md.extractJson(r?.text);
      if (!parsed || !Array.isArray(parsed.picks)) {
        throw new Error('模型返回缺少 picks 数组');
      }
      const used = new Set();
      const chosen = [];
      for (const item of parsed.picks) {
        const idx = Number(item?.index);
        if (!Number.isInteger(idx) || idx < 0 || idx >= candidateList.length) continue;
        if (used.has(idx)) continue;
        used.add(idx);
        const c = candidateList[idx];
        chosen.push({
          mid: c.mid,
          aiReason: clipText(item?.reason, 40),
          valueNote: valueNoteOn ? clipText(item?.value, 50) : '',
        });
        if (chosen.length >= cap) break;
      }
      if (parsed.picks.length > 0 && chosen.length === 0) {
        throw new Error('模型返回的 picks 没有合法 index');
      }
      modelPickedOk = true;
      picked = chosen.map((x) => fresh.find((p) => String(p.mid) === x.mid)).filter(Boolean);
      for (const x of chosen) {
        aiMeta.set(x.mid, { aiReason: x.aiReason, valueNote: x.valueNote });
      }
    } catch (e) {
      errors.push('模型挑选失败：' + String(e?.message ?? e));
      picked = fresh.slice(0, cap);
    }
  } else if (aiActive && valueNoteOn) {
    picked = fresh.slice(0, cap);
    if (picked.length > 0) {
      try {
        const model = md.resolveModel(settings);
        const system = [
          `你是微博潮的技术直觉助手。使用者的口味 / 关注方向：${model.taste}`,
          '给每条内容写一句价值判断：信息价值、技术看点、可信度或坑，≤50 字，不编造。',
          '只回 JSON，格式：{"notes":[{"index":0,"value":"..."}]}；index 是给定列表里的序号。',
        ].join('\n');
        const user = JSON.stringify({
          taste: model.taste,
          items: picked.map((p, index) => ({
            index,
            mid: String(p.mid),
            author: String(p.user?.name ?? ''),
            text: oneLine(p.text ?? '', 180),
            likes: Number(p.stats?.likes ?? 0) || 0,
            comments: Number(p.stats?.comments ?? 0) || 0,
            keyword: String(p._kw ?? ''),
          })),
        });
        const r = await md.chat(model, { system, user, maxTokens: 600, temperature: 0.2 });
        const parsed = md.extractJson(r?.text);
        if (!parsed || !Array.isArray(parsed.notes)) {
          throw new Error('模型返回缺少 notes 数组');
        }
        for (const item of parsed.notes) {
          const idx = Number(item?.index);
          if (!Number.isInteger(idx) || idx < 0 || idx >= picked.length) continue;
          const mid = String(picked[idx].mid);
          const prev = aiMeta.get(mid) || { aiReason: '', valueNote: '' };
          aiMeta.set(mid, { ...prev, valueNote: clipText(item?.value, 50) });
        }
        valueNoteOk = true;
      } catch (e) {
        errors.push('价值判断失败：' + String(e?.message ?? e));
      }
    }
  } else {
    picked = fresh.slice(0, cap);
  }
  const pickedMids = new Set(picked.map((p) => String(p.mid)));

  // ⑤ 长文补全（只对挑中的；失败计入 errors 不打断整轮）
  const fullText = new Map();
  if (settings.longText) {
    for (const p of picked) {
      try {
        const detail = await api.status(String(p.mid));
        if (detail && typeof detail.text === 'string' && detail.text.trim()) {
          fullText.set(String(p.mid), detail.text);
        }
      } catch (e) {
        errors.push(`补全文 ${p.mid} 失败：${String(e?.message ?? e)}`);
      }
    }
  }

  // ④ 落盘：所有 fresh 写 history；picked 按设置写 memory
  const at = new Date().toISOString();
  const textOf = (p) => {
    const mid = String(p.mid);
    const full = fullText.get(mid);
    return oneLine(full ?? p.text ?? '', 300);
  };
  const historyEntries = fresh.map((p) => {
    const mid = String(p.mid);
    const isPicked = pickedMids.has(mid);
    let skipReason = '超出本轮上限';
    if (isPicked) skipReason = '';
    else if (modelPickedOk) skipReason = candidateMids.has(mid) ? '模型没看中' : '超出本轮上限';
    const base = {
      mid,
      date: today,
      at,
      author: p.user?.name ?? '',
      text: textOf(p),
      likes: Number(p.stats?.likes ?? 0) || 0,
      comments: Number(p.stats?.comments ?? 0) || 0,
      reposts: Number(p.stats?.reposts ?? 0) || 0,
      pics: Array.isArray(p.pics) ? p.pics : [],
      keyword: String(p._kw ?? ''),
      picked: isPicked,
      skipReason,
      source,
    };
    if (aiActive && isPicked) {
      const meta = aiMeta.get(mid) || {};
      base.aiReason = String(meta.aiReason ?? '');
      base.valueNote = String(meta.valueNote ?? '');
    }
    return base;
  });
  await appendHistory(dataDir, historyEntries);

  if (settings.rememberTo !== 'none') {
    for (const p of picked) {
      const entry = historyEntries.find((h) => h.mid === String(p.mid));
      const memEntry = {
        at,
        mid: String(p.mid),
        author: p.user?.name ?? '',
        keyword: p._kw,
        likes: entry?.likes ?? 0,
        comments: entry?.comments ?? 0,
        text: entry?.text ?? textOf(p),
      };
      if (aiActive) {
        memEntry.aiReason = String(entry?.aiReason ?? '');
        memEntry.valueNote = String(entry?.valueNote ?? '');
      }
      await appendMemory(dataDir, memEntry);
    }
  }

  // ⑥ 点赞（带理由；受每轮/每日额度限制；0 = 不限）
  const liked = [];
  if (settings.likeOn) {
    const lstate = await likeState(dataDir);
    let todayLiked = lstate.today;
    const perRound = Math.max(0, Number(settings.likePerRound) || 0);
    const perDay = Math.max(0, Number(settings.likePerDay) || 0);
    let roundUsed = 0;
    for (const p of picked) {
      const mid = String(p.mid);
      if (lstate.liked.has(mid)) continue;
      if (perRound > 0 && roundUsed >= perRound) break;
      if (perDay > 0 && todayLiked >= perDay) break;
      const rule = settings.likeRule || 'standard';
      const judge = judgeLike(p, { likeRule: rule, likeRuleExtra: settings.likeRuleExtra });
      if (!judge.ok) continue;
      try {
        await api.like(mid);
        await recordLike(dataDir, { mid, ok: true, reason: judge.reason, rule });
        lstate.liked.add(mid);
        roundUsed++;
        todayLiked++;
        liked.push({ mid, ok: true, reason: judge.reason, rule });
      } catch (e) {
        const msg = String(e?.message ?? e);
        await recordLike(dataDir, { mid, ok: false, reason: judge.reason, rule });
        errors.push(`点赞 ${mid} 失败：${msg}`);
        liked.push({ mid, ok: false, reason: judge.reason, rule, error: msg });
      }
    }
  }

  // ⑥b 收藏：独立于 likeOn；同样按 likeRule 判定，额度每轮/每日（0 = 不限）
  const faved = [];
  if (settings.favOn) {
    const fstate = await favState(dataDir);
    let todayFaved = fstate.today;
    const perRound = Math.max(0, Number(settings.favPerRound) || 0);
    const perDay = Math.max(0, Number(settings.favPerDay) || 0);
    let roundUsed = 0;
    for (const p of picked) {
      const mid = String(p.mid);
      if (fstate.faved.has(mid)) continue;
      if (perRound > 0 && roundUsed >= perRound) break;
      if (perDay > 0 && todayFaved >= perDay) break;
      const rule = settings.likeRule || 'standard';
      const judge = judgeLike(p, { likeRule: rule, likeRuleExtra: settings.likeRuleExtra });
      if (!judge.ok) continue;
      try {
        await api.favorite(mid);
        await recordFav(dataDir, { mid, ok: true, reason: judge.reason, rule });
        fstate.faved.add(mid);
        roundUsed++;
        todayFaved++;
        faved.push({ mid, ok: true, reason: judge.reason, rule });
      } catch (e) {
        const msg = String(e?.message ?? e);
        await recordFav(dataDir, { mid, ok: false, reason: judge.reason, rule });
        errors.push(`收藏 ${mid} 失败：${msg}`);
        faved.push({ mid, ok: false, reason: judge.reason, rule, error: msg });
      }
    }
  }

  // ⑦ 私信：只发给 settings.dmUid，绝不换人
  const dmUid = String(settings.dmUid ?? '').trim();
  if (settings.dmOn && dmUid) {
    const lines = [`微博潮巡检：素材 ${pool.length} 条 → 新 ${fresh.length} 条 → 收录 ${picked.length} 条`];
    if (picked.length) {
      lines.push(
        picked
          .slice(0, 3)
          .map((p) => `@${p.user?.name ?? ''}：${oneLine(p.text, 40)}`)
          .join('\n'),
      );
    }
    try {
      await api.dmSend({ uid: dmUid, text: lines.join('\n') });
    } catch (e) {
      errors.push(`私信发送失败：${String(e?.message ?? e)}`);
    }
  }

  // ⑧ 日记 / 日报 / 鱼说：全用当天真实 history 重新生成
  const allHist = await readHistory(dataDir);
  const todayItems = allHist.filter((e) => e && e.date === today);
  let todayReplies = [];
  try {
    const glog = await readGuardLog(dataDir);
    const queue = new Map();
    for (const e of glog) {
      if (e && e.type === 'queue' && e.commentId) queue.set(String(e.commentId), e);
    }
    todayReplies = glog
      .filter((e) => {
        if (!e || e.type !== 'reply' || e.ok !== true) return false;
        const d = new Date(e.ts ?? '');
        return !Number.isNaN(d.getTime()) && dayKey(d) === today;
      })
      .map((r) => {
        const q = queue.get(String(r.commentId ?? '')) || {};
        return {
          ts: r.ts,
          mid: r.mid,
          commentId: r.commentId,
          uname: q.uname || '',
          quote: q.text || '',
          text: r.text || '',
          ok: true,
        };
      });
  } catch (e) {
    errors.push(`读守护日志失败：${String(e?.message ?? e)}`);
  }

  let aiDiaryOk = false;
  let diaryText = '';
  if (settings.modelOn && settings.smartDiary) {
    try {
      const model = md.resolveModel(settings);
      const pickedToday = todayItems.filter((e) => e && e.picked === true);
      const kwMap = new Map();
      for (const e of todayItems) {
        const k = String(e?.keyword ?? '').trim() || '未标';
        kwMap.set(k, (kwMap.get(k) || 0) + 1);
      }
      const kws = [...kwMap.entries()].map(([k, n]) => `${k}×${n}`).join('、') || '无';
      const pickedLines = pickedToday.map((p, i) => {
        const bits = [`${i + 1}. @${String(p?.author ?? '').trim() || '某位博主'}：${oneLine(p?.text, 80)}`];
        if (p?.valueNote) bits.push(`价值判断：${p.valueNote}`);
        if (p?.aiReason) bits.push(`挑中理由：${p.aiReason}`);
        return bits.join(' · ');
      });
      const replyLines = todayReplies.slice(0, 10).map((r, i) => {
        const who = String(r?.uname ?? '').trim() ? '@' + String(r.uname).trim() : '某人';
        return `${i + 1}. ${who}「${oneLine(r?.quote, 30)}」→ ${oneLine(r?.text, 60)}`;
      });
      const user = [
        `日期：${today}`,
        `今天看过 ${todayItems.length} 条，挑中 ${pickedToday.length} 条，回过 ${todayReplies.length} 条。`,
        `关键词分布：${kws}`,
        pickedLines.length ? `挑中的内容：\n${pickedLines.join('\n')}` : '挑中的内容：无',
        replyLines.length ? `今天的回复：\n${replyLines.join('\n')}` : '今天的回复：无',
      ].join('\n');
      const system = [
        '你是微博潮的日记助手，用第一人称写今天的「微博潮」日记，150~350 字。',
        '温暖、有自己的感受；只用给到的当天真实数据，不编造；不要编造个人经历、回忆、对话或引语（感受和看法可以写，事实只能来自给到的数据）；不用黄色圆脸 emoji。',
        '直接输出日记正文，不要解释。',
      ].join('\n');
      const r = await md.chat(model, { system, user, maxTokens: 800, temperature: 0.5 });
      const t = String(r?.text ?? '').trim();
      if (!t) throw new Error('模型返回空内容');
      diaryText = t.slice(0, 1200);
      aiDiaryOk = true;
    } catch (e) {
      errors.push('AI 日记失败：' + String(e?.message ?? e));
    }
  }
  try {
    if (!diaryText) {
      diaryText = generateDiary({ date: today, items: todayItems, todayItems, replies: todayReplies.length });
    }
    await writeDiary(dataDir, today, diaryText);
  } catch (e) {
    errors.push(`写日记失败：${String(e?.message ?? e)}`);
  }
  try {
    await writeReport(dataDir, today, {
      items: todayItems,
      picked: todayItems.filter((e) => e && e.picked === true),
      replies: todayReplies,
    });
  } catch (e) {
    errors.push(`写日报失败：${String(e?.message ?? e)}`);
  }
  try {
    await writeSay(dataDir, makeSay({ date: today, items: todayItems }));
  } catch (e) {
    errors.push(`写鱼说失败：${String(e?.message ?? e)}`);
  }

  // ⑨ 状态
  if (!manual) st.runsToday += 1;
  st.pickedToday += picked.length;
  st.lastRun = at;
  let resultLine = `素材 ${pool.length} 条 → 新 ${fresh.length} 条 → 收录 ${picked.length} 条`;
  if (settings.likeOn) {
    const okLikes = liked.filter((x) => x.ok).length;
    resultLine += ` · 赞 ${okLikes}`;
  }
  if (settings.favOn) {
    const okFavs = faved.filter((x) => x.ok).length;
    resultLine += ` · 收藏 ${okFavs}`;
  }
  if (aiDiaryOk || modelPickedOk || valueNoteOk) resultLine += ' · AI';
  st.lastResult = resultLine;
  st.lastError = errors.join('；');
  st.history.push({ at, pool: pool.length, fresh: fresh.length, picked: picked.length });
  await savePatrolState(dataDir, st);

  const stats = await memoryStats(dataDir);
  const out = {
    ...st,
    picked: picked.length,
    pool: pool.length,
    fresh: fresh.length,
    skipped: fresh.length - picked.length,
    liked,
    faved,
    errors,
    stats,
  };
  await writeRunLog(out, {
    pool: pool.length,
    fresh: fresh.length,
    picked: picked.length,
    skipped: fresh.length - picked.length,
    errors: [...errors],
    liked: liked.filter((x) => x.ok).length,
    faved: faved.filter((x) => x.ok).length,
    result: resultLine,
  });
  return out;
}
