/**
 * 模型线路层：用本机现成的兼容 OpenAI 接口（Qwen / 智谱 / 自定义）。
 * 纪律：
 *   · 只读 ~/.dsh/.env（或 WEIBO_TIDE_ENV_FILE 指定文件），不写、不改、不打印 key
 *   · 失败说真话：HTTP 非 2xx / 空内容 / 非 JSON / 超时一律抛错，不假装成功
 *   · 任何错误文案里都不出现 API key
 * ============================================================================
 */
import { readFileSync, writeFileSync, mkdirSync, unlinkSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { setDefaultResultOrder } from 'node:dns';
import { discoverHostRoutes } from './routes.js';
try {
  setDefaultResultOrder('ipv4first'); // 模型接口偶发 IPv6 不通时优先 IPv4
} catch {
  /* 老 Node 忽略 */
}

export const PRESETS = {
  qwen: {
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    model: 'qwen-plus',
    keyEnv: 'QWEN_DASHSCOPE_API_KEY',
  },
  zhipu: {
    baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
    model: 'glm-4-flash',
    keyEnv: 'ZHIPU_API_KEY',
  },
};

/** 默认口味 / 关注方向（modelTaste 留空时用它） */
export const DEFAULT_TASTE =
  '偏好信息价值、技术直觉、可验证细节；关注 AI/DeepSeek/开源/芯片等技术动向。不追纯情绪和标题党。';

/** env 文件路径：默认 ~/.dsh/.env，可用 WEIBO_TIDE_ENV_FILE 覆盖（测试用） */
export function envFilePath() {
  const override = String(process.env.WEIBO_TIDE_ENV_FILE ?? '').trim();
  return override || join(homedir(), '.dsh', '.env');
}

/**
 * 解析 KEY=VALUE 文件内容，只读不改。文件不存在返回空对象。
 * 去引号、忽略注释和空行。
 */
export function loadEnvFile(file = envFilePath()) {
  let raw;
  try {
    raw = readFileSync(file, 'utf8');
  } catch (e) {
    if (e && e.code === 'ENOENT') return {};
    throw new Error(`读取环境文件失败：${String(e?.message ?? e)}`);
  }
  const out = {};
  for (const rawLine of String(raw).split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    let key = line.slice(0, eq).trim();
    if (key.startsWith('export ')) key = key.slice(7).trim();
    if (!key) continue;
    let value = line.slice(eq + 1).trim();
    if (
      value.length >= 2 &&
      ((value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'")))
    ) {
      value = value.slice(1, -1);
    }
    out[key] = value;
  }
  return out;
}

/** 从一段文本里抹掉 key，错误文案绝不带 key */
export function redact(text, key) {
  let s = String(text ?? '');
  const k = String(key ?? '');
  if (k && k.length >= 3) s = s.split(k).join('***');
  return s;
}

/**
 * 本地面板保存的密钥文件路径：<dataDir>/model-secret.json
 * 不写进 settings.json，也不打印内容。
 */
export function secretFilePath(dataDir) {
  return join(String(dataDir ?? ''), 'model-secret.json');
}

function readSecret(dataDir) {
  if (!dataDir) return null;
  try {
    const raw = readFileSync(secretFilePath(dataDir), 'utf8');
    const j = JSON.parse(raw);
    if (!j || typeof j !== 'object' || Array.isArray(j)) return null;
    return {
      apiKey: typeof j.apiKey === 'string' ? j.apiKey.trim() : '',
      provider: typeof j.provider === 'string' ? j.provider : '',
      updatedAt: typeof j.updatedAt === 'string' ? j.updatedAt : '',
    };
  } catch (e) {
    if (e && e.code === 'ENOENT') return null;
    throw new Error('读取本地模型密钥失败：' + String(e?.message ?? e));
  }
}

/**
 * 写本地密钥文件（只存本机 data/model-secret.json）。写前复验 JSON，不回显 key。
 */
export function setModelKey(dataDir, apiKey, provider) {
  const dir = String(dataDir ?? '').trim();
  if (!dir) throw new Error('缺 dataDir，无法保存模型密钥');
  const key = String(apiKey ?? '').trim();
  if (!key) throw new Error('API Key 不能为空');
  const obj = { apiKey: key, updatedAt: new Date().toISOString() };
  if (typeof provider === 'string' && provider.trim()) obj.provider = provider.trim();
  const text = JSON.stringify(obj, null, 2);
  JSON.parse(text); // 写前复验
  mkdirSync(dir, { recursive: true });
  writeFileSync(secretFilePath(dir), text, 'utf8');
  return {
    updatedAt: obj.updatedAt,
    ...(obj.provider ? { provider: obj.provider } : {}),
  };
}

/**
 * 把旧版没有绑定 provider 的本地密钥绑定到一个明确的线路（用于升级时切到 auto 的迁移）。
 * 只读取本机 secret 再重写 provider，不回显 key；不需要/已绑定/读不到时返回 false。
 */
export function bindUnboundModelKey(dataDir, provider) {
  const p = String(provider ?? '').trim();
  if (!p || p === 'auto') return false;
  try {
    const sec = readSecret(dataDir);
    if (!sec || !sec.apiKey || sec.provider) return false;
    setModelKey(dataDir, sec.apiKey, p);
    return true;
  } catch {
    return false;
  }
}

/** 删本地密钥文件；不存在不算错。 */
export function clearModelKey(dataDir) {
  const dir = String(dataDir ?? '').trim();
  if (!dir) return { cleared: false };
  try {
    unlinkSync(secretFilePath(dir));
    return { cleared: true };
  } catch (e) {
    if (e && e.code === 'ENOENT') return { cleared: false };
    throw new Error('删除本地模型密钥失败：' + String(e?.message ?? e));
  }
}

const PROVIDERS = ['auto', 'qwen', 'zhipu', 'custom'];

function requestedProviderOf(settings) {
  const raw = String(settings?.modelProvider ?? '').trim();
  return PROVIDERS.includes(raw) ? raw : 'auto';
}

function loadEnvMap(env) {
  if (env && typeof env === 'object') return { map: env, error: '' };
  try {
    return { map: loadEnvFile(), error: '' };
  } catch (e) {
    return { map: {}, error: String(e?.message ?? e) };
  }
}

/**
 * 解析某个线路的 key。优先级：data/model-secret.json（provider 匹配或未记 provider）
 * > process.env[keyEnv] > env 文件内容。只返回来源，不打印 key。
 */
function resolveKeyFor({ dataDir, envMap, keyEnv, provider, allowUnbound = true }) {
  let key = '';
  let keySource = 'none';
  let error = '';
  if (dataDir) {
    try {
      const sec = readSecret(dataDir);
      // 旧版（0.4.x）面板保存的密钥可能没记 provider；auto 下不认这种未绑定密钥（防把 A 家 key 发到 B 家端点），
      // 只在明确选定的 qwen/zhipu/custom 下按旧行为兼容。旧未绑定密钥可在切到 auto 时由 bindUnboundModelKey 绑定回原线路。
      if (sec && sec.apiKey && (sec.provider === provider || (allowUnbound && !sec.provider))) {
        key = sec.apiKey;
        keySource = 'data';
      }
    } catch (e) {
      error = String(e?.message ?? e);
    }
  }
  if (!key && keyEnv) {
    const fromEnv = String(process.env[keyEnv] ?? '').trim();
    if (fromEnv) {
      key = fromEnv;
      keySource = 'env';
    }
  }
  if (!key && keyEnv) {
    const fromDot = String(envMap?.[keyEnv] ?? '').trim();
    if (fromDot) {
      key = fromDot;
      keySource = 'dotenv';
    }
  }
  return { key, keySource, error };
}

function autoFailMessage(disc) {
  const parts = [];
  const hd = disc.hostDefault;
  if (hd && hd.provider) {
    const label = `宿主默认线路 ${hd.provider}${hd.model ? ' / ' + hd.model : ''}`;
    const route = (disc.routes || []).find((r) => r.provider === hd.provider);
    if (!route) {
      parts.push(`${label} 未在 DSH profile 的线路定义里找到`);
    } else if (!route.direct) {
      parts.push(`${label}：${route.reason || '不支持直连'}`);
    } else {
      parts.push(`${label} 缺少密钥（环境变量 ${route.apiKeyEnv || '?'} 未设置）`);
    }
  }
  const directRoutes = (disc.routes || []).filter((r) => r.direct);
  if (directRoutes.length) {
    const missing = directRoutes
      .filter((r) => !resolveKeyFor({
        dataDir: '',
        envMap: {},
        keyEnv: r.apiKeyEnv,
        provider: r.provider,
      }).key)
      .slice(0, 5)
      .map((r) => `${r.provider}（${r.apiKeyEnv || '?'}）`);
    if (missing.length) parts.push(`已发现的可直连线路都缺密钥：${missing.join('、')}`);
  } else if (!parts.length) {
    parts.push('没有发现可直连的模型线路');
  }
  return (
    '未找到可用的模型线路：' +
    parts.join('；') +
    '。解决办法：在 ~/.dsh/.env 配置 QWEN_DASHSCOPE_API_KEY 或 ZHIPU_API_KEY，' +
    '或在设置里选择 Qwen / 智谱 / 自定义并填密钥。'
  );
}

/**
 * 把设置解析成可调用的模型参数。
 * 密钥优先级：model-secret.json（provider 匹配或未记 provider）> process.env[keyEnv] > ~/.dsh/.env。
 * modelProvider='auto' 时跟随宿主默认线路，其次发现的可直连线路，最后回退 qwen/zhipu 预设。
 * @param {object} settings
 * @param {object} [env] 已解析的 env 文件内容；不传则读默认 env 文件
 * @param {string} [dataDir] 本地密钥文件所在 data 目录（可选，旧调用兼容）
 * @param {{dshHome?:string, profile?:string}} [deps] 测试用：指定 DSH home / profile
 */
export function resolveModel(settings = {}, env, dataDir, deps = {}) {
  const s = settings && typeof settings === 'object' ? settings : {};
  const requested = requestedProviderOf(s);
  const envMap = env && typeof env === 'object' ? env : loadEnvFile();

  const secRaw = Number(s.modelTimeoutSec);
  const sec = Number.isFinite(secRaw) && secRaw > 0 ? Math.min(120, Math.max(5, Math.floor(secRaw))) : 30;
  const taste = String(s.modelTaste ?? '').trim().slice(0, 500) || DEFAULT_TASTE;
  const modelName = String(s.modelName ?? '').trim();

  const build = (o) => ({
    provider: o.provider,
    baseUrl: o.baseUrl,
    model: o.model,
    keyEnv: o.keyEnv,
    key: o.key,
    keySource: o.keySource,
    routeSource: o.routeSource,
    displayName: o.displayName,
    timeoutMs: sec * 1000,
    taste,
  });

  if (requested === 'custom') {
    const baseUrl = String(s.modelBaseUrl ?? '').trim();
    const keyEnv = String(s.modelKeyEnv ?? '').trim();
    if (!baseUrl) throw new Error('自定义模型缺少接口地址（modelBaseUrl）');
    if (!keyEnv) throw new Error('自定义模型缺少密钥环境变量名（modelKeyEnv）');
    const model = modelName;
    if (!model) throw new Error('自定义模型缺少模型名（modelName）');
    const kr = resolveKeyFor({ dataDir, envMap, keyEnv, provider: 'custom' });
    if (!kr.key) throw new Error(`模型密钥缺失：环境变量 ${keyEnv} 未设置（~/.dsh/.env）`);
    return build({
      provider: 'custom',
      baseUrl,
      model,
      keyEnv,
      key: kr.key,
      keySource: kr.keySource,
      routeSource: 'custom',
      displayName: '自定义',
    });
  }

  if (requested === 'qwen' || requested === 'zhipu') {
    const preset = PRESETS[requested];
    const model = modelName || preset.model;
    const kr = resolveKeyFor({ dataDir, envMap, keyEnv: preset.keyEnv, provider: requested });
    if (!kr.key) throw new Error(`模型密钥缺失：环境变量 ${preset.keyEnv} 未设置（~/.dsh/.env）`);
    return build({
      provider: requested,
      baseUrl: preset.baseUrl,
      model,
      keyEnv: preset.keyEnv,
      key: kr.key,
      keySource: kr.keySource,
      routeSource: 'preset',
      displayName: requested === 'qwen' ? 'Qwen' : '智谱',
    });
  }

  // ── auto：宿主默认 → 发现线路 → 内置预设 ────────────────
  const disc = discoverHostRoutes({
    env: process.env,
    dshHome: deps?.dshHome,
    profile: deps?.profile !== undefined ? deps.profile : s.modelProfile,
  });

  let chosen = null;
  const pickRoute = (route, routeSource, modelFallback) => {
    const kr = resolveKeyFor({ dataDir, envMap, keyEnv: route.apiKeyEnv, provider: route.provider, allowUnbound: false });
    if (!kr.key) return null;
    const model = modelName || modelFallback || route.models?.[0]?.id || '';
    return {
      provider: route.provider,
      baseUrl: route.baseURL,
      model,
      keyEnv: route.apiKeyEnv,
      key: kr.key,
      keySource: kr.keySource,
      routeSource,
      displayName: route.displayName || route.provider,
    };
  };

  const hd = disc.hostDefault;
  if (hd && hd.provider) {
    const route = (disc.routes || []).find((r) => r.provider === hd.provider);
    if (route && route.direct) {
      chosen = pickRoute(route, 'host-default', hd.model || route.models?.[0]?.id || '');
    }
  }
  if (!chosen) {
    for (const route of disc.routes || []) {
      if (!route.direct) continue;
      chosen = pickRoute(route, 'discovered', route.models?.[0]?.id || '');
      if (chosen) break;
    }
  }
  if (!chosen) {
    for (const name of ['qwen', 'zhipu']) {
      const preset = PRESETS[name];
      const kr = resolveKeyFor({ dataDir, envMap, keyEnv: preset.keyEnv, provider: name, allowUnbound: false });
      if (!kr.key) continue;
      chosen = {
        provider: name,
        baseUrl: preset.baseUrl,
        model: modelName || preset.model,
        keyEnv: preset.keyEnv,
        key: kr.key,
        keySource: kr.keySource,
        routeSource: 'preset',
        displayName: name === 'qwen' ? 'Qwen' : '智谱',
      };
      break;
    }
  }
  if (!chosen) {
    const err = new Error(autoFailMessage(disc));
    err.ok = false;
    err.error = err.message;
    throw err;
  }
  if (!chosen.model) {
    throw new Error(`模型线路 ${chosen.provider} 没有可用模型名，请在设置里填写 modelName`);
  }
  return build(chosen);
}

/**
 * 线路状态（只读，绝不返回任何 key 原文）：
 * 宿主默认、发现的线路、每条线路是否可直连、是否找到 key、最终选中哪条。
 */
export function routeStatus(settings = {}, { dataDir, env, dshHome, profile } = {}) {
  const s = settings && typeof settings === 'object' ? settings : {};
  const requested = requestedProviderOf(s);
  const { map: envMap, error: envError } = loadEnvMap(env);
  const prof = profile !== undefined ? profile : s.modelProfile;
  const disc = discoverHostRoutes({ env: process.env, dshHome, profile: prof });
  const errors = [...(disc.errors || [])];
  if (envError) errors.push(envError);

  const routes = (disc.routes || []).map((r) => {
    const kr = resolveKeyFor({ dataDir, envMap, keyEnv: r.apiKeyEnv, provider: r.provider, allowUnbound: false });
    const keyFound = Boolean(kr.key);
    const usable = Boolean(r.direct && keyFound);
    let reason = '';
    if (!r.direct) reason = r.reason || '不支持直连';
    else if (!keyFound) reason = `缺少密钥：环境变量 ${r.apiKeyEnv || '?'} 未设置`;
    return {
      provider: r.provider,
      displayName: r.displayName,
      api: r.api,
      baseURL: r.baseURL,
      apiKeyEnv: r.apiKeyEnv,
      models: r.models,
      isHostDefault: Boolean(r.isHostDefault),
      direct: Boolean(r.direct),
      usable,
      keyFound,
      keySource: kr.keySource,
      ...(reason ? { reason } : {}),
    };
  });

  let resolved = null;
  let error = '';
  try {
    const m = resolveModel(s, envMap, dataDir, { dshHome, profile: prof });
    resolved = {
      provider: m.provider,
      model: m.model,
      routeSource: m.routeSource,
      keySource: m.keySource,
      keyEnv: m.keyEnv,
      displayName: m.displayName,
    };
  } catch (e) {
    error = String(e?.message ?? e);
  }

  return {
    ok: true,
    provider: requested,
    resolved,
    ...(error ? { error } : {}),
    hostDefault: disc.hostDefault,
    profile: disc.profile,
    dshHome: disc.dshHome,
    routes,
    errors,
  };
}

/**
 * 密钥状态（绝不含 key 原文）。
 * 旧字段 found/source/provider/model/keyEnv 保持；auto 下 provider/model 是实际解析结果。
 * @returns {{ found:boolean, source:'data'|'env'|'dotenv'|'none', provider:string, model:string, keyEnv:string }}
 */
export function keyStatus(settings = {}, { dataDir, env, dshHome, profile } = {}) {
  const s = settings && typeof settings === 'object' ? settings : {};
  const requested = requestedProviderOf(s);
  const { map: envMap, error: envError } = loadEnvMap(env);
  const prof = profile !== undefined ? profile : s.modelProfile;

  if (requested === 'auto') {
    const rs = routeStatus(s, { dataDir, env: envMap, dshHome, profile: prof });
    const r = rs.resolved;
    const out = r
      ? {
          found: true,
          source: r.keySource,
          provider: r.provider,
          model: r.model,
          keyEnv: r.keyEnv,
          resolvedProvider: r.provider,
          resolvedModel: r.model,
          routeSource: r.routeSource,
          hostDefault: rs.hostDefault,
        }
      : {
          found: false,
          source: 'none',
          provider: 'auto',
          model: '',
          keyEnv: '',
          resolvedProvider: '',
          resolvedModel: '',
          routeSource: '',
          hostDefault: rs.hostDefault,
        };
    if (rs.error) out.routeError = rs.error;
    if (envError) out.error = envError;
    return out;
  }

  const provider = requested;
  let model = '';
  let keyEnv = '';
  if (provider === 'custom') {
    keyEnv = String(s.modelKeyEnv ?? '').trim();
    model = String(s.modelName ?? '').trim();
  } else {
    const preset = PRESETS[provider];
    keyEnv = preset.keyEnv;
    model = String(s.modelName ?? '').trim() || preset.model;
  }

  const kr = resolveKeyFor({ dataDir, envMap, keyEnv, provider });
  let error = envError || kr.error;
  // 兼容旧行为：即使 dataDir 读密钥失败也继续查 env/.env
  const found = Boolean(kr.key);
  const disc = discoverHostRoutes({ env: process.env, dshHome, profile: prof });
  const out = {
    found,
    source: found ? kr.keySource : 'none',
    provider,
    model,
    keyEnv,
    resolvedProvider: found ? provider : '',
    resolvedModel: found ? model : '',
    routeSource: found ? (provider === 'custom' ? 'custom' : 'preset') : '',
    hostDefault: disc.hostDefault,
  };
  if (error) out.error = error;
  return out;
}

/**
 * 调一次 chat/completions。成功返回 { text, ms }；任何失败都抛错，错误里不带 key。
 */
export async function chat(model, { system = '', user = '', maxTokens = 512, temperature = 0.3, timeoutMs } = {}) {
  const m = model && typeof model === 'object' ? model : {};
  const baseUrl = String(m.baseUrl ?? '').trim().replace(/\/+$/, '');
  if (!baseUrl) throw new Error('模型接口地址为空');
  const key = String(m.key ?? '');
  if (!key) throw new Error('模型密钥缺失');
  const url = `${baseUrl}/chat/completions`;
  const waitMs = Number.isFinite(Number(timeoutMs))
    ? Math.max(1, Number(timeoutMs))
    : Number.isFinite(Number(m.timeoutMs))
      ? Math.max(1, Number(m.timeoutMs))
      : 30000;

  const start = Date.now();
  let res;
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${key}`,
      },
      body: JSON.stringify({
        model: m.model,
        messages: [
          { role: 'system', content: String(system ?? '') },
          { role: 'user', content: String(user ?? '') },
        ],
        temperature,
        max_tokens: maxTokens,
      }),
      signal: AbortSignal.timeout(waitMs),
    });
  } catch (e) {
    const msg = redact(String(e?.message ?? e), key);
    if (e?.name === 'TimeoutError' || e?.name === 'AbortError') {
      throw new Error(`模型请求超时（${Math.round(waitMs / 1000)}s）`);
    }
    throw new Error(`模型请求失败：${msg}`);
  }

  let raw = '';
  try {
    raw = await res.text();
  } catch (e) {
    throw new Error(`模型响应读取失败：${redact(String(e?.message ?? e), key)}`);
  }

  if (!res.ok) {
    const snippet = redact(raw.slice(0, 200), key);
    throw new Error(`模型请求失败 HTTP ${res.status}：${snippet}`);
  }

  let data;
  try {
    data = JSON.parse(raw);
  } catch {
    throw new Error(`模型返回不是合法 JSON：${redact(raw.slice(0, 200), key)}`);
  }
  const content = data?.choices?.[0]?.message?.content;
  if (typeof content !== 'string' || !content.trim()) {
    throw new Error('模型返回空内容');
  }
  return { text: content.trim(), ms: Date.now() - start };
}

/** 从模型输出里抠出 JSON：剥 ```json 围栏，截第一个 { 到最后一个 }，再 parse */
export function extractJson(text) {
  const raw = String(text ?? '')
    .replace(/```json\s*/gi, '')
    .replace(/```/g, '');
  const start = raw.indexOf('{');
  const end = raw.lastIndexOf('}');
  if (start < 0 || end < 0 || end < start) {
    throw new Error('模型返回不是合法 JSON');
  }
  const body = raw.slice(start, end + 1);
  try {
    return JSON.parse(body);
  } catch {
    throw new Error('模型返回不是合法 JSON');
  }
}

/** 连通性测试：发一条超短请求，只回「在的」 */
export async function testModel(settings = {}, { env, dataDir, dshHome, profile } = {}) {
  const model = resolveModel(settings, env, dataDir, { dshHome, profile });
  const r = await chat(model, {
    system: '你是测试助手。',
    user: '只回复两个字：在的',
    maxTokens: 16,
    temperature: 0,
  });
  return {
    ok: true,
    reply: r.text,
    provider: model.provider,
    model: model.model,
    routeSource: model.routeSource,
    ms: r.ms,
  };
}
