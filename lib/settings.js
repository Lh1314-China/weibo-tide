/**
 * 设置层：data/settings.json 是真配置，宿主 Config 只当缺省。
 * 这样面板上改完立刻生效，不用重启插件。
 * ============================================================================
 */
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';

export const DEFAULTS = {
  /** 自动巡检总开关（默认关，用户自己开） */
  autoRun: false,
  /** 每轮间隔（分钟） */
  autoEveryMinutes: 60,
  /** 每天最多跑几轮 */
  runsPerDay: 6,
  /** 每轮最多挑几条 */
  pickPerRound: 3,
  /** 每天最多挑几条；0 = 不限 */
  pickPerDay: 18,
  /** 关注的关键词/领域，空了就只看热门流 */
  keywords: [],
  /** 自动评论：off 不评 / judge 交给模型判断（默认关） */
  replyMode: 'off',
  /** 记忆落盘：file 写 memory.jsonl / none 不写 */
  rememberTo: 'file',

  // ── v0.2.0 新增 ────────────────────────────────────────
  /** 评论区守护模式：off 只扫不回 / circle 只回邀请 / comment 自己微博下的评论也回 */
  commentMode: 'off',
  /** 圈地自萌：被邀请时识别的 uid */
  mentionUid: '',
  /** 圈地自萌：被邀请时识别的名字 */
  mentionName: '',
  /** 巡检结束发私信总开关（默认关） */
  dmOn: false,
  /** 私信只发给这个 uid，绝不换人 */
  dmUid: '',
  /** 评论区守护总开关（默认关） */
  guardOn: false,
  /** 守护白名单 uid 列表 */
  guardWhitelist: [],
  /** 守护模式下自己微博下的有内容评论也回 */
  guardOwnAll: true,
  /** 每轮最多回几条；0 = 不限 */
  guardPerRound: 3,
  /** 每天最多回几条；0 = 不限 */
  guardDailyCap: 30,
  /** 守护轮询间隔（分钟），1..1440 */
  guardPollMinutes: 3,
  /** 守护扫最近几条自己的微博，1..10 */
  guardScope: 1,
  /** 自动点赞开关（默认关） */
  likeOn: false,
  /** 每轮最多赞几条；0 = 不限 */
  likePerRound: 1,
  /** 每天最多赞几条；0 = 不限 */
  likePerDay: 3,
  /** 点赞档位：strict / standard / loose */
  likeRule: 'standard',
  /** 点赞附加判据（只写进理由，不改阈值） */
  likeRuleExtra: '',
  /** 巡检时给挑中的长文补全全文 */
  longText: false,

  // ── v0.3.0 新增：模型智能 ───────────────────────────────
  /** 模型智能总开关（默认关；关掉后所有智能开关不生效，行为同旧版） */
  modelOn: false,
  /** 模型线路：auto（跟随宿主默认 / 自动发现） / qwen / zhipu / custom */
  modelProvider: 'auto',
  /** 可选 DSH profile 名；空 = 自动探测 */
  modelProfile: '',
  /** 模型名，空 = 预设/线路默认 */
  modelName: '',
  /** 自定义线路：接口地址 */
  modelBaseUrl: '',
  /** 自定义线路：密钥环境变量名 */
  modelKeyEnv: '',
  /** 口味 / 关注方向，空 = 内置默认 */
  modelTaste: '',
  /** 模型请求超时（秒），5..120 */
  modelTimeoutSec: 30,
  /** 巡检时让模型按口味挑内容 */
  smartPick: false,
  /** 让模型用第一人称写日记 */
  smartDiary: false,
  /** 评论区守护回复由模型生成 */
  smartReply: false,
  /** 技术直觉 · 价值判断：给每条挑中的内容附一句价值判断 */
  valueNote: false,

  // ── v0.4.0 新增：通道开关与闸门 ─────────────────────────
  /** 总闸：暂停所有自动动作（自动巡检/守护/唤醒）；手动操作不受限 */
  autoPaused: false,
  /** 静默时段 HH:MM-HH:MM（空 = 不限；支持跨午夜） */
  quietHours: '',
  /** 唤醒通道开关（默认关） */
  wakeOn: false,
  /** 负责会话 id（必须 session-... 格式） */
  wakeSessionId: '',
  /** 唤醒轮询间隔（秒），20..300 */
  wakeIntervalSec: 45,
  /** 唤醒类型：dm / comment（空数组 = 什么都不唤醒） */
  wakeTypes: ['dm', 'comment'],
  /** 每次唤醒消息里最多列几条摘要，1..10 */
  wakeMaxItems: 3,
  /** 两次唤醒最小间隔（秒），0..3600，0 = 不限 */
  wakeMinGapSec: 60,
  /** 每小时最多唤醒几次，0..999，0 = 不限 */
  wakeMaxPerHour: 20,
  /** 只暂停唤醒，不改监听/队列 */
  wakePaused: false,

  // ── v0.5.0 新增：风控熔断 / 收藏 / 评论复核 ──────────────
  /** 收藏开关（默认关） */
  favOn: false,
  /** 每轮最多收藏几条；0 = 不限 */
  favPerRound: 1,
  /** 每天最多收藏几条；0 = 不限 */
  favPerDay: 2,
  /** 触发风控后冷却分钟数（1..1440） */
  riskCooldownMinutes: 30,
  /** 守护回复成功后自动复核（默认开） */
  verifyReplies: true,
};

/** 静默时段格式：HH:MM-HH:MM（00:00..23:59） */
export const QUIET_HOURS_RE = /^([01]\d|2[0-3]):[0-5]\d-([01]\d|2[0-3]):[0-5]\d$/;
/** 负责会话 id 格式 */
export const SESSION_ID_RE = /^session-[A-Za-z0-9._-]+$/;

const FILE = 'settings.json';

function clampNum(v, min, max, dflt) {
  const n = Number(v);
  if (!Number.isFinite(n)) return dflt;
  return Math.min(Math.max(Math.floor(n), min), max);
}

/** 额度类数字：0 = 不限，不设硬顶；只要求非负整数，非法值回落当前值 */
function nonNegNum(v, cur) {
  if (typeof v === 'string' && !v.trim()) return cur;
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0) return cur;
  return Math.floor(n);
}

/** 额度类数字带上限：0..max；非法/负数回落当前值 */
function nonNegClamp(v, cur, max) {
  if (typeof v === 'string' && !v.trim()) return cur;
  const num = Number(v);
  if (!Number.isFinite(num) || num < 0) return cur;
  return Math.min(Math.floor(num), max);
}

function boolOf(v, cur) {
  if (typeof v === 'boolean') return v;
  if (v === 0 || v === 1) return Boolean(v);
  if (v === 'true') return true;
  if (v === 'false') return false;
  return cur;
}

function strOf(v, cur, maxLen = 0) {
  if (typeof v !== 'string' && typeof v !== 'number') return cur;
  const s = String(v).trim();
  return maxLen > 0 ? s.slice(0, maxLen) : s;
}

function uidList(v, cur) {
  if (v === null || v === undefined) return cur;
  if (!Array.isArray(v) && typeof v !== 'string') return cur;
  const list = Array.isArray(v) ? v : v.split(/[,，\s]+/);
  return list.map((s) => String(s).trim()).filter(Boolean).slice(0, 200);
}

/** 把外部传进来的 patch 规整成合法设置；非法值回落到当前值 */
export function normalize(patch = {}, current = DEFAULTS) {
  const out = { ...current };
  const p = patch && typeof patch === 'object' ? patch : {};

  if ('autoRun' in p) out.autoRun = Boolean(p.autoRun);
  if ('autoEveryMinutes' in p) out.autoEveryMinutes = clampNum(p.autoEveryMinutes, 5, 24 * 60, current.autoEveryMinutes);
  if ('runsPerDay' in p) out.runsPerDay = clampNum(p.runsPerDay, 0, 48, current.runsPerDay);
  if ('pickPerRound' in p) out.pickPerRound = clampNum(p.pickPerRound, 0, 20, current.pickPerRound);
  if ('pickPerDay' in p) out.pickPerDay = clampNum(p.pickPerDay, 0, 200, current.pickPerDay);

  if ('keywords' in p) {
    const list = Array.isArray(p.keywords) ? p.keywords : String(p.keywords ?? '').split(/[,，\n]/);
    out.keywords = list.map((s) => String(s).trim()).filter(Boolean).slice(0, 20);
  }

  if ('replyMode' in p) out.replyMode = p.replyMode === 'judge' ? 'judge' : 'off';
  if ('rememberTo' in p) out.rememberTo = p.rememberTo === 'none' ? 'none' : 'file';

  // ── v0.2.0 新增字段 ────────────────────────────────────
  if ('commentMode' in p) {
    out.commentMode = ['off', 'circle', 'comment'].includes(p.commentMode) ? p.commentMode : current.commentMode;
  }
  if ('mentionUid' in p) out.mentionUid = strOf(p.mentionUid, current.mentionUid, 64);
  if ('mentionName' in p) out.mentionName = strOf(p.mentionName, current.mentionName, 64);

  if ('dmOn' in p) out.dmOn = boolOf(p.dmOn, current.dmOn);
  if ('dmUid' in p) out.dmUid = strOf(p.dmUid, current.dmUid, 64);

  if ('guardOn' in p) out.guardOn = boolOf(p.guardOn, current.guardOn);
  if ('guardWhitelist' in p) out.guardWhitelist = uidList(p.guardWhitelist, current.guardWhitelist);
  if ('guardOwnAll' in p) out.guardOwnAll = boolOf(p.guardOwnAll, current.guardOwnAll);
  if ('guardPerRound' in p) out.guardPerRound = nonNegNum(p.guardPerRound, current.guardPerRound);
  if ('guardDailyCap' in p) out.guardDailyCap = nonNegNum(p.guardDailyCap, current.guardDailyCap);
  if ('guardPollMinutes' in p) out.guardPollMinutes = clampNum(p.guardPollMinutes, 1, 1440, current.guardPollMinutes);
  if ('guardScope' in p) out.guardScope = clampNum(p.guardScope, 1, 10, current.guardScope);

  if ('likeOn' in p) out.likeOn = boolOf(p.likeOn, current.likeOn);
  if ('likePerRound' in p) out.likePerRound = nonNegNum(p.likePerRound, current.likePerRound);
  if ('likePerDay' in p) out.likePerDay = nonNegNum(p.likePerDay, current.likePerDay);
  if ('likeRule' in p) {
    out.likeRule = ['strict', 'standard', 'loose'].includes(p.likeRule) ? p.likeRule : current.likeRule;
  }
  if ('likeRuleExtra' in p) out.likeRuleExtra = strOf(p.likeRuleExtra, current.likeRuleExtra, 300);

  if ('longText' in p) out.longText = boolOf(p.longText, current.longText);

  // ── v0.3.0 新增字段 ────────────────────────────────────
  if ('modelOn' in p) out.modelOn = boolOf(p.modelOn, current.modelOn);
  if ('modelProvider' in p) {
    out.modelProvider = ['auto', 'qwen', 'zhipu', 'custom'].includes(p.modelProvider)
      ? p.modelProvider
      : current.modelProvider;
  }
  if ('modelProfile' in p) out.modelProfile = strOf(p.modelProfile, current.modelProfile, 60);
  if ('modelName' in p) out.modelName = strOf(p.modelName, current.modelName, 80);
  if ('modelBaseUrl' in p) out.modelBaseUrl = strOf(p.modelBaseUrl, current.modelBaseUrl, 300);
  if ('modelKeyEnv' in p) out.modelKeyEnv = strOf(p.modelKeyEnv, current.modelKeyEnv, 80);
  if ('modelTaste' in p) out.modelTaste = strOf(p.modelTaste, current.modelTaste, 500);
  if ('modelTimeoutSec' in p) {
    out.modelTimeoutSec = clampNum(p.modelTimeoutSec, 5, 120, current.modelTimeoutSec);
  }
  if ('smartPick' in p) out.smartPick = boolOf(p.smartPick, current.smartPick);
  if ('smartDiary' in p) out.smartDiary = boolOf(p.smartDiary, current.smartDiary);
  if ('smartReply' in p) out.smartReply = boolOf(p.smartReply, current.smartReply);
  if ('valueNote' in p) out.valueNote = boolOf(p.valueNote, current.valueNote);

  // ── v0.4.0 新增字段：通道开关与闸门 ──────────────────────
  if ('autoPaused' in p) out.autoPaused = boolOf(p.autoPaused, current.autoPaused);
  if ('quietHours' in p) {
    if (typeof p.quietHours === 'string') {
      const q = p.quietHours.trim();
      if (q === '') out.quietHours = '';
      else if (QUIET_HOURS_RE.test(q)) out.quietHours = q;
      else out.quietHours = current.quietHours;
    } else {
      out.quietHours = current.quietHours;
    }
  }
  if ('wakeOn' in p) out.wakeOn = boolOf(p.wakeOn, current.wakeOn);
  if ('wakeSessionId' in p) {
    if (typeof p.wakeSessionId === 'string') {
      const sid = p.wakeSessionId.trim();
      if (sid === '') out.wakeSessionId = '';
      else if (SESSION_ID_RE.test(sid)) out.wakeSessionId = sid;
      else out.wakeSessionId = current.wakeSessionId;
    } else {
      out.wakeSessionId = current.wakeSessionId;
    }
  }
  if ('wakeIntervalSec' in p) {
    out.wakeIntervalSec = clampNum(p.wakeIntervalSec, 20, 300, current.wakeIntervalSec);
  }
  if ('wakeTypes' in p) {
    if (Array.isArray(p.wakeTypes) || typeof p.wakeTypes === 'string') {
      const list = Array.isArray(p.wakeTypes) ? p.wakeTypes : p.wakeTypes.split(/[,，\s]+/);
      const seen = new Set();
      const kept = [];
      for (const t of list) {
        const s = String(t).trim().toLowerCase();
        if ((s === 'dm' || s === 'comment') && !seen.has(s)) {
          seen.add(s);
          kept.push(s);
        }
      }
      out.wakeTypes = kept;
    } else {
      out.wakeTypes = current.wakeTypes;
    }
  }
  if ('wakeMaxItems' in p) out.wakeMaxItems = clampNum(p.wakeMaxItems, 1, 10, current.wakeMaxItems);
  if ('wakeMinGapSec' in p) out.wakeMinGapSec = clampNum(p.wakeMinGapSec, 0, 3600, current.wakeMinGapSec);
  if ('wakeMaxPerHour' in p) out.wakeMaxPerHour = clampNum(p.wakeMaxPerHour, 0, 999, current.wakeMaxPerHour);
  if ('wakePaused' in p) out.wakePaused = boolOf(p.wakePaused, current.wakePaused);

  // ── v0.5.0 新增字段：风控 / 收藏 / 评论复核 ─────────────
  if ('favOn' in p) out.favOn = boolOf(p.favOn, current.favOn);
  if ('favPerRound' in p) out.favPerRound = nonNegClamp(p.favPerRound, current.favPerRound, 999);
  if ('favPerDay' in p) out.favPerDay = nonNegClamp(p.favPerDay, current.favPerDay, 9999);
  if ('riskCooldownMinutes' in p) {
    out.riskCooldownMinutes = clampNum(p.riskCooldownMinutes, 1, 1440, current.riskCooldownMinutes);
  }
  if ('verifyReplies' in p) out.verifyReplies = boolOf(p.verifyReplies, current.verifyReplies);

  // 一条自洽性：每轮上限不能超过每天上限（每天为 0 = 不限，就不钳）
  if (out.pickPerDay > 0 && out.pickPerRound > out.pickPerDay) out.pickPerRound = out.pickPerDay;

  return out;
}

export async function loadSettings(dataDir) {
  const path = join(dataDir, FILE);
  try {
    const raw = await readFile(path, 'utf8');
    const parsed = JSON.parse(raw);
    return normalize(parsed, DEFAULTS);
  } catch (e) {
    if (e.code === 'ENOENT') return { ...DEFAULTS };
    // 文件坏了：报出来，但别让面板整体打不开
    return { ...DEFAULTS, _error: `settings.json 读取失败：${e.message}` };
  }
}

export async function saveSettings(dataDir, patch) {
  const loaded = await loadSettings(dataDir);
  // _error 只是读失败时的提示，不是配置项；千万别跟着写回磁盘
  const { _error, ...current } = loaded;
  const next = normalize(patch, current);
  const text = JSON.stringify(next, null, 2);
  // 写盘前复验 JSON，别把坏 JSON 写进配置
  JSON.parse(text);
  await mkdir(dataDir, { recursive: true });
  await writeFile(join(dataDir, FILE), text, 'utf8');
  return next;
}
