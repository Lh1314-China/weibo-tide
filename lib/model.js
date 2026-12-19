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

/**
 * 把设置解析成可调用的模型参数。
 * 密钥优先级：model-secret.json 的 apiKey > process.env[keyEnv] > ~/.dsh/.env。
 * @param {object} settings
 * @param {object} [env] 已解析的 env 文件内容；不传则读默认 env 文件
 * @param {string} [dataDir] 本地密钥文件所在 data 目录（可选，旧调用兼容）
 */
export function resolveModel(settings = {}, env, dataDir) {
  const s = settings && typeof settings === 'object' ? settings : {};
  const requested = ['qwen', 'zhipu', 'custom'].includes(s.modelProvider) ? s.modelProvider : 'qwen';
  const provider = requested;

  let baseUrl;
  let model;
  let keyEnv;
  if (provider === 'custom') {
    baseUrl = String(s.modelBaseUrl ?? '').trim();
    keyEnv = String(s.modelKeyEnv ?? '').trim();
    if (!baseUrl) throw new Error('自定义模型缺少接口地址（modelBaseUrl）');
    if (!keyEnv) throw new Error('自定义模型缺少密钥环境变量名（modelKeyEnv）');
    model = String(s.modelName ?? '').trim();
    if (!model) throw new Error('自定义模型缺少模型名（modelName）');
  } else {
    const preset = PRESETS[provider];
    baseUrl = preset.baseUrl;
    keyEnv = preset.keyEnv;
    model = String(s.modelName ?? '').trim() || preset.model;
  }

  const envMap = env && typeof env === 'object' ? env : loadEnvFile();
  let key = '';
  let keySource = 'none';
  if (dataDir) {
    const sec = readSecret(dataDir);
    if (sec && sec.apiKey) {
      key = sec.apiKey;
      keySource = 'data';
    }
  }
  if (!key) {
    const fromEnv = String(process.env[keyEnv] ?? '').trim();
    if (fromEnv) {
      key = fromEnv;
      keySource = 'env';
    }
  }
  if (!key) {
    const fromDot = String(envMap[keyEnv] ?? '').trim();
    if (fromDot) {
      key = fromDot;
      keySource = 'dotenv';
    }
  }
  if (!key) {
    throw new Error(`模型密钥缺失：环境变量 ${keyEnv} 未设置（~/.dsh/.env）`);
  }

  const secRaw = Number(s.modelTimeoutSec);
  const sec = Number.isFinite(secRaw) && secRaw > 0 ? Math.min(120, Math.max(5, Math.floor(secRaw))) : 30;
  const taste = String(s.modelTaste ?? '').trim().slice(0, 500) || DEFAULT_TASTE;

  return {
    provider,
    baseUrl,
    model,
    keyEnv,
    key,
    keySource,
    timeoutMs: sec * 1000,
    taste,
  };
}

/**
 * 密钥状态（绝不含 key 原文）。
 * @returns {{ found:boolean, source:'data'|'env'|'dotenv'|'none', provider:string, model:string, keyEnv:string }}
 */
export function keyStatus(settings = {}, { dataDir, env } = {}) {
  const s = settings && typeof settings === 'object' ? settings : {};
  const provider = ['qwen', 'zhipu', 'custom'].includes(s.modelProvider) ? s.modelProvider : 'qwen';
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

  let found = false;
  let source = 'none';
  let error = '';
  if (keyEnv) {
    if (dataDir) {
      try {
        const sec = readSecret(dataDir);
        if (sec && sec.apiKey) {
          found = true;
          source = 'data';
        }
      } catch (e) {
        error = String(e?.message ?? e);
      }
    }
    if (!found && String(process.env[keyEnv] ?? '').trim()) {
      found = true;
      source = 'env';
    }
    if (!found) {
      let envMap = {};
      try {
        envMap = env && typeof env === 'object' ? env : loadEnvFile();
      } catch (e) {
        error = error || String(e?.message ?? e);
      }
      if (String(envMap[keyEnv] ?? '').trim()) {
        found = true;
        source = 'dotenv';
      }
    }
  }
  const out = { found, source, provider, model, keyEnv };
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
export async function testModel(settings = {}, { env, dataDir } = {}) {
  const model = resolveModel(settings, env, dataDir);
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
    ms: r.ms,
  };
}
