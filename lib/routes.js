/**
 * 宿主模型线路发现（只读）：
 *   · 扫描 <dshHome>/profiles/<profile>/cordis.patch.yml
 *   · 找出宿主默认线路（agent-default-model）与 llm-pi-ai 里的 providers 映射
 *   · 只解析出可公开的元信息（provider / displayName / api / baseURL / apiKeyEnv / models）
 *   · 绝不读取、绝不返回任何密钥值；key 只以环境变量名的形式出现
 *
 * 不依赖第三方 YAML 库：写一个只覆盖 cordis.patch.yml 常见缩进子集的解析器，
 * 容忍注释、引号、CRLF、多余空格与缺字段；解析失败记入 errors，不崩溃。
 * ============================================================================
 */
import { readdirSync, existsSync, readFileSync, statSync } from 'node:fs';
import { join, isAbsolute } from 'node:path';
import { homedir } from 'node:os';

/** 内置预设的线路元信息（与 lib/model.js 的 PRESETS 保持一致；这里不 import 以免循环依赖） */
const PRESET_ROUTES = {
  qwen: {
    displayName: 'Qwen',
    baseURL: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    apiKeyEnv: 'QWEN_DASHSCOPE_API_KEY',
    model: 'qwen-plus',
  },
  zhipu: {
    displayName: '智谱',
    baseURL: 'https://open.bigmodel.cn/api/paas/v4',
    apiKeyEnv: 'ZHIPU_API_KEY',
    model: 'glm-4-flash',
  },
};

// ── 迷你 YAML 子集解析 ────────────────────────────────────

function stripComment(line) {
  let out = '';
  let quote = '';
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quote) {
      out += c;
      if (c === quote && line[i - 1] !== '\\') quote = '';
      continue;
    }
    if (c === '"' || c === "'") {
      quote = c;
      out += c;
      continue;
    }
    if (c === '#' && (i === 0 || /\s/.test(line[i - 1]))) break;
    out += c;
  }
  return out.replace(/\s+$/, '');
}

function unquote(s) {
  const t = String(s ?? '').trim();
  if (t.length >= 2 && t.startsWith('"') && t.endsWith('"')) {
    try {
      return JSON.parse(t);
    } catch {
      return t.slice(1, -1);
    }
  }
  if (t.length >= 2 && t.startsWith("'") && t.endsWith("'")) {
    return t.slice(1, -1).replace(/''/g, "'");
  }
  return t;
}

function parseScalar(raw) {
  const t = String(raw ?? '').trim();
  if (t === '') return '';
  if (t === '[]') return [];
  if (t === '{}') return {};
  if (t.startsWith('[') && t.endsWith(']')) {
    const inner = t.slice(1, -1).trim();
    if (!inner) return [];
    const parts = [];
    let cur = '';
    let quote = '';
    for (let i = 0; i < inner.length; i++) {
      const c = inner[i];
      if (quote) {
        cur += c;
        if (c === quote && inner[i - 1] !== '\\') quote = '';
        continue;
      }
      if (c === '"' || c === "'") {
        quote = c;
        cur += c;
        continue;
      }
      if (c === ',') {
        parts.push(cur.trim());
        cur = '';
        continue;
      }
      cur += c;
    }
    if (cur.trim() || inner.endsWith(',')) parts.push(cur.trim());
    return parts.map((p) => parseScalar(p));
  }
  if (t === 'true') return true;
  if (t === 'false') return false;
  if (t === 'null' || t === '~') return null;
  return unquote(t);
}

/** 在 key: value 里找分隔冒号：引号外、后面是空白或行尾 */
function splitKeyValue(text) {
  let quote = '';
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quote) {
      if (c === quote && text[i - 1] !== '\\') quote = '';
      continue;
    }
    if (c === '"' || c === "'") {
      quote = c;
      continue;
    }
    if (c === ':') {
      const next = text[i + 1];
      if (next === undefined || /\s/.test(next)) {
        return { key: text.slice(0, i).trim(), value: text.slice(i + 1).trim() };
      }
    }
  }
  return null;
}

function isListItem(text) {
  return text === '-' || text.startsWith('- ');
}

function tokenizeYaml(text) {
  const lines = [];
  const rawLines = String(text ?? '').replace(/^\uFEFF/, '').split(/\r?\n/);
  for (const rawLine of rawLines) {
    const clean = stripComment(rawLine);
    if (!clean.trim()) continue;
    if (/^\s*(---|\.\.\.)\s*$/.test(clean)) continue;
    const m = /^([ \t]*)(.*)$/.exec(clean);
    const lead = (m?.[1] ?? '').replace(/\t/g, '  ');
    const indent = lead.length;
    const body = (m?.[2] ?? '').trim();
    if (!body) continue;
    lines.push({ indent, text: body });
  }
  return lines;
}

function parseMap(lines, start, indent) {
  const obj = {};
  let i = start;
  while (i < lines.length) {
    const ln = lines[i];
    if (ln.indent < indent) break;
    if (ln.indent > indent) {
      // 多余缩进：容忍，跳过这一行
      i++;
      continue;
    }
    if (isListItem(ln.text)) break;
    const kv = splitKeyValue(ln.text);
    if (!kv) {
      throw new Error(`无法解析行：${ln.text.slice(0, 60)}`);
    }
    const key = unquote(kv.key);
    i++;
    if (kv.value !== '') {
      obj[key] = parseScalar(kv.value);
      continue;
    }
    if (i < lines.length && (lines[i].indent > indent || (lines[i].indent === indent && isListItem(lines[i].text)))) {
      const childIndent = lines[i].indent;
      const [child, next] = parseNode(lines, i, childIndent);
      obj[key] = child;
      i = next;
    } else {
      obj[key] = null;
    }
  }
  return [obj, i];
}

function parseList(lines, start, indent) {
  const arr = [];
  let i = start;
  while (i < lines.length) {
    const ln = lines[i];
    if (ln.indent !== indent || !isListItem(ln.text)) break;
    const rest = ln.text === '-' ? '' : ln.text.slice(2).trim();
    i++;
    if (!rest) {
      if (i < lines.length && lines[i].indent > indent) {
        const [child, next] = parseNode(lines, i, lines[i].indent);
        arr.push(child);
        i = next;
      } else {
        arr.push(null);
      }
      continue;
    }
    if (splitKeyValue(rest)) {
      // 行内映射项：`- id: xxx` + 后续缩进行（与后续键同缩进，才能被 parseMap 归到同一层）
      let j = i;
      let minIndent = Infinity;
      while (j < lines.length && lines[j].indent > indent) {
        if (lines[j].indent < minIndent) minIndent = lines[j].indent;
        j++;
      }
      const baseIndent = Number.isFinite(minIndent) ? minIndent : indent + 2;
      const sub = [{ indent: baseIndent, text: rest }];
      for (let k = i; k < j; k++) sub.push(lines[k]);
      const [item] = parseMap(sub, 0, baseIndent);
      arr.push(item);
      i = j;
    } else {
      arr.push(parseScalar(rest));
    }
  }
  return [arr, i];
}

function parseNode(lines, start, indent) {
  if (start >= lines.length) return [null, start];
  if (isListItem(lines[start].text)) return parseList(lines, start, indent);
  return parseMap(lines, start, indent);
}

/** 解析 YAML 子集；空内容返回 []（cordis patch 常见为空列表） */
export function parsePatchYaml(text) {
  const lines = tokenizeYaml(text);
  if (lines.length === 0) return [];
  // 顶层是单行流式数组/映射（常见于空 patch：`[]`）
  if (lines.length === 1 && /^[[{]/.test(lines[0].text)) return parseScalar(lines[0].text);
  const [value, next] = parseNode(lines, 0, lines[0].indent);
  if (next < lines.length) {
    // 顶层后面还有内容：尝试把剩余部分视为同一列表/映射不可靠，明确报错
    throw new Error(`第 ${next + 1} 行结构无法归并`);
  }
  return value;
}

// ── 读取 profile / patch ──────────────────────────────────

function str(v) {
  return typeof v === 'string' ? v.trim() : (typeof v === 'number' ? String(v) : '');
}

function normalizeModels(raw) {
  const out = [];
  if (Array.isArray(raw)) {
    for (const m of raw) {
      if (typeof m === 'string' || typeof m === 'number') {
        const id = String(m).trim();
        if (id) out.push({ id, name: id });
      } else if (m && typeof m === 'object' && !Array.isArray(m)) {
        const id = str(m.id ?? m.model ?? m.name);
        if (id) out.push({ id, name: str(m.name ?? m.displayName ?? id) || id });
      }
    }
  } else if (raw && typeof raw === 'object') {
    for (const [key, m] of Object.entries(raw)) {
      const id = str(m && typeof m === 'object' ? (m.id ?? key) : key);
      if (!id) continue;
      const name = m && typeof m === 'object' ? str(m.name ?? m.displayName ?? id) : id;
      out.push({ id, name: name || id });
    }
  }
  return out;
}

function collectEntries(node, out, depth = 0) {
  if (!node || depth > 4) return out;
  if (Array.isArray(node)) {
    for (const item of node) {
      if (item && typeof item === 'object' && !Array.isArray(item) && ('id' in item || 'name' in item)) {
        out.push(item);
      } else if (item && typeof item === 'object') {
        collectEntries(item, out, depth + 1);
      }
    }
    return out;
  }
  if (typeof node === 'object') {
    if ('id' in node || 'name' in node) {
      out.push(node);
      return out;
    }
    for (const v of Object.values(node)) {
      if (v && typeof v === 'object') collectEntries(v, out, depth + 1);
    }
  }
  return out;
}

function entryDisabled(entry) {
  return entry && entry.disabled === true;
}

function describeNonDirect(provider, api, baseURL, apiKeyEnv) {
  if (api && api !== 'openai-completions') {
    if (/account|login|oauth|session|browser|cookie/i.test(api) || /account/i.test(provider)) {
      return '账号登录线路，不支持直连';
    }
    return '非 OpenAI 兼容接口';
  }
  if (!baseURL && !apiKeyEnv) return '缺少接口地址与密钥环境变量';
  if (!baseURL) return '缺少接口地址（baseURL）';
  if (!apiKeyEnv) return '缺少密钥环境变量（apiKeyEnv）';
  return '不支持直连';
}

function buildRoutes(entries, hostDefault, errors) {
  const routes = [];
  const llmEntry =
    entries.find((e) => !entryDisabled(e) && str(e.id) === 'llm-pi-ai') ||
    entries.find((e) => !entryDisabled(e) && str(e.name).includes('dsh-llm-pi-ai'));
  if (llmEntry) {
    const cfg = llmEntry.config && typeof llmEntry.config === 'object' ? llmEntry.config : {};
    const rawProviders = cfg.providers;
    const pairs = [];
    if (rawProviders && typeof rawProviders === 'object' && !Array.isArray(rawProviders)) {
      for (const [key, val] of Object.entries(rawProviders)) pairs.push([key, val]);
    } else if (Array.isArray(rawProviders)) {
      for (const val of rawProviders) {
        if (val && typeof val === 'object') {
          const key = str(val.provider ?? val.id ?? val.name);
          if (key) pairs.push([key, val]);
        }
      }
    } else if (rawProviders !== undefined && rawProviders !== null) {
      errors.push('llm-pi-ai 的 config.providers 不是映射结构，已忽略');
    }

    for (const [key, val] of pairs) {
      const p = val && typeof val === 'object' && !Array.isArray(val) ? val : {};
      const provider = str(key) || str(p.provider) || str(p.id);
      if (!provider) continue;
      const displayName = str(p.displayName ?? p.name) || provider;
      const api = str(p.api ?? p.type);
      const baseURL = str(p.baseURL ?? p.baseUrl ?? p.base_url ?? p.endpoint);
      const apiKeyEnv = str(p.apiKeyEnv ?? p.keyEnv ?? p.apiKeyName ?? p.env);
      const models = normalizeModels(p.models);
      const direct = (api === 'openai-completions' || (!api && baseURL && apiKeyEnv)) && Boolean(baseURL && apiKeyEnv);
      const route = { provider, displayName, api, baseURL, apiKeyEnv, models, isHostDefault: false, direct };
      if (!direct) route.reason = describeNonDirect(provider, api, baseURL, apiKeyEnv);
      routes.push(route);
    }
  }

  // 宿主默认若是内置预设但没出现在 llm-pi-ai 里，用预设信息补一条
  if (hostDefault && hostDefault.provider) {
    const preset = PRESET_ROUTES[hostDefault.provider];
    if (preset && !routes.some((r) => r.provider === hostDefault.provider)) {
      routes.push({
        provider: hostDefault.provider,
        displayName: preset.displayName,
        api: 'openai-completions',
        baseURL: preset.baseURL,
        apiKeyEnv: preset.apiKeyEnv,
        models: [{ id: preset.model, name: preset.model }],
        isHostDefault: false,
        direct: true,
      });
    }
  }

  for (const r of routes) {
    r.isHostDefault = Boolean(hostDefault && hostDefault.provider && r.provider === hostDefault.provider);
  }
  return routes;
}

function isDir(p) {
  try {
    return statSync(p).isDirectory();
  } catch {
    return false;
  }
}

function listProfiles(dshHome, errors) {
  const dir = join(dshHome, 'profiles');
  try {
    const names = readdirSync(dir, { withFileTypes: true })
      .filter((d) => d && d.isDirectory())
      .map((d) => d.name)
      .sort();
    return names;
  } catch (e) {
    if (e && e.code === 'ENOENT') {
      errors.push(`未找到 DSH profiles 目录：${dir}`);
      return [];
    }
    errors.push(`读取 DSH profiles 目录失败：${String(e?.message ?? e)}`);
    return [];
  }
}

function profileHasWeibo(dir) {
  try {
    const pkgPath = join(dir, 'package.json');
    if (existsSync(pkgPath)) {
      const raw = readFileSync(pkgPath, 'utf8');
      if (raw.includes('weibo-tide')) return true;
      try {
        const j = JSON.parse(raw);
        const bundles = j?.dsh?.profile?.bundles;
        if (JSON.stringify(bundles ?? '').includes('weibo-tide')) return true;
      } catch {
        /* package.json 坏掉时上面的 raw 搜索已经尽力 */
      }
    }
  } catch {
    /* 忽略探测失败 */
  }
  try {
    if (existsSync(join(dir, 'node_modules', 'weibo-tide'))) return true;
  } catch {
    /* 忽略 */
  }
  return false;
}

/**
 * 发现宿主模型线路。
 * @param {{env?:object, dshHome?:string, profile?:string}} opts
 * @returns {{ok:boolean, dshHome:string, profile:string, profileDir:string,
 *   hostDefault:{provider:string, model:string}|null,
 *   routes:Array<object>, errors:string[]}}
 */
export function discoverHostRoutes({ env = process.env, dshHome, profile = '' } = {}) {
  const errors = [];
  const envObj = env && typeof env === 'object' ? env : process.env;
  const envHome = String(envObj?.DSH_HOME ?? '').trim();
  const home = String(dshHome ?? '').trim() || (envHome && isAbsolute(envHome) ? envHome : join(homedir(), '.dsh'));
  const requested = String(profile ?? '').trim();
  const names = listProfiles(home, errors);

  let selected = '';
  if (requested) {
    if (names.includes(requested)) selected = requested;
    else errors.push(`指定 profile 不存在：${requested}（继续自动探测）`);
  }
  if (!selected) {
    const withPlugin = names.find((n) => profileHasWeibo(join(home, 'profiles', n)));
    if (withPlugin) selected = withPlugin;
  }
  if (!selected) {
    if (names.includes('desktop')) selected = 'desktop';
    else if (names.includes('web')) selected = 'web';
    else if (names.length) selected = names[0];
  }

  if (!selected) {
    return { ok: false, dshHome: home, profile: '', profileDir: '', hostDefault: null, routes: [], errors };
  }

  const profileDir = join(home, 'profiles', selected);
  const patchPath = join(profileDir, 'cordis.patch.yml');
  let text = '';
  try {
    text = readFileSync(patchPath, 'utf8');
  } catch (e) {
    if (e && e.code === 'ENOENT') {
      errors.push(`profile ${selected} 没有 cordis.patch.yml`);
    } else {
      errors.push(`读取 ${selected}/cordis.patch.yml 失败：${String(e?.message ?? e)}`);
    }
    return { ok: isDir(profileDir), dshHome: home, profile: selected, profileDir, hostDefault: null, routes: [], errors };
  }

  let parsed;
  try {
    parsed = parsePatchYaml(text);
  } catch (e) {
    errors.push(`解析 ${selected}/cordis.patch.yml 失败：${String(e?.message ?? e)}`);
    return { ok: false, dshHome: home, profile: selected, profileDir, hostDefault: null, routes: [], errors };
  }

  const entries = collectEntries(parsed, []);
  const defaultEntry =
    entries.find((e) => !entryDisabled(e) && str(e.id) === 'agent-default-model') ||
    entries.find((e) => !entryDisabled(e) && str(e.name).includes('dsh-agent-default-model'));

  let hostDefault = null;
  if (defaultEntry) {
    const cfg = defaultEntry.config && typeof defaultEntry.config === 'object' ? defaultEntry.config : {};
    const prov = str(cfg.provider ?? defaultEntry.provider);
    const model = str(cfg.model ?? defaultEntry.model);
    if (prov) hostDefault = { provider: prov, model };
    else errors.push('agent-default-model 缺少 provider');
  }

  const routes = buildRoutes(entries, hostDefault, errors);
  return { ok: true, dshHome: home, profile: selected, profileDir, hostDefault, routes, errors };
}

export default discoverHostRoutes;
