/**
 * weibo-tide 的客户端半边：左侧栏入口 + 「微博潮」面板（v0.2.0 版式）。
 * ============================================================================
 * 数据全部走宿主路由 /__weibo/*，面板自己不发微博请求，也不碰 cookie。
 * 只用 React.createElement，不引第三方库。
 * ============================================================================
 */
window.__ModuleLoader__.load({
  id: 'weibo-tide',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const PANEL_ID = 'weibo-tide'

    const WT_CSS = `
.wt {
  --wt-text: var(--dsw-alias-label-primary, var(--dsh-text-primary, #1f2328));
  --wt-sub: var(--dsw-alias-label-secondary, var(--dsh-text-secondary, #6b7280));
  --wt-faint: var(--dsw-alias-label-tertiary, #9aa1ab);
  --wt-border: var(--dsw-alias-border-primary, var(--dsh-border-color, #e5e7eb));
  --wt-card: var(--dsw-alias-bg-layer-1, var(--dsh-bg-elevated, #ffffff));
  --wt-soft: var(--dsw-alias-bg-layer-2, var(--dsh-bg-muted, #f3f4f6));
  --wt-accent: var(--dsw-alias-brand-primary, var(--dsh-accent-color, #3b82f6));
  --wt-ok: var(--dsw-alias-success, #15803d);
  --wt-bad: var(--dsw-alias-danger, #b42318);
  --wt-warn: var(--dsw-alias-warning, #b45309);
  --wt-switch-off: var(--dsw-alias-fill-tertiary, rgba(148, 163, 184, 0.55));
  height: 100%;
  overflow-y: auto;
  overflow-x: hidden;
  box-sizing: border-box;
  padding: 18px 20px 28px;
  color: var(--wt-text);
  font-size: 13px;
  line-height: 1.5;
}
.wt * { box-sizing: border-box; }
.wt-inner { max-width: 1240px; margin: 0 auto; min-width: 0; }

/* Hero */
.wt-hero {
  display: flex; align-items: center; gap: 14px; flex-wrap: wrap;
  padding: 14px 16px; border: 1px solid var(--wt-border); border-radius: 14px;
  background: var(--wt-card);
}
.wt-ava {
  width: 56px; height: 56px; border-radius: 50%; flex: none; overflow: hidden;
  display: flex; align-items: center; justify-content: center;
  background: #ffffff;
  box-shadow: 0 4px 12px rgba(37, 99, 235, 0.25);
}
.wt-name { margin: 0 0 4px; font-size: 16px; font-weight: 700; line-height: 1.3; }
.wt-lv { display: flex; align-items: center; gap: 8px; font-size: 11px; color: var(--wt-sub); flex-wrap: wrap; }
.wt-track {
  width: 110px; height: 6px; border-radius: 99px; overflow: hidden;
  background: var(--wt-soft); display: inline-block;
}
.wt-track > i {
  display: block; height: 100%; border-radius: 99px;
  background: linear-gradient(90deg, #38bdf8, #2563eb);
}
.wt-say {
  flex: 1 1 260px; min-width: 0; padding: 8px 12px; border-radius: 10px;
  background: var(--wt-soft); font-size: 12.5px; line-height: 1.6;
  white-space: pre-wrap; word-break: break-word;
}
.wt-say em {
  display: block; margin-top: 4px; font-style: normal;
  color: var(--wt-faint); font-size: 11px; text-align: right;
}
.wt-meta { flex: none; color: var(--wt-faint); font-size: 11px; text-align: right; line-height: 1.6; }
.wt-en { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 10.5px; }

/* Quick area */
.wt-quick {
  margin-top: 12px; padding: 12px 14px; border: 1px solid var(--wt-border);
  border-radius: 14px; background: var(--wt-card);
  display: flex; flex-direction: column; gap: 10px;
}
.wt-quick-row { display: flex; align-items: center; gap: 8px 10px; flex-wrap: wrap; }
.wt-qk { color: var(--wt-sub); font-size: 12px; }
.wt-seg { display: inline-flex; border: 1px solid var(--wt-border); border-radius: 9px; overflow: hidden; }
.wt-seg button {
  border: 0; background: transparent; color: var(--wt-sub);
  font-size: 12px; padding: 5px 10px; cursor: pointer; font-family: inherit;
}
.wt-seg button + button { border-left: 1px solid var(--wt-border); }
.wt-seg button.on { background: var(--wt-accent); color: #fff; font-weight: 600; }
.wt-seg button:disabled { opacity: 0.55; cursor: not-allowed; }
.wt-pill {
  border: 1px solid var(--wt-border); background: var(--wt-soft); color: var(--wt-sub);
  border-radius: 99px; padding: 3px 10px; font-size: 11.5px; cursor: pointer; font-family: inherit;
}
.wt-pill.ok { color: var(--wt-ok); border-color: rgba(21, 128, 61, 0.35); background: rgba(21, 128, 61, 0.08); }
.wt-pill.warn { color: var(--wt-warn); border-color: rgba(180, 83, 9, 0.35); background: rgba(180, 83, 9, 0.08); }
.wt-swlabel { display: inline-flex; align-items: center; gap: 6px; font-size: 12px; color: var(--wt-text); }
.wt-sw {
  position: relative; width: 32px; height: 18px; border-radius: 99px;
  border: 0; padding: 0; flex: none; cursor: pointer; background: var(--wt-switch-off);
  transition: background 0.15s;
}
.wt-sw::after {
  content: ''; position: absolute; top: 2px; left: 2px; width: 14px; height: 14px;
  border-radius: 50%; background: #fff; box-shadow: 0 1px 2px rgba(0, 0, 0, 0.25);
  transition: transform 0.15s;
}
.wt-sw.on { background: var(--wt-accent); }
.wt-sw.on::after { transform: translateX(14px); }
.wt-sw:disabled { opacity: 0.5; cursor: not-allowed; }
.wt-stats { display: flex; flex-wrap: wrap; gap: 4px 14px; font-size: 12px; color: var(--wt-sub); min-width: 0; }
.wt-stats b { color: var(--wt-text); font-weight: 600; }
.wt-bad { color: var(--wt-bad); }
.wt-ok { color: var(--wt-ok); }

/* Buttons */
.wt-btn {
  padding: 5px 12px; border-radius: 8px; font-size: 12px; cursor: pointer; font-family: inherit;
  border: 1px solid var(--wt-border); background: var(--wt-soft); color: var(--wt-text);
  line-height: 1.4;
}
.wt-btn:hover:not(:disabled) { filter: brightness(0.97); }
.wt-btn:disabled { opacity: 0.55; cursor: not-allowed; }
.wt-btn.primary { background: var(--wt-accent); border-color: var(--wt-accent); color: #fff; font-weight: 600; }
.wt-btn.sm { padding: 2px 8px; font-size: 11px; border-radius: 6px; }
.wt-btn.arm { background: rgba(180, 83, 9, 0.12); border-color: rgba(180, 83, 9, 0.45); color: var(--wt-warn); }
.wt-link { font-size: 11px; color: var(--wt-accent); text-decoration: none; padding: 2px 6px; border-radius: 6px; }
.wt-link:hover { text-decoration: underline; }

/* Toast */
.wt-toast {
  margin-top: 10px; padding: 7px 11px; border-radius: 9px; font-size: 12px;
  border: 1px solid transparent; word-break: break-word;
}
.wt-toast.ok { background: rgba(21, 128, 61, 0.10); color: var(--wt-ok); border-color: rgba(21, 128, 61, 0.28); }
.wt-toast.err { background: rgba(180, 35, 24, 0.10); color: var(--wt-bad); border-color: rgba(180, 35, 24, 0.28); }
.wt-toast.warn { background: rgba(180, 83, 9, 0.10); color: var(--wt-warn); border-color: rgba(180, 83, 9, 0.28); }

/* Tabs */
.wt-tabs { display: flex; gap: 6px; flex-wrap: wrap; margin: 14px 0 12px; }
.wt-tab {
  border: 0; background: transparent; color: var(--wt-sub); font-size: 13px;
  padding: 6px 14px; border-radius: 99px; cursor: pointer; font-family: inherit;
}
.wt-tab:hover { background: var(--wt-soft); color: var(--wt-text); }
.wt-tab.on { background: var(--wt-accent); color: #fff; font-weight: 600; }

/* Cards / layout */
.wt-card {
  background: var(--wt-card); border: 1px solid var(--wt-border);
  border-radius: 14px; padding: 14px; min-width: 0;
}
.wt-card h2 { margin: 0 0 10px; font-size: 13.5px; font-weight: 700; }
.wt-cols { display: grid; grid-template-columns: minmax(0, 1fr) 300px; gap: 14px; align-items: start; }
@media (max-width: 980px) { .wt-cols { grid-template-columns: minmax(0, 1fr); } }
.wt-col { display: flex; flex-direction: column; gap: 12px; min-width: 0; }
.wt-day + .wt-day { margin-top: 10px; }
.wt-empty { color: var(--wt-faint); font-size: 12px; padding: 4px 0; line-height: 1.6; }

/* Overview */
.wt-ov { display: flex; align-items: center; gap: 16px; flex-wrap: wrap; }
.wt-donut { display: flex; align-items: center; gap: 12px; }
.wt-ring { width: 78px; height: 78px; border-radius: 50%; flex: none; display: flex; align-items: center; justify-content: center; }
.wt-ring-in {
  width: 58px; height: 58px; border-radius: 50%; background: var(--wt-card);
  display: flex; flex-direction: column; align-items: center; justify-content: center; line-height: 1.1;
}
.wt-ring-in b { font-size: 15px; font-weight: 700; }
.wt-ring-in span { font-size: 9.5px; color: var(--wt-faint); }
.wt-legend { display: flex; flex-direction: column; gap: 4px; font-size: 11.5px; color: var(--wt-sub); }
.wt-legend i { display: inline-block; width: 8px; height: 8px; border-radius: 2px; margin-right: 6px; }
.wt-ov-right { flex: 1 1 240px; min-width: 0; }
.wt-nums { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px; }
.wt-nums > div { text-align: center; padding: 6px 4px; border-radius: 10px; background: var(--wt-soft); }
.wt-nums b { display: block; font-size: 16px; font-weight: 700; line-height: 1.3; }
.wt-nums span { font-size: 10.5px; color: var(--wt-faint); }
.wt-bars { display: flex; align-items: flex-end; gap: 6px; height: 64px; margin-top: 10px; }
.wt-barcol { flex: 1; min-width: 0; display: flex; flex-direction: column; align-items: center; gap: 3px; }
.wt-bartrack { height: 44px; width: 100%; display: flex; align-items: flex-end; justify-content: center; }
.wt-bar {
  width: 60%; max-width: 18px; min-width: 4px; border-radius: 4px 4px 2px 2px;
  background: linear-gradient(180deg, #60a5fa, #2563eb);
}
.wt-bar.zero { background: var(--wt-border); }
.wt-barlab { font-size: 9.5px; color: var(--wt-faint); line-height: 1.2; }
.wt-chips { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 12px; }
.wt-chip {
  border: 1px solid var(--wt-border); background: var(--wt-soft); color: var(--wt-sub);
  border-radius: 99px; padding: 2px 10px; font-size: 11.5px; cursor: pointer; font-family: inherit;
}
.wt-chip.on { background: var(--wt-accent); border-color: var(--wt-accent); color: #fff; }
.wt-tag {
  display: inline-block; font-size: 10.5px; padding: 1px 6px; border-radius: 6px;
  background: rgba(59, 130, 246, 0.10); color: var(--wt-accent);
}
.wt-today-like { margin-top: 10px; font-size: 12px; color: var(--wt-sub); }
.wt-today-like b { color: var(--wt-text); font-weight: 600; }

/* Day groups + cover wall */
.wt-dayhead { display: flex; align-items: center; gap: 8px; margin: 4px 0 8px; }
.wt-dayhead h3 { margin: 0; font-size: 13px; font-weight: 700; }
.wt-dayhead .m { color: var(--wt-faint); font-size: 11.5px; }
.wt-more {
  margin-left: auto; border: 0; background: none; color: var(--wt-faint);
  font-size: 11px; cursor: pointer; padding: 0 2px; font-family: inherit;
}
.wt-more:hover { color: var(--wt-accent); }
.wt-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; }
@media (max-width: 980px) { .wt-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
@media (max-width: 640px) { .wt-grid { grid-template-columns: minmax(0, 1fr); } }
.wt-carditem {
  border: 1px solid var(--wt-border); border-radius: 12px; overflow: hidden;
  background: var(--wt-card); display: flex; flex-direction: column; min-width: 0;
}
.wt-cover {
  position: relative; height: 112px; flex: none; overflow: hidden;
  background: linear-gradient(135deg, rgba(59, 130, 246, 0.22), rgba(14, 165, 233, 0.12));
}
.wt-cover img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; display: block; }
.wt-cover-ph {
  position: absolute; inset: 0; display: flex; align-items: center; justify-content: center;
  padding: 10px; font-size: 11.5px; color: var(--wt-sub); text-align: center;
  line-height: 1.5; overflow: hidden; word-break: break-word;
}
.wt-badges {
  position: absolute; top: 6px; left: 6px; right: 6px; z-index: 1;
  display: flex; justify-content: space-between; align-items: flex-start; gap: 6px;
  pointer-events: none;
}
.wt-badges .wt-bl { max-width: 62%; min-width: 0; display: flex; }
.wt-br { display: flex; gap: 4px; flex-wrap: wrap; justify-content: flex-end; }
.wt-badge {
  font-size: 10px; padding: 1px 6px; border-radius: 99px; line-height: 1.5;
  background: rgba(15, 23, 42, 0.62); color: #fff;
  max-width: 100%; overflow: hidden; white-space: nowrap; text-overflow: ellipsis;
}
.wt-badge.ok { background: rgba(21, 128, 61, 0.86); }
.wt-badge.skip { background: rgba(71, 85, 105, 0.78); }
.wt-badge.liked { background: rgba(225, 29, 72, 0.84); }
.wt-badge.replied { background: rgba(37, 99, 235, 0.86); }
.wt-ibody { padding: 8px 10px 10px; display: flex; flex-direction: column; gap: 6px; min-width: 0; flex: 1; }
.wt-itext {
  font-size: 12.5px; line-height: 1.55; color: var(--wt-text);
  display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical;
  overflow: hidden; word-break: break-word;
}
.wt-imeta { font-size: 11px; color: var(--wt-faint); line-height: 1.5; word-break: break-all; }
.wt-imeta b { color: var(--wt-sub); font-weight: 600; }
.wt-iact { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin-top: auto; }

/* Right side panel */
.wt-side { display: flex; flex-direction: column; gap: 14px; }
.wt-sblock + .wt-sblock { border-top: 1px dashed var(--wt-border); padding-top: 12px; }
.wt-sh { display: flex; align-items: center; gap: 8px; margin-bottom: 6px; }
.wt-sh h2 { margin: 0; font-size: 12.5px; font-weight: 700; }
.wt-scnt { color: var(--wt-faint); font-size: 10.5px; }
.wt-slist { display: flex; flex-direction: column; gap: 5px; font-size: 11.5px; color: var(--wt-sub); }
.wt-srow { display: flex; align-items: baseline; gap: 6px; min-width: 0; }
.wt-srow .wt-txt { flex: 1; min-width: 0; word-break: break-word; overflow-wrap: anywhere; }
.wt-time { color: var(--wt-faint); flex: none; font-variant-numeric: tabular-nums; }

/* Memory */
.wt-memlist { display: flex; flex-direction: column; gap: 10px; }
.wt-memitem {
  border: 1px solid var(--wt-border); border-radius: 10px;
  padding: 10px 12px; background: var(--wt-soft); min-width: 0;
}
.wt-memhead {
  display: flex; flex-wrap: wrap; align-items: center; gap: 4px 10px;
  font-size: 11.5px; color: var(--wt-faint); margin-bottom: 4px;
}
.wt-memhead b { color: var(--wt-text); font-weight: 600; }
.wt-memtext { font-size: 12.5px; line-height: 1.6; white-space: pre-wrap; word-break: break-word; }
.wt-vnote {
  font-size: 11.5px; line-height: 1.5; font-weight: 600;
  color: var(--wt-accent); word-break: break-word;
  padding: 4px 7px; border-radius: 7px;
  background: rgba(59, 130, 246, 0.08); border: 1px solid rgba(59, 130, 246, 0.18);
}
.wt-ai-reason { font-size: 10.5px; line-height: 1.5; color: var(--wt-faint); word-break: break-word; }

/* Diary */
.wt-diary { white-space: pre-wrap; word-break: break-word; line-height: 1.7; font-size: 13px; }

/* Hot / feed */
.wt-hotrow { display: flex; align-items: baseline; gap: 10px; padding: 6px 2px; border-bottom: 1px solid var(--wt-border); }
.wt-hotrow:last-child { border-bottom: 0; }
.wt-rank { width: 24px; flex: none; text-align: right; color: var(--wt-faint); font-variant-numeric: tabular-nums; }
.wt-rank.top { color: #e05a1e; font-weight: 700; }
.wt-hotword { flex: 1; min-width: 0; word-break: break-word; }
.wt-hotnote {
  flex: none; max-width: 40%; color: var(--wt-faint); font-size: 11px;
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.wt-feeditem { padding: 10px 0; border-bottom: 1px solid var(--wt-border); }
.wt-feeditem:last-child { border-bottom: 0; }
.wt-feedhead { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 8px; font-size: 12px; }
.wt-feedhead b { font-weight: 600; }
.wt-feedstats { color: var(--wt-faint); font-size: 11px; margin-left: auto; }
.wt-feedtext { margin: 6px 0; line-height: 1.6; white-space: pre-wrap; word-break: break-word; }

/* Post / settings inputs */
.wt-textarea {
  width: 100%; padding: 9px 11px; border-radius: 10px; border: 1px solid var(--wt-border);
  background: var(--wt-card); color: var(--wt-text); font-size: 13px; line-height: 1.6;
  resize: vertical; font-family: inherit;
}
.wt-input {
  width: 96px; padding: 4px 8px; border-radius: 7px; border: 1px solid var(--wt-border);
  background: var(--wt-card); color: var(--wt-text); font-size: 12px; font-family: inherit;
}
.wt-input.wide { width: 180px; max-width: 100%; }
.wt-select {
  padding: 4px 8px; border-radius: 7px; border: 1px solid var(--wt-border);
  background: var(--wt-card); color: var(--wt-text); font-size: 12px; font-family: inherit;
}
.wt-textarea:focus, .wt-input:focus, .wt-select:focus {
  outline: 2px solid rgba(59, 130, 246, 0.35); outline-offset: 1px;
}
.wt-check { width: 15px; height: 15px; accent-color: var(--wt-accent); cursor: pointer; flex: none; }
.wt-setcard { margin-bottom: 12px; }
.wt-setrow { display: flex; align-items: center; gap: 10px; padding: 6px 0; flex-wrap: wrap; }
.wt-setblock { padding: 8px 0; }
.wt-setblock + .wt-setrow, .wt-setrow + .wt-setblock, .wt-setrow + .wt-setrow, .wt-setblock + .wt-setblock {
  border-top: 1px dashed var(--wt-border);
}
.wt-setlab { flex: 1 1 220px; min-width: 0; font-size: 12.5px; }
.wt-sethint { display: block; color: var(--wt-faint); font-size: 11px; margin-top: 2px; line-height: 1.5; }
.wt-checkrow {
  display: flex; align-items: flex-start; gap: 8px; cursor: pointer;
  flex: 1 1 220px; min-width: 0; font-size: 12.5px;
}
.wt-checkrow .wt-check { margin-top: 3px; }
.wt-subhead {
  margin: 12px 0 2px; padding-top: 10px; border-top: 1px dashed var(--wt-border);
  font-size: 12px; font-weight: 700; color: var(--wt-sub);
}

/* v0.5.0 */
.wt-riskbar {
  margin-top: 10px; padding: 8px 12px; border-radius: 12px;
  border: 1px solid rgba(180, 35, 24, 0.35); background: rgba(180, 35, 24, 0.08);
  color: var(--wt-bad); font-size: 12.5px; display: flex; align-items: center;
  gap: 10px; flex-wrap: wrap;
}
.wt-riskbar .wt-risktext { flex: 1 1 220px; min-width: 0; word-break: break-word; }
.wt-route-row { display: flex; flex-wrap: wrap; align-items: baseline; gap: 6px; padding: 3px 0; font-size: 12px; }
.wt-route-row .wt-route-name { font-weight: 600; }
.wt-route-row .wt-route-meta { color: var(--wt-faint); font-size: 11px; word-break: break-all; }
.wt-badge.fav { background: rgba(217, 119, 6, 0.88); }
.wt-logrow {
  display: flex; flex-wrap: wrap; gap: 4px 8px; padding: 5px 0;
  border-bottom: 1px dashed var(--wt-border); font-size: 11.5px; color: var(--wt-sub);
}
.wt-logrow:last-child { border-bottom: 0; }
.wt-logrow .wt-logresult { flex: 1 1 200px; min-width: 0; word-break: break-word; color: var(--wt-text); }
.wt-archive-pre {
  white-space: pre-wrap; word-break: break-word; line-height: 1.65;
  font-size: 12.5px; background: var(--wt-soft); border-radius: 10px;
  padding: 10px 12px; margin-top: 8px; max-height: 420px; overflow: auto;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
}
`

    // ── 小工具 ──────────────────────────────────────────────
    function pad2(n) {
      return String(n).padStart(2, '0')
    }
    function numOf(v) {
      const n = Number(v)
      return Number.isFinite(n) ? n : 0
    }
    function errText(e) {
      return String((e && e.message) || e || '未知错误')
    }
    function hhmm(ts) {
      if (!ts) return '--:--'
      const d = new Date(ts)
      if (Number.isNaN(d.getTime())) return String(ts).slice(0, 16)
      return pad2(d.getHours()) + ':' + pad2(d.getMinutes())
    }
    function dayKeyLocal(d) {
      return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate())
    }
    function fmtWhen(at) {
      if (!at) return ''
      const d = new Date(at)
      if (Number.isNaN(d.getTime())) return String(at)
      const key = dayKeyLocal(d)
      if (key === dayKeyLocal(new Date())) return pad2(d.getHours()) + ':' + pad2(d.getMinutes())
      return key + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes())
    }
    function prevDayKey(key) {
      if (!key) return ''
      const d = new Date(String(key) + 'T12:00:00')
      if (Number.isNaN(d.getTime())) return ''
      d.setDate(d.getDate() - 1)
      return dayKeyLocal(d)
    }

    /** 面板头像（内置的小图标，不依赖外部资源） */
    const WT_ICON = 'data:image/jpeg;base64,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'

    /** 侧边栏头像（也拿来放大做面板头像） */
    function TideIcon(props) {
      const size = (props && props.size) || 20
      return h('img', {
        src: WT_ICON,
        alt: '微博潮',
        width: size,
        height: size,
        draggable: false,
        'aria-hidden': true,
        style: { display: 'block', width: size, height: size, objectFit: 'cover', borderRadius: '50%' },
      })
    }

    function Switch({ on, disabled, title, onChange }) {
      return h('button', {
        type: 'button',
        role: 'switch',
        'aria-checked': on ? 'true' : 'false',
        className: 'wt-sw' + (on ? ' on' : ''),
        disabled: !!disabled,
        title: title || '',
        onClick: () => { if (!disabled) onChange(!on) },
      })
    }

    // ── 网络小封装（只走 /__weibo/*）──────────────────────────
    async function postJson(path, body, timeoutMs) {
      const init = {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body || {}),
      }
      if (timeoutMs) init.signal = AbortSignal.timeout(timeoutMs)
      const r = await fetch(path, init)
      const j = await r.json().catch(() => null)
      if (!r.ok) throw new Error((j && j.error) || ('HTTP ' + r.status))
      if (!j || typeof j !== 'object' || Array.isArray(j)) throw new Error('返回不是合法 JSON')
      if (j.error) throw new Error(j.error)
      return j
    }

    // ── 设置页输入控件：本地 state + 失焦保存 + 保存失败回退 ──
    function SetNum({ label, value, min, max, hint, disabled, onSave }) {
      const [txt, setTxt] = React.useState(String(value ?? ''))
      React.useEffect(() => { setTxt(String(value ?? '')) }, [value])
      const commit = () => {
        if (disabled) return
        const prev = String(value ?? '')
        const raw = txt.trim()
        if (raw === '') { setTxt(prev); return }
        let n = Math.floor(Number(raw))
        if (!Number.isFinite(n)) { setTxt(prev); return }
        if (typeof min === 'number' && n < min) n = min
        if (typeof max === 'number' && n > max) n = max
        setTxt(String(n))
        if (n !== Number(value)) {
          const r = onSave(n)
          if (r && typeof r.then === 'function') {
            r.then((ok) => { if (ok === false) setTxt(prev) })
          }
        }
      }
      return h('div', { className: 'wt-setrow' }, [
        h('span', { key: 'l', className: 'wt-setlab' }, [
          label,
          hint ? h('span', { key: 'h', className: 'wt-sethint' }, hint) : null,
        ]),
        h('input', {
          key: 'i',
          type: 'number',
          className: 'wt-input',
          value: txt,
          min,
          max,
          disabled: !!disabled,
          onChange: (e) => setTxt(e.target.value),
          onBlur: commit,
          onKeyDown: (e) => { if (e.key === 'Enter') { e.preventDefault(); e.target.blur() } },
        }),
      ])
    }

    function SetText({ label, value, placeholder, hint, wide, disabled, onSave }) {
      const [txt, setTxt] = React.useState(String(value ?? ''))
      React.useEffect(() => { setTxt(String(value ?? '')) }, [value])
      const commit = () => {
        if (disabled) return
        const prev = String(value ?? '')
        const next = txt.trim()
        setTxt(next)
        if (next === prev) return
        const r = onSave(next)
        if (r && typeof r.then === 'function') {
          r.then((ok) => { if (ok === false) setTxt(prev) })
        }
      }
      return h('div', { className: 'wt-setrow' }, [
        h('span', { key: 'l', className: 'wt-setlab' }, [
          label,
          hint ? h('span', { key: 'h', className: 'wt-sethint' }, hint) : null,
        ]),
        h('input', {
          key: 'i',
          type: 'text',
          className: 'wt-input' + (wide ? ' wide' : ''),
          value: txt,
          placeholder: placeholder || '',
          disabled: !!disabled,
          onChange: (e) => setTxt(e.target.value),
          onBlur: commit,
          onKeyDown: (e) => { if (e.key === 'Enter') { e.preventDefault(); e.target.blur() } },
        }),
      ])
    }

    function SetArea({ label, value, placeholder, hint, rows, block, disabled, onSave }) {
      const [txt, setTxt] = React.useState(String(value ?? ''))
      React.useEffect(() => { setTxt(String(value ?? '')) }, [value])
      const commit = () => {
        if (disabled) return
        const prev = String(value ?? '')
        if (txt === prev) return
        const r = onSave(txt)
        if (r && typeof r.then === 'function') {
          r.then((ok) => { if (ok === false) setTxt(prev) })
        }
      }
      const ta = h('textarea', {
        key: 'ta',
        className: 'wt-textarea',
        rows: rows || 3,
        value: txt,
        placeholder: placeholder || '',
        disabled: !!disabled,
        style: { fontSize: 12, fontFamily: 'inherit' },
        onChange: (e) => setTxt(e.target.value),
        onBlur: commit,
      })
      if (block) {
        return h('div', { className: 'wt-setblock' }, [
          h('div', { key: 'l', className: 'wt-setlab' }, [
            label,
            hint ? h('span', { key: 'h', className: 'wt-sethint' }, hint) : null,
          ]),
          h('div', { key: 't', style: { marginTop: 6 } }, ta),
        ])
      }
      return h('div', { className: 'wt-setrow' }, [
        h('span', { key: 'l', className: 'wt-setlab' }, [
          label,
          hint ? h('span', { key: 'h', className: 'wt-sethint' }, hint) : null,
        ]),
        h('div', { key: 't', style: { flex: '1 1 280px', minWidth: 0, maxWidth: 420 } }, ta),
      ])
    }

    function SetCheck({ label, hint, checked, disabled, onChange }) {
      return h('div', { className: 'wt-setrow' }, [
        h('label', { key: 'l', className: 'wt-checkrow' }, [
          h('input', {
            key: 'i',
            type: 'checkbox',
            className: 'wt-check',
            checked: !!checked,
            disabled: !!disabled,
            onChange: (e) => onChange(e.target.checked),
          }),
          h('span', { key: 's' }, [
            h('span', { key: 't' }, label),
            hint ? h('span', { key: 'h', className: 'wt-sethint' }, hint) : null,
          ]),
        ]),
      ])
    }

    function SetSelect({ label, hint, value, options, disabled, onSave }) {
      const [v, setV] = React.useState(String(value ?? ''))
      React.useEffect(() => { setV(String(value ?? '')) }, [value])
      const prev = String(value ?? '')
      return h('div', { className: 'wt-setrow' }, [
        h('span', { key: 'l', className: 'wt-setlab' }, [
          label,
          hint ? h('span', { key: 'h', className: 'wt-sethint' }, hint) : null,
        ]),
        h('select', {
          key: 's',
          className: 'wt-select',
          value: v,
          disabled: !!disabled,
          onChange: (e) => {
            const nv = e.target.value
            setV(nv)
            if (nv === prev) return
            const r = onSave(nv)
            if (r && typeof r.then === 'function') {
              r.then((ok) => { if (ok === false) setV(prev) })
            }
          },
        }, options.map(([id, text]) => h('option', { key: id, value: id }, text))),
      ])
    }

    // ── 历史墙卡片 ──────────────────────────────────────────
    function HistCard({ item, canWrite, onLike, onUndo, onFav, onComment }) {
      const [imgErr, setImgErr] = React.useState(false)
      const [armed, setArmed] = React.useState(false)

      const pics = Array.isArray(item.pics) ? item.pics : []
      const pic = pics.length && pics[0] ? String(pics[0]) : ''
      const showImg = !!pic && !imgErr
      const text = String(item.text ?? '')
      const mid = String(item.mid ?? '')
      const picked = Boolean(item.picked)
      const liked = Boolean(item.liked)
      const favorited = Boolean(item.favorited)
      const replied = Boolean(item.replied)
      const skipReason = String(item.skipReason || '') || '其他'
      const author = String(item.author || '未知')
      const date = String(item.date || '')
      const time = item.at ? hhmm(item.at) : ''
      const valueNote = String(item.valueNote ?? '')
      const aiReason = String(item.aiReason ?? '')

      const cover = h('div', { key: 'cover', className: 'wt-cover' }, [
        showImg
          ? h('img', {
              key: 'img',
              src: pic,
              alt: '',
              loading: 'lazy',
              onError: () => setImgErr(true),
            })
          : h('div', { key: 'ph', className: 'wt-cover-ph' }, text.slice(0, 30) || '（无正文）'),
        h('div', { key: 'bd', className: 'wt-badges' }, [
          h('div', { key: 'l', className: 'wt-bl' },
            picked
              ? h('span', { key: 'b', className: 'wt-badge ok' }, '已归档')
              : h('span', { key: 'b', className: 'wt-badge skip', title: '跳过原因：' + skipReason }, '跳过 · ' + skipReason),
          ),
          (liked || favorited || replied)
            ? h('div', { key: 'r', className: 'wt-br' }, [
                liked ? h('span', { key: 'lk', className: 'wt-badge liked' }, '已赞 ✓') : null,
                favorited ? h('span', { key: 'fv', className: 'wt-badge fav' }, '已收藏') : null,
                replied ? h('span', { key: 'rp', className: 'wt-badge replied' }, '已评') : null,
              ])
            : null,
        ]),
      ])

      const meta = h('div', { key: 'meta', className: 'wt-imeta' }, [
        h('b', { key: 'a' }, '@' + author),
        ' · ' + date + (time ? ' ' + time : ''),
        ' · 赞 ' + numOf(item.likes) + ' · 评 ' + numOf(item.comments) + ' · 转 ' + numOf(item.reposts),
      ])

      const actions = h('div', { key: 'act', className: 'wt-iact' }, [
        liked
          ? h('button', {
              key: 'undo',
              type: 'button',
              className: 'wt-btn sm' + (armed ? ' arm' : ''),
              disabled: !canWrite,
              title: armed ? '再点一下确认撤销赞' : '撤销赞',
              onClick: () => {
                if (!canWrite) return
                if (!armed) { setArmed(true); return }
                setArmed(false)
                onUndo(mid)
              },
            }, armed ? '撤销？' : '撤销赞')
          : h('button', {
              key: 'like',
              type: 'button',
              className: 'wt-btn sm',
              disabled: !canWrite,
              title: canWrite ? '点赞' : '未登录时不能点赞',
              onClick: () => { if (canWrite) onLike(mid) },
            }, '赞'),
        h('button', {
          key: 'fav',
          type: 'button',
          className: 'wt-btn sm',
          disabled: !canWrite,
          title: canWrite ? (favorited ? '取消收藏' : '收藏') : '未登录时不能收藏',
          onClick: () => { if (canWrite && onFav) onFav(mid, !favorited) },
        }, favorited ? '取消收藏' : '收藏'),
        h('button', {
          key: 'cm',
          type: 'button',
          className: 'wt-btn sm',
          disabled: !canWrite,
          title: canWrite ? '评论' : '未登录时不能评论',
          onClick: () => { if (canWrite) onComment(mid) },
        }, '评论'),
        h('a', {
          key: 'open',
          className: 'wt-link',
          href: 'https://m.weibo.cn/detail/' + encodeURIComponent(mid),
          target: '_blank',
          rel: 'noopener noreferrer',
        }, '打开'),
      ])

      return h('div', {
        className: 'wt-carditem',
        onMouseLeave: () => { if (armed) setArmed(false) },
      }, [
        cover,
        h('div', { key: 'body', className: 'wt-ibody' }, [
          text ? h('div', { key: 'tx', className: 'wt-itext', title: text }, text) : null,
          valueNote ? h('div', { key: 'vn', className: 'wt-vnote', title: '价值判断：' + valueNote }, '✦ 价值判断：' + valueNote) : null,
          aiReason ? h('div', { key: 'ar', className: 'wt-ai-reason', title: 'AI 挑中：' + aiReason }, 'AI 挑中：' + aiReason) : null,
          meta,
          actions,
        ]),
      ])
    }

    // ── 历史页右列：守护记录 / 回复记录 / 鱼记得 ────────────
    function SidePanel({ scans, replies, memory, fold, setFold, onVerify, verifyBusy }) {
      const scanRows = (Array.isArray(scans) ? scans : []).map((s, i) => {
        const sk = (s && s.skipped && typeof s.skipped === 'object') ? s.skipped : {}
        const tip = '跳过：纯水 ' + numOf(sk.junk) + ' · 自己 ' + numOf(sk.self)
          + ' · 已回 ' + numOf(sk.seen) + ' · 不在白名单 ' + numOf(sk.notWhitelist)
        return h('div', { key: 's' + i, className: 'wt-srow', title: tip }, [
          h('span', { key: 't', className: 'wt-time' }, hhmm(s && s.ts)),
          h('span', { key: 'x', className: 'wt-txt' },
            '扫 ' + numOf(s && s.posts) + ' 帖 ' + numOf(s && s.comments) + ' 评 → 派 ' + numOf(s && s.queued) + ' 条'),
        ])
      })

      const verifyBadge = (r) => {
        const v = r && r.verify
        if (!v || typeof v !== 'object') {
          return h('span', { key: 'v', className: 'wt-badge', title: '还没有复核' }, '未复核')
        }
        if (v.ok === true && v.found === true) {
          return h('span', { key: 'v', className: 'wt-badge ok', title: '已复核：子评论列表里找到了这条回复' }, '已复核')
        }
        if (v.ok === true) {
          return h('span', { key: 'v', className: 'wt-badge skip', title: '已复核：子评论列表里没找到（可能延迟或已删除）' }, '未找到')
        }
        return h('span', { key: 'v', className: 'wt-badge liked', title: '复核失败：' + String(v.error || '') }, '复核失败')
      }

      const repRows = (Array.isArray(replies) ? replies : []).map((r, i) => {
        const quote = String((r && r.quote) || '')
        const q = quote.length > 26 ? quote.slice(0, 26) + '…' : quote
        const ok = !!(r && r.ok)
        const detail = ok ? String((r && r.text) || '') : String((r && (r.error || r.text)) || '')
        const tip = (ok ? '' : '失败：') + detail + (quote ? (ok ? ' · 原评论：' : '；原评论：') + quote : '')
        return h('div', { key: 'r' + i, className: 'wt-srow', title: tip || undefined }, [
          h('span', { key: 't', className: 'wt-time' }, hhmm(r && r.ts)),
          h('span', { key: 'x', className: 'wt-txt' }, String((r && r.uname) || '某人') + '「' + q + '」'),
          verifyBadge(r),
          h('span', { key: 'k', className: ok ? 'wt-ok' : 'wt-bad' }, ok ? '✓' : '✕'),
        ])
      })

      const memRev = Array.isArray(memory) ? memory.slice().reverse() : []
      const memRows = memRev.map((m, i) => {
        const txt = String((m && (m.text ?? m.t ?? m._badLine)) || '')
        const short = txt.length > 36 ? txt.slice(0, 36) + '…' : txt
        const author = String((m && m.author) || '')
        return h('div', { key: 'm' + i, className: 'wt-srow', title: txt }, [
          h('span', { key: 'x', className: 'wt-txt' }, (author ? '@' + author + ' · ' : '') + short),
        ])
      })

      const block = (key, title, rows, emptyText) => {
        const fk = 'side:' + key
        const open = !!fold[fk]
        const shown = open ? rows : rows.slice(0, 5)
        return h('div', { key: 'blk:' + key, className: 'wt-sblock' }, [
          h('div', { key: 'h', className: 'wt-sh' }, [
            h('h2', { key: 't' }, title),
            rows.length ? h('span', { key: 'c', className: 'wt-scnt' }, rows.length + ' 条') : null,
            rows.length > 5
              ? h('button', {
                  key: 'x',
                  type: 'button',
                  className: 'wt-more',
                  onClick: () => setFold(Object.assign({}, fold, { [fk]: !open })),
                }, open ? '收起' : '展开')
              : null,
          ]),
          rows.length
            ? h('div', { key: 'l', className: 'wt-slist' }, shown)
            : h('div', { key: 'e', className: 'wt-empty' }, emptyText),
        ])
      }

      return h('div', { className: 'wt-card' }, [
        h('div', { key: 'va', className: 'wt-setrow', style: { paddingTop: 0 } }, [
          h('span', { key: 'l', className: 'wt-setlab', style: { fontSize: 11.5 } }, [
            '回复复核',
            h('span', { key: 'h', className: 'wt-sethint' }, '检查回复是否真的出现在子评论列表里'),
          ]),
          h('button', {
            key: 'b',
            type: 'button',
            className: 'wt-btn sm',
            disabled: !!verifyBusy || !onVerify,
            onClick: () => { if (onVerify && !verifyBusy) onVerify() },
          }, verifyBusy ? '复核中…' : '复核最近回复'),
        ]),
        h('div', { key: 'side', className: 'wt-side' }, [
          block('log', '守护记录', scanRows, '还没扫过'),
          block('reply', '回复记录', repRows, '还没有回复记录'),
          block('mem', '鱼记得', memRows, '还没记住什么'),
        ]),
      ])
    }

    // ── 热搜页 ─────────────────────────────────────────────
    function HotView({ st, loading, err, onRetry }) {
      if (!st) {
        if (loading) return h('div', { className: 'wt-card' }, h('div', { className: 'wt-empty' }, '热搜读取中…'))
        return h('div', { className: 'wt-card' }, [
          h('div', { key: 'e', className: 'wt-bad' }, err || '读取失败：没有拿到数据'),
          h('button', { key: 'b', type: 'button', className: 'wt-btn', style: { marginTop: 8 }, onClick: onRetry }, '重试'),
        ])
      }
      const hot = Array.isArray(st.hot) ? st.hot : []
      return h('div', { className: 'wt-card' }, [
        err ? h('div', { key: 'err', className: 'wt-bad', style: { marginBottom: 8, wordBreak: 'break-word' } }, err) : null,
        st.hotError
          ? h('div', { key: 'he', className: 'wt-bad', style: { marginBottom: 8, wordBreak: 'break-word' } }, '热搜读取失败：' + st.hotError)
          : null,
        hot.length === 0
          ? (st.hotError ? null : h('div', { key: 'empty', className: 'wt-empty' }, loading ? '读取中…' : '暂无热搜'))
          : h('div', { key: 'list' }, hot.map((x, i) => {
              const rank = x.rank ?? (i + 1)
              return h('div', { key: 'h' + i, className: 'wt-hotrow' }, [
                h('span', { key: 'r', className: 'wt-rank' + (Number(rank) <= 3 ? ' top' : '') }, String(rank)),
                h('span', { key: 'w', className: 'wt-hotword' }, String(x.word ?? '')),
                x.note ? h('span', { key: 'n', className: 'wt-hotnote', title: String(x.note) }, String(x.note)) : null,
              ])
            })),
      ])
    }

    // ── 热门流页 ───────────────────────────────────────────
    function FeedView({ st, loading, err, busy, onRetry, onLike, onFav, onComment }) {
      if (!st) {
        if (loading) return h('div', { className: 'wt-card' }, h('div', { className: 'wt-empty' }, '热门流读取中…'))
        return h('div', { className: 'wt-card' }, [
          h('div', { key: 'e', className: 'wt-bad' }, err || '读取失败：没有拿到数据'),
          h('button', { key: 'b', type: 'button', className: 'wt-btn', style: { marginTop: 8 }, onClick: onRetry }, '重试'),
        ])
      }
      const feed = Array.isArray(st.feed) ? st.feed : []
      const login = !!(st.login && st.login.login)
      const canWrite = login && !busy
      return h('div', { className: 'wt-card' }, [
        err ? h('div', { key: 'err', className: 'wt-bad', style: { marginBottom: 8, wordBreak: 'break-word' } }, err) : null,
        st.feedError
          ? h('div', { key: 'fe', className: 'wt-bad', style: { marginBottom: 8, wordBreak: 'break-word' } }, '热门流读取失败：' + st.feedError)
          : null,
        st.loginError
          ? h('div', { key: 'le', className: 'wt-bad', style: { marginBottom: 8, wordBreak: 'break-word' } }, '登录态读取出错：' + st.loginError)
          : null,
        !login ? h('div', { key: 'nl', className: 'wt-empty', style: { marginBottom: 6 } }, '未登录：只能看，不能赞或评论。') : null,
        feed.length === 0
          ? (st.feedError ? null : h('div', { key: 'empty', className: 'wt-empty' }, loading ? '读取中…' : '暂无热门内容'))
          : h('div', { key: 'list' }, feed.map((p, i) => {
              const mid = String((p && p.mid) ?? '')
              return h('div', { key: (mid || 'f') + ':' + i, className: 'wt-feeditem' }, [
                h('div', { key: 'hd', className: 'wt-feedhead' }, [
                  h('b', { key: 'a' }, '@' + String((p && p.author) ?? '')),
                  h('span', { key: 's', className: 'wt-feedstats' },
                    '转 ' + numOf(p && p.reposts) + ' · 评 ' + numOf(p && p.comments) + ' · 赞 ' + numOf(p && p.likes)),
                ]),
                h('div', { key: 'tx', className: 'wt-feedtext' }, String((p && p.text) ?? '')),
                h('div', { key: 'act', className: 'wt-iact' }, [
                  h('button', {
                    key: 'like', type: 'button', className: 'wt-btn sm',
                    disabled: !canWrite || !mid,
                    onClick: () => { if (canWrite && mid) onLike(mid) },
                  }, '赞'),
                  h('button', {
                    key: 'fav', type: 'button', className: 'wt-btn sm',
                    disabled: !canWrite || !mid,
                    title: (p && p.favorited) ? '取消收藏' : '收藏',
                    onClick: () => { if (canWrite && mid && onFav) onFav(mid, !(p && p.favorited)) },
                  }, (p && p.favorited) ? '取消收藏' : '收藏'),
                  (p && p.favorited) ? h('span', { key: 'fvb', className: 'wt-badge fav' }, '已收藏') : null,
                  h('button', {
                    key: 'cm', type: 'button', className: 'wt-btn sm',
                    disabled: !canWrite || !mid,
                    onClick: () => { if (canWrite && mid) onComment(mid) },
                  }, '评论'),
                ]),
              ])
            })),
      ])
    }

    // ── 发博页 ─────────────────────────────────────────────
    function PostView({ login, busy, draft, setDraft, visible, setVisible, onPost }) {
      const canPost = !!login && !busy && String(draft || '').trim().length > 0
      return h('div', { className: 'wt-card' }, [
        h('textarea', {
          key: 'ta',
          className: 'wt-textarea',
          rows: 7,
          value: draft,
          placeholder: '写点什么…',
          onChange: (e) => setDraft(e.target.value),
        }),
        h('div', { key: 'row', className: 'wt-quick-row', style: { marginTop: 10 } }, [
          h('label', { key: 'vis', className: 'wt-swlabel' }, [
            h('input', {
              key: 'i',
              type: 'checkbox',
              className: 'wt-check',
              checked: visible === 1,
              onChange: (e) => setVisible(e.target.checked ? 1 : 0),
            }),
            h('span', { key: 't' }, '仅自己可见'),
          ]),
          h('span', { key: 'sp', style: { flex: 1 } }),
          h('span', { key: 'n', style: { color: 'var(--wt-faint)', fontSize: 11 } }, String(draft || '').length + ' 字'),
          h('button', {
            key: 'b',
            type: 'button',
            className: 'wt-btn primary',
            disabled: !canPost,
            onClick: onPost,
          }, busy ? '发布中…' : '发布'),
        ]),
        !login
          ? h('div', { key: 'hint', style: { marginTop: 8, color: 'var(--wt-sub)', fontSize: 12 } },
              '发博需要登录态，去「设置」页看登录状态。')
          : null,
      ])
    }

    // ── 设置页 ─────────────────────────────────────────────
    function SettingsView({ d, busy, patrolBusy, account, accountError, onSave, onPatrol, onGuardScan, notify, onRefresh }) {
      const [scanMsg, setScanMsg] = React.useState(null)
      const [modelTest, setModelTest] = React.useState(null)
      const [testBusy, setTestBusy] = React.useState(false)
      // v0.4.0：扫码登录
      const [loginQr, setLoginQr] = React.useState(null)
      const [loginMsg, setLoginMsg] = React.useState(null)
      const [loginBusy, setLoginBusy] = React.useState(false)
      const loginTimerRef = React.useRef(null)
      const loginPollCountRef = React.useRef(0)
      const loginPollingRef = React.useRef(false)
      const loginFailRef = React.useRef(0)
      // v0.4.0：模型密钥（只写不回显）
      const [keyInput, setKeyInput] = React.useState('')
      const [keyBusy, setKeyBusy] = React.useState(false)
      const [modelStatus, setModelStatus] = React.useState(d.modelStatus || null)
      // v0.4.0：唤醒通道
      const [wakeInfo, setWakeInfo] = React.useState(null)
      const [wakeErr, setWakeErr] = React.useState('')
      const [wakeMsg, setWakeMsg] = React.useState(null)
      const [wakeBusy, setWakeBusy] = React.useState(false)
      const [wakeLoading, setWakeLoading] = React.useState(false)
      // v0.5.0：宿主线路自动发现 / 运行日志
      const [routesInfo, setRoutesInfo] = React.useState(null)
      const [routesBusy, setRoutesBusy] = React.useState(false)
      const [routesErr, setRoutesErr] = React.useState('')
      const [runlog, setRunlog] = React.useState(null)
      const [runlogErr, setRunlogErr] = React.useState('')
      const [runlogBusy, setRunlogBusy] = React.useState(false)
      const cfg = d.config || {}
      const pt = d.patrol || {}
      const dd = d.daily || {}
      const rk = d.risk || {}
      const dis = Boolean(busy) || !d
      const kwText = Array.isArray(cfg.keywords) ? cfg.keywords.join('\n') : String(cfg.keywords ?? '')
      const wlText = Array.isArray(cfg.guardWhitelist) ? cfg.guardWhitelist.join('\n') : String(cfg.guardWhitelist ?? '')
      const provider = ['auto', 'qwen', 'zhipu', 'custom'].includes(cfg.modelProvider) ? cfg.modelProvider : 'auto'
      const modelPlaceholder = provider === 'zhipu'
        ? 'glm-4-flash'
        : (provider === 'custom' ? '自定义模型名' : (provider === 'auto' ? '留空用线路默认' : 'qwen-plus'))

      const save = (patch, label) => onSave(patch, label)

      const stopLoginTimer = React.useCallback(() => {
        if (loginTimerRef.current) {
          clearInterval(loginTimerRef.current)
          loginTimerRef.current = null
        }
      }, [])
      React.useEffect(() => () => {
        stopLoginTimer()
        loginPollingRef.current = false
      }, [stopLoginTimer])

      React.useEffect(() => {
        if (d.modelStatus) setModelStatus(d.modelStatus)
      }, [d.modelStatus])

      const refreshModelStatus = async () => {
        try {
          const r = await fetch('/__weibo/model/status')
          const j = await r.json().catch(() => null)
          if (r.ok && j && j.ok) setModelStatus(j)
        } catch { /* 状态读不到就沿用旧值 */ }
      }
      React.useEffect(() => {
        let alive = true
        if (!d.modelStatus) {
          fetch('/__weibo/model/status')
            .then((r) => (r.ok ? r.json() : null))
            .then((j) => { if (alive && j && j.ok) setModelStatus(j) })
            .catch(() => {})
        }
        return () => { alive = false }
      }, [d.modelStatus])

      const loadRoutes = React.useCallback(async () => {
        setRoutesBusy(true)
        setRoutesErr('')
        try {
          const r = await fetch('/__weibo/model/routes')
          const j = await r.json().catch(() => null)
          if (!r.ok) throw new Error((j && j.error) || ('HTTP ' + r.status))
          if (!j || typeof j !== 'object') throw new Error('返回不是合法 JSON')
          if (!j.ok) throw new Error((j && j.error) || '返回结构不对')
          // 注意：routeStatus 在没有可用线路时是正常 200 {ok:true,error}，error 只是给用户看的提示，
          // 不能把它当成请求失败，否则宿主默认/发现线路列表整块不显示。
          setRoutesInfo(j)
        } catch (e) {
          setRoutesErr('线路读取失败：' + errText(e))
        } finally {
          setRoutesBusy(false)
        }
      }, [])
      React.useEffect(() => {
        if (provider === 'auto' && !routesInfo && !routesBusy && !routesErr) loadRoutes()
      }, [provider, routesInfo, routesBusy, routesErr, loadRoutes])

      const loadRunlog = React.useCallback(async () => {
        setRunlogBusy(true)
        setRunlogErr('')
        try {
          const r = await fetch('/__weibo/runlog?n=20')
          const j = await r.json().catch(() => null)
          if (!r.ok) throw new Error((j && j.error) || ('HTTP ' + r.status))
          if (!j || typeof j !== 'object' || j.error) throw new Error((j && j.error) || '返回不是合法 JSON')
          if (!j.ok) throw new Error('返回结构不对')
          setRunlog(Array.isArray(j.entries) ? j.entries : [])
        } catch (e) {
          setRunlogErr('运行日志读取失败：' + errText(e))
        } finally {
          setRunlogBusy(false)
        }
      }, [])
      React.useEffect(() => { if (runlog === null && !runlogBusy && !runlogErr) loadRunlog() }, [runlog, runlogBusy, runlogErr, loadRunlog])

      const loadWake = React.useCallback(async () => {
        setWakeLoading(true)
        try {
          const r = await fetch('/__weibo/wake')
          const j = await r.json().catch(() => null)
          if (!r.ok) throw new Error((j && j.error) || ('HTTP ' + r.status))
          if (!j || typeof j !== 'object' || j.error) throw new Error((j && j.error) || '返回不是合法 JSON')
          if (!j.ok) throw new Error('返回结构不对')
          setWakeInfo(j)
          setWakeErr(j.sessionsError || (j.sessions === null ? '读不到会话列表' : ''))
        } catch (e) {
          setWakeErr('读不到会话列表：' + errText(e))
          setWakeInfo(null)
        } finally {
          setWakeLoading(false)
        }
      }, [])
      React.useEffect(() => { loadWake() }, [loadWake])

      const wakeSave = async (patch, label) => {
        if (dis || wakeBusy) return false
        setWakeBusy(true)
        setWakeMsg(null)
        try {
          await postJson('/__weibo/wake', patch)
          if (notify) notify('ok', '✅ 已保存' + (label ? '：' + label : ''))
          if (onRefresh) await onRefresh()
          await loadWake()
          setWakeMsg({ ok: true, text: '已保存' + (label ? '：' + label : '') })
          return true
        } catch (e) {
          const t = errText(e)
          if (notify) notify('err', '❌ 保存失败：' + t)
          setWakeMsg({ ok: false, text: '保存失败：' + t })
          return false
        } finally {
          setWakeBusy(false)
        }
      }

      const startQr = async () => {
        if (dis || loginBusy) return
        stopLoginTimer()
        loginPollingRef.current = false
        loginFailRef.current = 0
        setLoginBusy(true)
        setLoginMsg(null)
        setLoginQr(null)
        try {
          const j = await postJson('/__weibo/login/start', {})
          if (!j || !j.qrid || !j.qr) throw new Error('返回缺少二维码')
          setLoginQr({ qrid: j.qrid, qr: j.qr, scanUrl: j.scanUrl || '' })
          setLoginMsg({ ok: true, text: '手机微博 → 我的 → 扫一扫（请直接扫面板里的码）' })
          loginPollCountRef.current = 0
          const qrid = j.qrid
          loginTimerRef.current = setInterval(async () => {
            if (loginPollingRef.current) return
            loginPollCountRef.current += 1
            if (loginPollCountRef.current > 90) {
              stopLoginTimer()
              setLoginQr(null)
              setLoginMsg({ ok: false, text: '二维码等待超时，请重新点击扫码登录' })
              return
            }
            loginPollingRef.current = true
            try {
              const p = await postJson('/__weibo/login/poll', { qrid }, 12000)
              loginFailRef.current = 0
              const st = String((p && p.state) || '')
              if (st === 'scanned') {
                setLoginMsg({ ok: true, text: '已扫描，请在手机上确认' })
              } else if (st === 'expired') {
                stopLoginTimer()
                setLoginQr(null)
                setLoginMsg({ ok: false, text: '二维码已过期，请重新点击扫码登录' })
              } else if (st === 'ok') {
                stopLoginTimer()
                setLoginQr(null)
                if (p.login === false) {
                  setLoginMsg({ ok: false, text: p.message || '扫码完成但登录校验未通过' })
                } else {
                  setLoginMsg({ ok: true, text: '扫码登录成功' })
                  if (notify) notify('ok', '✅ 扫码登录成功')
                  try { if (onRefresh) await onRefresh() } catch { /* 刷新失败不影响成功提示 */ }
                }
              } else if (st === 'waiting') {
                setLoginMsg({ ok: true, text: '等待扫码…（手机微博 → 我的 → 扫一扫）' })
              } else {
                setLoginMsg({ ok: true, text: '等待扫码…' })
              }
            } catch (e) {
              loginFailRef.current += 1
              if (loginFailRef.current >= 3) {
                stopLoginTimer()
                setLoginQr(null)
                setLoginMsg({ ok: false, text: '轮询连续失败，已停止：' + errText(e) + '（可重新点「扫码登录」）' })
              } else {
                setLoginMsg({ ok: true, text: '网络抖动，继续等待…（' + loginFailRef.current + '/3）' })
              }
            } finally {
              loginPollingRef.current = false
            }
          }, 2000)
        } catch (e) {
          setLoginMsg({ ok: false, text: errText(e) })
          if (notify) notify('err', '❌ 扫码登录失败：' + errText(e))
        } finally {
          setLoginBusy(false)
        }
      }

      const saveModelKey = async () => {
        const v = keyInput.trim()
        if (!v) {
          if (notify) notify('warn', '请先粘贴 API Key')
          return
        }
        if (dis || keyBusy) return
        setKeyBusy(true)
        try {
          const ok = await onSave({ modelApiKey: v }, '模型密钥')
          if (ok === false) return
          setKeyInput('')
          await refreshModelStatus()
        } finally {
          setKeyBusy(false)
        }
      }

      const clearStoredKey = async () => {
        if (dis || keyBusy) return
        setKeyBusy(true)
        try {
          const ok = await onSave({ clearModelKey: true }, '清除模型密钥')
          if (ok === false) return
          await refreshModelStatus()
        } finally {
          setKeyBusy(false)
        }
      }

      const doScan = () => {
        if (dis) return
        Promise.resolve(onGuardScan()).then((r) => { if (r) setScanMsg(r) })
      }

      const doTestModel = () => {
        if (dis || testBusy) return
        setTestBusy(true)
        setModelTest(null)
        Promise.resolve().then(async () => {
          try {
            const j = await postJson('/__weibo/model/test', {})
            const reply = String((j && j.reply) || '')
            const model = String((j && j.model) || '')
            const rp = String((j && j.provider) || '')
            const src = String((j && j.routeSource) || '')
            const srcLabel = src === 'host-default'
              ? '宿主默认'
              : (src === 'discovered' ? '自动发现' : (src === 'preset' ? '预设' : (src === 'custom' ? '自定义' : '')))
            const ms = numOf(j && j.ms)
            setModelTest({
              ok: true,
              text: '模型回复：' + reply + ' · ' + (rp ? rp + '/' : '') + model
                + (srcLabel ? ' · 来源：' + srcLabel : '') + ' · ' + ms + 'ms',
            })
          } catch (e) {
            setModelTest({ ok: false, text: '测试失败：' + errText(e) })
          } finally {
            setTestBusy(false)
          }
        })
      }

      // ── v0.4.0 通道与闸门 ──
      const wSt = (wakeInfo && wakeInfo.state) || d.wake || {}
      const wakeOn = !!cfg.wakeOn
      const wakeSid = String(cfg.wakeSessionId || '')
      const sessions = wakeInfo && Array.isArray(wakeInfo.sessions) ? wakeInfo.sessions : null
      const curWakeTypes = Array.isArray(cfg.wakeTypes) ? cfg.wakeTypes : ['dm', 'comment']
      const toggleWakeType = (t, on) => {
        const set = new Set(curWakeTypes)
        if (on) set.add(t)
        else set.delete(t)
        const next = ['dm', 'comment'].filter((x) => set.has(x))
        wakeSave({ wakeTypes: next }, '唤醒类型')
      }
      const onWakeOnChange = (v) => {
        if (v && !wakeSid) {
          setWakeMsg({ ok: false, text: '开启唤醒前请先选择负责会话' })
          if (notify) notify('warn', '开启唤醒前请先选择负责会话')
          return
        }
        wakeSave({ wakeOn: v }, '唤醒通道')
      }
      const saveQuietHours = (s) => {
        const v = String(s || '').trim()
        if (v && !/^([01]\d|2[0-3]):[0-5]\d-([01]\d|2[0-3]):[0-5]\d$/.test(v)) {
          if (notify) notify('err', '❌ 静默时段格式应为 HH:MM-HH:MM，例如 23:00-07:00')
          return false
        }
        return save({ quietHours: v }, '静默时段')
      }
      const doWakeTest = async () => {
        if (dis || wakeBusy) return
        setWakeBusy(true)
        setWakeMsg(null)
        try {
          const j = await postJson('/__weibo/wake/test', {})
          const text = '已发送测试唤醒' + (j && j.sessionId ? ' → ' + j.sessionId : '')
          setWakeMsg({ ok: true, text })
          if (notify) notify('ok', '✅ ' + text)
          await loadWake()
        } catch (e) {
          const t = errText(e)
          setWakeMsg({ ok: false, text: '测试唤醒失败：' + t })
          if (notify) notify('err', '❌ 测试唤醒失败：' + t)
        } finally {
          setWakeBusy(false)
        }
      }

      const srcLabelOf = (s) => {
        if (s === 'host-default') return '宿主默认'
        if (s === 'discovered') return '自动发现'
        if (s === 'preset') return '预设'
        if (s === 'custom') return '自定义'
        return String(s || '')
      }

      // 自动线路区块（provider === 'auto' 时显示）
      const autoRoutesBody = (() => {
        if (routesErr) {
          return h('div', { key: 'rerr', className: 'wt-bad', style: { fontSize: 11.5, wordBreak: 'break-word' } }, routesErr)
        }
        if (!routesInfo) {
          return h('div', { key: 'rload', className: 'wt-empty' }, routesBusy ? '线路读取中…' : '线路读取中…')
        }
        const hd = routesInfo.hostDefault
        const rts = Array.isArray(routesInfo.routes) ? routesInfo.routes : []
        const rs = routesInfo.resolved
        const rows = [
          h('div', { key: 'hd', className: 'wt-route-row' }, [
            h('span', { key: 'n', className: 'wt-route-name' }, '宿主默认'),
            h('span', {
              key: 'v',
              className: hd && hd.provider ? 'wt-ok' : 'wt-faint',
            }, hd && hd.provider ? (String(hd.provider) + (hd.model ? ' / ' + String(hd.model) : '')) : '未发现'),
          ]),
        ]
        if (rts.length === 0) {
          rows.push(h('div', { key: 'none', className: 'wt-empty' }, '未发现 DSH 线路定义（会回退到 Qwen / 智谱预设）'))
        } else {
          rows.push(h('div', { key: 'rts', className: 'wt-slist' }, rts.map((r, i) => h('div', {
            key: 'r' + i,
            className: 'wt-route-row',
          }, [
            h('span', { key: 'n', className: 'wt-route-name' }, String(r.displayName || r.provider) + '（' + String(r.provider) + '）'),
            r.isHostDefault ? h('span', { key: 'hd', className: 'wt-badge ok' }, '宿主默认') : null,
            !r.direct ? h('span', { key: 'nd', className: 'wt-badge skip', title: String(r.reason || '') }, '不支持直连') : null,
            r.direct
              ? h('span', { key: 'k', className: r.keyFound ? 'wt-ok' : 'wt-bad' }, r.keyFound ? '密钥 ✓' : '缺密钥')
              : null,
            h('span', { key: 'm', className: 'wt-route-meta' },
              (Array.isArray(r.models) && r.models.length ? '模型 ' + r.models.map((m) => String(m && m.id ? m.id : '')).filter(Boolean).join(' / ') + ' · ' : '')
              + (r.reason ? String(r.reason) : (r.apiKeyEnv ? '变量 ' + String(r.apiKeyEnv) : ''))),
          ]))))
        }
        rows.push(h('div', { key: 'res', className: 'wt-route-row' }, [
          h('span', { key: 'n', className: 'wt-route-name' }, '当前线路'),
          rs
            ? h('span', { key: 'v', className: 'wt-ok' },
                String(rs.displayName || rs.provider) + '（' + String(rs.provider) + '） · ' + String(rs.model || '')
                + ' · 来源 ' + srcLabelOf(rs.routeSource)
                + (rs.keySource ? ' · 密钥 ' + (rs.keySource === 'data' ? '本地' : (rs.keySource === 'env' ? '环境变量' : (rs.keySource === 'dotenv' ? '~/.dsh/.env' : String(rs.keySource)))) : ''))
            : h('span', { key: 'v', className: 'wt-bad' },
                '未解析成功' + (routesInfo.error ? ' · ' + String(routesInfo.error) : '')),
        ]))
        const errs = Array.isArray(routesInfo.errors) ? routesInfo.errors.filter(Boolean) : []
        if (errs.length) {
          rows.push(h('div', { key: 'errs', className: 'wt-route-meta', style: { wordBreak: 'break-word' } },
            '探测提示：' + errs.join('；')))
        }
        return h('div', { key: 'body' }, rows)
      })()

      return h('div', null, [
        cfg._error
          ? h('div', { key: 'cfgErr', className: 'wt-card wt-setcard wt-bad', style: { wordBreak: 'break-word' } }, String(cfg._error))
          : null,
        // 登录状态（v0.4.0：面板扫码登录）
        h('div', { key: 'login', className: 'wt-card wt-setcard' }, [
          h('h2', { key: 'h' }, '登录状态'),
          h('div', { key: 'row', className: 'wt-setrow' }, [
            h('span', { key: 'l', className: 'wt-setlab' }, [
              h('span', { key: 's', className: account.login ? 'wt-ok' : 'wt-sub' },
                account.login
                  ? ('已登录 · ' + (account.name || account.uid || '(未知)'))
                  : '未登录（只能读公开内容；写操作需要先扫码）'),
              account.login && account.name && account.uid
                ? h('span', { key: 'u', className: 'wt-sethint' }, 'UID ' + account.uid)
                : null,
            ]),
            h('button', {
              key: 'qrbtn',
              type: 'button',
              className: 'wt-btn',
              disabled: dis || loginBusy,
              onClick: startQr,
            }, loginBusy ? '出码中…' : (account.login ? '重新扫码' : '扫码登录')),
          ]),
          accountError
            ? h('div', { key: 'e', className: 'wt-bad', style: { marginTop: 4, wordBreak: 'break-word' } }, '账号接口出错：' + accountError)
            : null,
          loginMsg
            ? h('div', {
                key: 'qmsg',
                className: loginMsg.ok ? 'wt-ok' : 'wt-bad',
                style: { marginTop: 6, fontSize: 12, wordBreak: 'break-word' },
              }, loginMsg.text)
            : null,
          loginQr
            ? h('div', { key: 'qwrap', style: { marginTop: 8 } }, [
                h('img', {
                  key: 'qimg',
                  src: loginQr.qr,
                  alt: '微博扫码登录二维码',
                  width: 220,
                  height: 220,
                  style: { display: 'block', width: 220, height: 220, imageRendering: 'pixelated', borderRadius: 8, border: '1px solid var(--wt-border)' },
                }),
                h('div', { key: 'qhint', className: 'wt-sethint', style: { marginTop: 6 } },
                  '手机微博 → 我的 → 扫一扫（请直接扫面板里的码；二维码过期请重新点「扫码登录」）'),
              ])
            : null,
        ]),

        // 巡检状态
        h('div', { key: 'patrol', className: 'wt-card wt-setcard' }, [
          h('h2', { key: 'h' }, '巡检状态'),
          h('div', { key: 'row', className: 'wt-setrow' }, [
            h('span', { key: 'l', className: 'wt-setlab' }, [
              '今日自动 ' + numOf(pt.runsToday) + ' 轮 · 挑中 ' + numOf(pt.pickedToday) + ' 条',
              pt.lastRun ? h('span', { key: 't', className: 'wt-sethint' }, '上次运行：' + fmtWhen(pt.lastRun)) : null,
            ]),
            h('button', {
              key: 'b',
              type: 'button',
              className: 'wt-btn primary',
              disabled: dis || patrolBusy,
              onClick: onPatrol,
            }, patrolBusy ? '启动中…' : '手动跑一轮'),
          ]),
          pt.lastResult
            ? h('div', { key: 'r', className: 'wt-sethint' }, '上次结果：' + pt.lastResult)
            : null,
          pt.lastError
            ? h('div', { key: 'e', className: 'wt-bad', style: { marginTop: 4, wordBreak: 'break-word' } }, '上次出错：' + pt.lastError)
            : null,
        ]),

        // 自动巡检
        h('div', { key: 'auto', className: 'wt-card wt-setcard' }, [
          h('h2', { key: 'h' }, '自动巡检'),
          h(SetCheck, {
            key: 'autoRun',
            label: '自动运行',
            hint: '按间隔定时逛一圈；默认关',
            checked: !!cfg.autoRun,
            disabled: dis,
            onChange: (v) => save({ autoRun: v }, '自动运行'),
          }),
          h(SetNum, {
            key: 'autoEveryMinutes',
            label: '每隔几分钟',
            value: cfg.autoEveryMinutes,
            min: 5,
            max: 1440,
            hint: '自动巡检间隔（5 ~ 1440 分钟）',
            disabled: dis,
            onSave: (v) => save({ autoEveryMinutes: v }, '自动巡检间隔'),
          }),
          h(SetNum, {
            key: 'runsPerDay',
            label: '每天最多几轮',
            value: cfg.runsPerDay,
            min: 0,
            max: 48,
            hint: '0 = 不限轮数',
            disabled: dis,
            onSave: (v) => save({ runsPerDay: v }, '每天最多几轮'),
          }),
          h(SetNum, {
            key: 'pickPerRound',
            label: '每轮最多挑几条',
            value: cfg.pickPerRound,
            min: 0,
            max: 20,
            hint: '0 = 本轮不挑',
            disabled: dis,
            onSave: (v) => save({ pickPerRound: v }, '每轮最多挑几条'),
          }),
          h(SetNum, {
            key: 'pickPerDay',
            label: '每天最多挑几条',
            value: cfg.pickPerDay,
            min: 0,
            max: 200,
            hint: '0 = 不限',
            disabled: dis,
            onSave: (v) => save({ pickPerDay: v }, '每天最多挑几条'),
          }),
          h(SetArea, {
            key: 'keywords',
            block: true,
            rows: 3,
            label: '关注的关键词',
            hint: '逗号或换行分隔；留空就看热门流',
            placeholder: '例如：DeepSeek，人工智能，#话题#',
            value: kwText,
            disabled: dis,
            onSave: (s) => save({ keywords: s }, '关注的关键词'),
          }),
          h(SetCheck, {
            key: 'longText',
            label: '自动长文',
            hint: '挑中的微博补全全文再收录',
            checked: !!cfg.longText,
            disabled: dis,
            onChange: (v) => save({ longText: v }, '自动长文'),
          }),
          h(SetCheck, {
            key: 'replyMode',
            label: '自动评论交给模型判断（旧开关）',
            hint: '关 = 不自动判断',
            checked: cfg.replyMode === 'judge',
            disabled: dis,
            onChange: (v) => save({ replyMode: v ? 'judge' : 'off' }, '自动评论判断'),
          }),
          h(SetCheck, {
            key: 'rememberTo',
            label: '记忆落盘 · 写 memory.jsonl',
            hint: '关掉后挑中的只进历史墙，不进记忆',
            checked: cfg.rememberTo !== 'none',
            disabled: dis,
            onChange: (v) => save({ rememberTo: v ? 'file' : 'none' }, '记忆落盘'),
          }),
        ]),

        // 模型智能
        h('div', { key: 'model', className: 'wt-card wt-setcard' }, [
          h('h2', { key: 'h' }, '模型智能'),
          ...(provider === 'auto'
            ? [
                h('div', { key: 'autoroutes', className: 'wt-setblock' }, [
                  h('div', { key: 'hd', className: 'wt-setlab' }, [
                    '自动线路（跟随宿主默认）',
                    h('span', { key: 'h', className: 'wt-sethint' },
                      '自动线路使用 DSH profile 里的线路与 ~/.dsh/.env 密钥；要手填密钥请选 Qwen/智谱/自定义'),
                  ]),
                  autoRoutesBody,
                  h('div', { key: 'row', className: 'wt-setrow' }, [
                    h('button', {
                      key: 'rf',
                      type: 'button',
                      className: 'wt-btn',
                      disabled: dis || routesBusy,
                      onClick: loadRoutes,
                    }, routesBusy ? '刷新中…' : '刷新宿主线路'),
                  ]),
                ]),
              ]
            : [
                h('div', { key: 'keystatus', className: 'wt-setblock' }, [
                  h('div', { key: 'ks', className: 'wt-setlab' }, [
                    '模型密钥',
                    h('span', { key: 'h', className: 'wt-sethint' },
                      modelStatus && modelStatus.found
                        ? ('密钥：已检测到（来源 ' + (modelStatus.source === 'data' ? '本地' : (modelStatus.source === 'env' ? '环境变量' : (modelStatus.source === 'dotenv' ? '~/.dsh/.env' : '未知'))) + '）' + (modelStatus.keyEnv ? ' · 变量 ' + modelStatus.keyEnv : ''))
                        : (modelStatus ? '密钥：未检测到' : '密钥状态读取中…')),
                  ]),
                  modelStatus && !modelStatus.found
                    ? h('div', { key: 'nokey', className: 'wt-bad', style: { fontSize: 12, marginTop: 2 } },
                        '未检测到密钥：可在下面粘贴')
                    : null,
                  h('div', { key: 'row', className: 'wt-setrow' }, [
                    h('input', {
                      key: 'pw',
                      type: 'password',
                      className: 'wt-input wide',
                      placeholder: '粘贴 API Key（只存本机 data/model-secret.json）',
                      value: keyInput,
                      disabled: dis || keyBusy,
                      autoComplete: 'new-password',
                      onChange: (e) => setKeyInput(e.target.value),
                    }),
                    h('button', {
                      key: 'bsave',
                      type: 'button',
                      className: 'wt-btn',
                      disabled: dis || keyBusy,
                      onClick: saveModelKey,
                    }, keyBusy ? '处理中…' : '保存密钥'),
                    h('button', {
                      key: 'bclear',
                      type: 'button',
                      className: 'wt-btn',
                      disabled: dis || keyBusy,
                      onClick: clearStoredKey,
                    }, '清除已存密钥'),
                  ]),
                ]),
              ]),
          h(SetCheck, {
            key: 'modelOn',
            label: '模型智能',
            hint: '总开关；关掉后下面智能开关全部不生效，行为与旧版一致',
            checked: !!cfg.modelOn,
            disabled: dis,
            onChange: (v) => save({ modelOn: v }, '模型智能'),
          }),
          h(SetSelect, {
            key: 'modelProvider',
            label: '模型线路',
            hint: provider === 'auto'
              ? '跟随 DSH 宿主默认线路；没有可直连线路时回退 Qwen / 智谱预设；不落盘、不打印 key'
              : '用本机 ~/.dsh/.env 里的密钥；不落盘、不打印 key',
            value: provider,
            options: [
              ['auto', '跟随宿主默认（自动发现）'],
              ['qwen', 'Qwen（qwen）'],
              ['zhipu', '智谱（zhipu）'],
              ['custom', '自定义（custom）'],
            ],
            disabled: dis,
            onSave: (v) => save({ modelProvider: v }, '模型线路'),
          }),
          h(SetText, {
            key: 'modelProfile',
            label: 'DSH profile（留空自动探测）',
            hint: '可选：指定要读取的 DSH profile 名，空 = 自动探测',
            placeholder: '例如：desktop',
            value: cfg.modelProfile ?? '',
            disabled: dis,
            onSave: (v) => save({ modelProfile: v }, 'DSH profile'),
          }),
          h(SetText, {
            key: 'modelName',
            label: '模型名（留空用默认）',
            hint: '留空用线路默认模型',
            placeholder: modelPlaceholder,
            value: cfg.modelName ?? '',
            disabled: dis,
            onSave: (v) => save({ modelName: v }, '模型名'),
          }),
          ...(provider === 'custom' ? [
            h(SetText, {
              key: 'modelBaseUrl',
              label: '接口地址',
              hint: '兼容 OpenAI 的 base URL（custom 用）',
              placeholder: 'https://example.com/v1',
              value: cfg.modelBaseUrl ?? '',
              disabled: dis,
              onSave: (v) => save({ modelBaseUrl: v }, '模型接口地址'),
            }),
            h(SetText, {
              key: 'modelKeyEnv',
              label: '密钥环境变量名',
              hint: '密钥从这个环境变量 / ~/.dsh/.env 里读（custom 用）',
              placeholder: 'QWEN_DASHSCOPE_API_KEY',
              value: cfg.modelKeyEnv ?? '',
              disabled: dis,
              onSave: (v) => save({ modelKeyEnv: v }, '密钥环境变量名'),
            }),
          ] : []),
          h(SetArea, {
            key: 'modelTaste',
            block: true,
            rows: 3,
            label: '口味 / 关注方向',
            hint: '告诉模型你的口味、关注什么；留空用默认',
            placeholder: '例如：信息价值、技术直觉、可验证细节；关注 AI/DeepSeek/开源/芯片等技术动向',
            value: cfg.modelTaste ?? '',
            disabled: dis,
            onSave: (s) => save({ modelTaste: s }, '口味 / 关注方向'),
          }),
          h(SetNum, {
            key: 'modelTimeoutSec',
            label: '超时秒数',
            value: cfg.modelTimeoutSec ?? 30,
            min: 5,
            max: 120,
            hint: '5 ~ 120 秒',
            disabled: dis,
            onSave: (v) => save({ modelTimeoutSec: v }, '模型超时秒数'),
          }),
          h('div', { key: 'modeltest', className: 'wt-setblock' }, [
            h('div', { key: 'r', className: 'wt-setrow' }, [
              h('span', { key: 'l', className: 'wt-setlab' }, [
                '测试模型',
                h('span', { key: 'h', className: 'wt-sethint' }, '发一条超短测试，验证线路与密钥是否可用'),
              ]),
              h('button', {
                key: 'b',
                type: 'button',
                className: 'wt-btn',
                disabled: dis || testBusy,
                onClick: doTestModel,
              }, testBusy ? '测试中…' : '测试模型'),
            ]),
            modelTest
              ? h('div', {
                  key: 'm',
                  className: modelTest.ok ? 'wt-ok' : 'wt-bad',
                  style: { fontSize: 11.5, marginTop: 4, wordBreak: 'break-word' },
                }, modelTest.text)
              : null,
          ]),
          h('div', { key: 'ai-h', className: 'wt-subhead' }, '智能开关'),
          h(SetCheck, {
            key: 'smartPick',
            label: '智能挑选',
            hint: '巡检时让模型按你的口味挑内容；失败回退按赞数',
            checked: !!cfg.smartPick,
            disabled: dis,
            onChange: (v) => save({ smartPick: v }, '智能挑选'),
          }),
          h(SetCheck, {
            key: 'smartDiary',
            label: 'AI 日记',
            hint: '让模型用第一人称写当天日记；失败回退模板',
            checked: !!cfg.smartDiary,
            disabled: dis,
            onChange: (v) => save({ smartDiary: v }, 'AI 日记'),
          }),
          h(SetCheck, {
            key: 'smartReply',
            label: 'AI 回复',
            hint: '评论区守护回复由模型生成，说明是小助手；失败回退模板',
            checked: !!cfg.smartReply,
            disabled: dis,
            onChange: (v) => save({ smartReply: v }, 'AI 回复'),
          }),
          h(SetCheck, {
            key: 'valueNote',
            label: '技术直觉 · 价值判断',
            hint: '给每条挑中的微博加一句价值判断，看重信息价值和技术的人可开',
            checked: !!cfg.valueNote,
            disabled: dis,
            onChange: (v) => save({ valueNote: v }, '技术直觉 · 价值判断'),
          }),
        ]),

        // 通道与闸门（v0.4.0）
        h('div', { key: 'gate', className: 'wt-card wt-setcard' }, [
          h('h2', { key: 'h' }, '通道与闸门'),
          h(SetCheck, {
            key: 'autoPaused',
            label: '暂停所有自动动作（手动仍可用）',
            hint: '总闸：自动巡检 / 自动守护 / 唤醒全部暂停；手动跑一轮和手动扫描不受限',
            checked: !!cfg.autoPaused,
            disabled: dis,
            onChange: (v) => save({ autoPaused: v }, '暂停所有自动动作'),
          }),
          h(SetText, {
            key: 'quietHours',
            label: '静默时段',
            hint: '格式 HH:MM-HH:MM，支持跨午夜（如 23:00-07:00）；留空不限',
            placeholder: '如 23:00-07:00（留空不限）',
            value: cfg.quietHours ?? '',
            disabled: dis,
            onSave: saveQuietHours,
          }),
          h('div', { key: 'chan', className: 'wt-setblock' }, [
            h('div', { key: 'l', className: 'wt-setlab' }, '通道一览'),
            h('div', { key: 'v', className: 'wt-sethint' },
              '自动巡检=' + (cfg.autoRun ? '开' : '关')
              + ' · 评论区守护=' + (cfg.guardOn ? '开' : '关')
              + ' · 模型智能=' + (cfg.modelOn ? '开' : '关')
              + ' · 私信汇总=' + (cfg.dmOn ? '开' : '关')
              + ' · 唤醒通道=' + (wakeOn ? '开' : '关')),
          ]),
          h('div', { key: 'wake-h', className: 'wt-subhead' }, '唤醒通道'),
          h(SetCheck, {
            key: 'wakeOn',
            label: '唤醒通道',
            hint: '有新私信 / 自己微博新评论时叫醒负责会话；默认关',
            checked: wakeOn,
            disabled: dis || wakeBusy,
            onChange: onWakeOnChange,
          }),
          wakeOn && !wakeSid
            ? h('div', { key: 'wakenosid', className: 'wt-bad', style: { fontSize: 12, marginBottom: 4 } },
                '已开启唤醒但没有选择负责会话，请先在下面选择')
            : null,
          h('div', { key: 'wakesess', className: 'wt-setrow' }, [
            h('span', { key: 'l', className: 'wt-setlab' }, [
              '负责会话',
              h('span', { key: 'h', className: 'wt-sethint' }, '有新消息时叫醒这个会话（必须 session-... 格式）'),
            ]),
            sessions
              ? h('select', {
                  key: 's',
                  className: 'wt-select',
                  value: wakeSid,
                  disabled: dis || wakeBusy,
                  onChange: (e) => wakeSave({ wakeSessionId: e.target.value }, '负责会话'),
                }, [
                  h('option', { key: '__none', value: '' }, '未选择…'),
                  ...sessions.map((s) => h('option', { key: s.sessionId, value: s.sessionId },
                    (s.title || s.sessionId)
                    + (s.running ? ' · 进行中' : '')
                    + (s.blank ? ' · 空会话' : ''))),
                ])
              : h('span', { key: 'no', className: 'wt-bad' }, wakeLoading ? '读取会话列表…' : '读不到会话列表'),
          ]),
          wakeErr
            ? h('div', { key: 'wakeerr', className: 'wt-setblock' }, [
                h('div', { key: 'e', className: 'wt-bad', style: { wordBreak: 'break-word' } }, wakeErr),
                h('button', {
                  key: 'b',
                  type: 'button',
                  className: 'wt-btn',
                  disabled: dis || wakeLoading,
                  onClick: loadWake,
                }, wakeLoading ? '读取中…' : '刷新会话列表'),
              ])
            : null,
          h(SetNum, {
            key: 'wakeIntervalSec',
            label: '轮询间隔（秒）',
            value: cfg.wakeIntervalSec ?? 45,
            min: 20,
            max: 300,
            hint: '20 ~ 300 秒',
            disabled: dis || wakeBusy,
            onSave: (v) => wakeSave({ wakeIntervalSec: v }, '轮询间隔'),
          }),
          h(SetNum, {
            key: 'wakeMaxItems',
            label: '每次最多带几条',
            value: cfg.wakeMaxItems ?? 3,
            min: 1,
            max: 10,
            hint: '唤醒消息里最多列几条摘要（1 ~ 10）',
            disabled: dis || wakeBusy,
            onSave: (v) => wakeSave({ wakeMaxItems: v }, '每次最多带几条'),
          }),
          h(SetNum, {
            key: 'wakeMinGapSec',
            label: '两次唤醒最小间隔（秒）',
            value: cfg.wakeMinGapSec ?? 60,
            min: 0,
            max: 3600,
            hint: '0 = 不限',
            disabled: dis || wakeBusy,
            onSave: (v) => wakeSave({ wakeMinGapSec: v }, '两次唤醒最小间隔'),
          }),
          h(SetNum, {
            key: 'wakeMaxPerHour',
            label: '每小时最多唤醒几次',
            value: cfg.wakeMaxPerHour ?? 20,
            min: 0,
            max: 999,
            hint: '0 = 不限',
            disabled: dis || wakeBusy,
            onSave: (v) => wakeSave({ wakeMaxPerHour: v }, '每小时最多唤醒几次'),
          }),
          h(SetCheck, {
            key: 'wakePaused',
            label: '暂停唤醒',
            hint: '只暂停唤醒，不改监听 / 队列',
            checked: !!cfg.wakePaused,
            disabled: dis || wakeBusy,
            onChange: (v) => wakeSave({ wakePaused: v }, '暂停唤醒'),
          }),
          h('div', { key: 'waketypes', className: 'wt-setrow' }, [
            h('span', { key: 'l', className: 'wt-setlab' }, [
              '唤醒类型',
              h('span', { key: 'h', className: 'wt-sethint' }, '哪些新消息触发唤醒；都不勾 = 什么都不唤醒'),
            ]),
            h('label', { key: 'dm', className: 'wt-checkrow', style: { flex: '0 0 auto' } }, [
              h('input', {
                key: 'i',
                type: 'checkbox',
                className: 'wt-check',
                checked: curWakeTypes.includes('dm'),
                disabled: dis || wakeBusy,
                onChange: (e) => toggleWakeType('dm', e.target.checked),
              }),
              h('span', { key: 's' }, '私信'),
            ]),
            h('label', { key: 'cmt', className: 'wt-checkrow', style: { flex: '0 0 auto' } }, [
              h('input', {
                key: 'i',
                type: 'checkbox',
                className: 'wt-check',
                checked: curWakeTypes.includes('comment'),
                disabled: dis || wakeBusy,
                onChange: (e) => toggleWakeType('comment', e.target.checked),
              }),
              h('span', { key: 's' }, '评论'),
            ]),
          ]),
          h('div', { key: 'wakestate', className: 'wt-setblock' }, [
            h('div', { key: 's', className: 'wt-sethint' },
              '待处理 ' + numOf(wSt.pending) + ' 条 · 上次唤醒 ' + (wSt.lastWakeAt ? fmtWhen(wSt.lastWakeAt) : '暂无')),
            wSt.lastResult
              ? h('div', { key: 'r', className: 'wt-sethint' }, '上次结果：' + wSt.lastResult)
              : null,
            wSt.lastError
              ? h('div', { key: 'e', className: 'wt-bad', style: { wordBreak: 'break-word' } }, '上次出错：' + wSt.lastError)
              : null,
            wakeMsg
              ? h('div', { key: 'm', className: wakeMsg.ok ? 'wt-ok' : 'wt-bad', style: { fontSize: 12, marginTop: 4 } }, wakeMsg.text)
              : null,
            h('div', { key: 'row', className: 'wt-setrow' }, [
              h('span', { key: 'l', className: 'wt-setlab' }, [
                '测试唤醒',
                h('span', { key: 'h', className: 'wt-sethint' }, '向当前绑定的负责会话投一条测试消息'),
              ]),
              h('button', {
                key: 'b',
                type: 'button',
                className: 'wt-btn',
                disabled: dis || wakeBusy,
                onClick: doWakeTest,
              }, wakeBusy ? '处理中…' : '发测试唤醒'),
            ]),
          ]),
        ]),

        // 评论与互动
        h('div', { key: 'interact', className: 'wt-card wt-setcard' }, [
          h('h2', { key: 'h' }, '评论与互动'),
          h(SetSelect, {
            key: 'commentMode',
            label: '评论模式',
            hint: '只回楼中楼；关闭 = 只扫不回；圈地自萌 = 只回明确邀请账号的评论；普通评论 = 自己微博下正常评论也回',
            value: cfg.commentMode || 'off',
            options: [['off', '关闭（只扫不回）'], ['circle', '圈地自萌'], ['comment', '普通评论']],
            disabled: dis,
            onSave: (v) => save({ commentMode: v }, '评论模式'),
          }),
          h(SetText, {
            key: 'mentionName',
            label: '@ 识别名',
            hint: '评论里 @ 这个名字就算邀请',
            placeholder: '例如：你的账号名',
            value: cfg.mentionName,
            disabled: dis,
            onSave: (v) => save({ mentionName: v }, '@ 识别名'),
          }),
          h(SetText, {
            key: 'mentionUid',
            label: '@ UID',
            hint: '识别名对应的 uid，精确匹配用',
            placeholder: '评论者 uid',
            value: cfg.mentionUid,
            disabled: dis,
            onSave: (v) => save({ mentionUid: v }, '@ UID'),
          }),
          h(SetCheck, {
            key: 'dmOn',
            label: '私信',
            hint: '需要先绑定收件人 UID',
            checked: !!cfg.dmOn,
            disabled: dis,
            onChange: (v) => {
              if (v && !String(cfg.dmUid || '').trim()) {
                if (notify) notify('warn', '私信还没绑定 UID，先去设置里绑定收件人')
                return
              }
              save({ dmOn: v }, '私信')
            },
          }),
          h(SetText, {
            key: 'dmUid',
            label: '私信收件人 UID',
            hint: '只发这个 UID',
            placeholder: '收件人 uid',
            value: cfg.dmUid,
            disabled: dis,
            onSave: (v) => save({ dmUid: v }, '私信收件人 UID'),
          }),
          h(SetCheck, {
            key: 'guardOn',
            label: '评论区守护',
            hint: '定时扫自己微博评论区并回复',
            checked: !!cfg.guardOn,
            disabled: dis,
            onChange: (v) => save({ guardOn: v }, '评论区守护'),
          }),
          h(SetCheck, {
            key: 'verifyReplies',
            label: '自动复核回复',
            hint: '回复成功后立即复查子评论列表里有没有这条回复；复核失败不影响已成功的回复',
            checked: cfg.verifyReplies !== false,
            disabled: dis,
            onChange: (v) => save({ verifyReplies: v }, '自动复核回复'),
          }),
          h(SetCheck, {
            key: 'guardOwnAll',
            label: '自己微博下不用 @ 也回',
            checked: !!cfg.guardOwnAll,
            disabled: dis,
            onChange: (v) => save({ guardOwnAll: v }, '自己微博下不用 @ 也回'),
          }),
          h(SetArea, {
            key: 'guardWhitelist',
            block: true,
            rows: 2,
            label: '白名单 UID',
            hint: '逗号 / 空格 / 换行分隔；这些 UID 的评论/@ 也算邀请',
            placeholder: 'uid1 uid2 uid3',
            value: wlText,
            disabled: dis,
            onSave: (s) => save({ guardWhitelist: s }, '白名单 UID'),
          }),
          h(SetNum, {
            key: 'guardPerRound',
            label: '每轮最多回几条',
            value: cfg.guardPerRound,
            min: 0,
            hint: '0 = 不限',
            disabled: dis,
            onSave: (v) => save({ guardPerRound: v }, '每轮最多回几条'),
          }),
          h(SetNum, {
            key: 'guardDailyCap',
            label: '每天最多回几条',
            value: cfg.guardDailyCap,
            min: 0,
            hint: '0 = 不限',
            disabled: dis,
            onSave: (v) => save({ guardDailyCap: v }, '每天最多回几条'),
          }),
          h(SetNum, {
            key: 'guardPollMinutes',
            label: '多久扫一次（分钟）',
            value: cfg.guardPollMinutes,
            min: 1,
            max: 1440,
            hint: '1 ~ 1440',
            disabled: dis,
            onSave: (v) => save({ guardPollMinutes: v }, '守护扫描间隔'),
          }),
          h(SetNum, {
            key: 'guardScope',
            label: '守最近几条微博',
            value: cfg.guardScope,
            min: 1,
            max: 10,
            hint: '1 ~ 10 条',
            disabled: dis,
            onSave: (v) => save({ guardScope: v }, '守最近几条微博'),
          }),
          h('div', { key: 'scan', className: 'wt-setblock' }, [
            h('div', { key: 'r', className: 'wt-setrow' }, [
              h('span', { key: 'l', className: 'wt-setlab' }, [
                '立刻扫一次',
                h('span', { key: 'h', className: 'wt-sethint' }, '手动触发一轮评论区守护扫描'),
              ]),
              h('button', {
                key: 'b',
                type: 'button',
                className: 'wt-btn',
                disabled: dis,
                onClick: doScan,
              }, '立刻扫一次'),
            ]),
            scanMsg
              ? h('div', {
                  key: 'm',
                  className: scanMsg.ok ? 'wt-ok' : 'wt-bad',
                  style: { fontSize: 11.5, marginTop: 4, wordBreak: 'break-word' },
                }, (scanMsg.ok ? '上次扫描：' : '扫描失败：') + scanMsg.text)
              : null,
          ]),
          h('div', { key: 'like-h', className: 'wt-subhead' }, '点赞'),
          h(SetCheck, {
            key: 'likeOn',
            label: '点赞',
            hint: '巡检时按判据自动赞',
            checked: !!cfg.likeOn,
            disabled: dis,
            onChange: (v) => save({ likeOn: v }, '点赞'),
          }),
          h(SetSelect, {
            key: 'likeRule',
            label: '点赞档位',
            value: cfg.likeRule || 'standard',
            options: [['strict', '严格'], ['standard', '标准'], ['loose', '宽松']],
            disabled: dis,
            onSave: (v) => save({ likeRule: v }, '点赞档位'),
          }),
          h(SetText, {
            key: 'likeRuleExtra',
            label: '补充判据',
            hint: '只写补充文字，不改默认判据',
            placeholder: '可选',
            value: cfg.likeRuleExtra,
            disabled: dis,
            onSave: (v) => save({ likeRuleExtra: v }, '补充判据'),
          }),
          h(SetNum, {
            key: 'likePerRound',
            label: '每轮最多赞几条',
            value: cfg.likePerRound,
            min: 0,
            hint: '0 = 不限',
            disabled: dis,
            onSave: (v) => save({ likePerRound: v }, '每轮最多赞几条'),
          }),
          h(SetNum, {
            key: 'likePerDay',
            label: '每天最多赞几条',
            value: cfg.likePerDay,
            min: 0,
            hint: '0 = 不限',
            disabled: dis,
            onSave: (v) => save({ likePerDay: v }, '每天最多赞几条'),
          }),
          h('div', { key: 'fav-h', className: 'wt-subhead' }, '收藏'),
          h(SetCheck, {
            key: 'favOn',
            label: '收藏',
            hint: '巡检时把判定值得赞的内容顺手收藏（独立于点赞开关）',
            checked: !!cfg.favOn,
            disabled: dis,
            onChange: (v) => save({ favOn: v }, '收藏'),
          }),
          h(SetNum, {
            key: 'favPerRound',
            label: '每轮最多收藏几条',
            value: cfg.favPerRound,
            min: 0,
            max: 999,
            hint: '0 = 不限',
            disabled: dis,
            onSave: (v) => save({ favPerRound: v }, '每轮最多收藏几条'),
          }),
          h(SetNum, {
            key: 'favPerDay',
            label: '每天最多收藏几条',
            value: cfg.favPerDay,
            min: 0,
            max: 9999,
            hint: '0 = 不限',
            disabled: dis,
            onSave: (v) => save({ favPerDay: v }, '每天最多收藏几条'),
          }),
          h('div', { key: 'favtoday', className: 'wt-today-like' }, [
            '今天已收藏 ',
            h('b', { key: 'b' }, String(numOf(dd.favs)) + '/' + (numOf(dd.favCap) === 0 ? '不限' : String(numOf(dd.favCap)))),
          ]),
        ]),

        // 风控（v0.5.0）
        h('div', { key: 'risk', className: 'wt-card wt-setcard' }, [
          h('h2', { key: 'h' }, '风控'),
          h('div', { key: 'rk', className: 'wt-setblock' }, [
            h('div', { key: 'lab', className: 'wt-setlab' }, [
              '当前状态',
              h('span', { key: 'h', className: 'wt-sethint' },
                rk.cooling
                  ? ('冷却中：' + String(rk.reason || '触发风控') + ' · 至 ' + hhmm(rk.until) + '（期间所有写操作暂停，读不受影响）')
                  : '正常（未冷却）；触发风控后会自动暂停写操作，读操作不受影响'),
            ]),
          ]),
          h(SetNum, {
            key: 'riskCooldownMinutes',
            label: '风控冷却分钟数',
            value: cfg.riskCooldownMinutes ?? 30,
            min: 1,
            max: 1440,
            hint: '1 ~ 1440 分钟；冷却中可在面板顶部点「解除冷却」',
            disabled: dis,
            onSave: (v) => save({ riskCooldownMinutes: v }, '风控冷却分钟数'),
          }),
        ]),

        // 运行日志（v0.5.0）
        h('div', { key: 'runlog', className: 'wt-card wt-setcard' }, [
          h('h2', { key: 'h' }, '运行日志'),
          h('div', { key: 'row', className: 'wt-setrow' }, [
            h('span', { key: 'l', className: 'wt-setlab' }, [
              '最近 20 条',
              h('span', { key: 'h', className: 'wt-sethint' }, '每次巡检的时间、结果、耗时、点赞/收藏与错误（不含密钥）'),
            ]),
            h('button', {
              key: 'rf',
              type: 'button',
              className: 'wt-btn sm',
              disabled: runlogBusy,
              onClick: loadRunlog,
            }, runlogBusy ? '读取中…' : '刷新'),
          ]),
          runlogErr
            ? h('div', { key: 'err', className: 'wt-bad', style: { fontSize: 11.5, wordBreak: 'break-word' } }, runlogErr)
            : null,
          runlog && runlog.length
            ? h('div', { key: 'list', className: 'wt-slist' }, runlog.map((e, i) => {
                const errs = Array.isArray(e && e.errors) ? e.errors.filter(Boolean) : []
                const mdl = e && e.model && typeof e.model === 'object' ? e.model : null
                return h('div', { key: 'lg' + i, className: 'wt-logrow' }, [
                  h('span', { key: 't', className: 'wt-time' }, fmtWhen(e && e.ts)),
                  h('span', { key: 'k' }, String((e && e.kind) || 'run') + (e && e.manual ? ' · 手动' : ' · 自动')),
                  h('span', { key: 'r', className: 'wt-logresult' },
                    String((e && e.result) || '')
                    + (numOf(e && e.liked) ? ' · 赞 ' + numOf(e.liked) : '')
                    + (numOf(e && e.faved) ? ' · 收藏 ' + numOf(e.faved) : '')),
                  h('span', { key: 'd' }, numOf(e && e.durationMs) + 'ms'),
                  mdl ? h('span', { key: 'm', className: 'wt-route-meta' }, String(mdl.provider || '') + '/' + String(mdl.model || '')) : null,
                  errs.length
                    ? h('span', { key: 'e', className: 'wt-bad', style: { flex: '1 1 100%', wordBreak: 'break-word' } },
                        '错误：' + errs.join('；'))
                    : null,
                ])
              }))
            : (runlog && runlog.length === 0
                ? h('div', { key: 'empty', className: 'wt-empty' }, '还没有运行记录')
                : (!runlogErr ? h('div', { key: 'ld', className: 'wt-empty' }, '读取中…') : null)),
        ]),
      ])
    }

    // ── 主面板 ─────────────────────────────────────────────
    function Panel() {
      const [pond, setPond] = React.useState(null)
      const [loading, setLoading] = React.useState(true)
      const [loadErr, setLoadErr] = React.useState('')
      const [tab, setTab] = React.useState('history')
      const [busy, setBusy] = React.useState(false)
      const [patrolBusy, setPatrolBusy] = React.useState(false)
      const [toast, setToast] = React.useState(null)
      const [kwSel, setKwSel] = React.useState(null)
      const [onlyPicked, setOnlyPicked] = React.useState(false)
      const [fold, setFold] = React.useState({})
      const [draft, setDraft] = React.useState('')
      const [visible, setVisible] = React.useState(0)
      const [st, setSt] = React.useState(null)
      const [stLoading, setStLoading] = React.useState(false)
      const [stErr, setStErr] = React.useState('')
      // v0.5.0
      const [verifyBusy, setVerifyBusy] = React.useState(false)
      const [archiveMonths, setArchiveMonths] = React.useState([])
      const [archiveMonth, setArchiveMonth] = React.useState('')
      const [archiveContent, setArchiveContent] = React.useState('')
      const [archiveErr, setArchiveErr] = React.useState('')
      const [archiveBusy, setArchiveBusy] = React.useState(false)

      const busyRef = React.useRef(false)
      const stTriedRef = React.useRef(false)
      const archiveTriedRef = React.useRef(false)
      const toastTimer = React.useRef(null)

      React.useEffect(() => () => {
        if (toastTimer.current) clearTimeout(toastTimer.current)
      }, [])

      const showToast = React.useCallback((kind, text) => {
        setToast({ kind, text })
        if (toastTimer.current) clearTimeout(toastTimer.current)
        if (kind === 'ok') {
          toastTimer.current = setTimeout(() => { setToast(null) }, 3500)
        }
      }, [])

      const loadPond = React.useCallback(async (quiet) => {
        if (!quiet) setLoading(true)
        try {
          const r = await fetch('/__weibo/pond?limit=120')
          const j = await r.json().catch(() => null)
          if (!r.ok) throw new Error((j && j.error) || ('HTTP ' + r.status))
          if (j && typeof j === 'object' && j.error) throw new Error(j.error)
          if (!j || typeof j !== 'object' || Array.isArray(j) || j.ok !== true) throw new Error('返回结构不对')
          setPond(j)
          setLoadErr('')
          return { ok: true, data: j }
        } catch (e) {
          const m = '读取失败：' + errText(e)
          setLoadErr(m)
          return { ok: false, error: m }
        } finally {
          setLoading(false)
        }
      }, [])

      const loadState = React.useCallback(async (quiet) => {
        stTriedRef.current = true
        if (!quiet) setStLoading(true)
        try {
          const r = await fetch('/__weibo/state')
          const j = await r.json().catch(() => null)
          if (!r.ok) throw new Error((j && j.error) || ('HTTP ' + r.status))
          if (j && typeof j === 'object' && j.error) throw new Error(j.error)
          if (!j || typeof j !== 'object' || Array.isArray(j)) throw new Error('返回不是 JSON')
          setSt(j)
          setStErr('')
          return { ok: true, data: j }
        } catch (e) {
          const m = '读取失败：' + errText(e)
          setStErr(m)
          return { ok: false, error: m }
        } finally {
          setStLoading(false)
        }
      }, [])

      React.useEffect(() => { loadPond(false) }, [loadPond])

      React.useEffect(() => {
        if ((tab === 'hot' || tab === 'feed') && !stTriedRef.current) loadState(false)
      }, [tab, loadState])

      const loadArchive = React.useCallback(async (month) => {
        setArchiveBusy(true)
        setArchiveErr('')
        try {
          const q = month ? ('?month=' + encodeURIComponent(month)) : ''
          const r = await fetch('/__weibo/archive' + q)
          const j = await r.json().catch(() => null)
          if (!r.ok) throw new Error((j && j.error) || ('HTTP ' + r.status))
          if (!j || typeof j !== 'object' || j.error) throw new Error((j && j.error) || '返回不是合法 JSON')
          if (!j.ok) throw new Error('返回结构不对')
          setArchiveMonths(Array.isArray(j.months) ? j.months : [])
          setArchiveMonth(String(j.month || ''))
          setArchiveContent(String(j.content || ''))
        } catch (e) {
          setArchiveErr('归档读取失败：' + errText(e))
        } finally {
          setArchiveBusy(false)
        }
      }, [])
      React.useEffect(() => {
        if (tab === 'diary' && !archiveTriedRef.current) {
          archiveTriedRef.current = true
          loadArchive()
        }
      }, [tab, loadArchive])

      const acquire = () => {
        if (busyRef.current) return false
        busyRef.current = true
        setBusy(true)
        return true
      }
      const release = () => {
        busyRef.current = false
        setBusy(false)
      }

      const saveSettings = async (patch, label) => {
        if (!acquire()) {
          showToast('warn', '上一步还在处理，稍后再试')
          return false
        }
        try {
          let saved = null
          try {
            saved = await postJson('/__weibo/settings', patch || {})
          } catch (e) {
            throw new Error('保存失败：' + errText(e))
          }
          setPond((prev) => {
            if (!prev) return prev
            const nextCfg = (saved && typeof saved === 'object' && !Array.isArray(saved))
              ? saved
              : Object.assign({}, prev.config || {}, patch || {})
            return Object.assign({}, prev, { config: nextCfg })
          })
          showToast('ok', '✅ 已保存' + (label ? '：' + label : ''))
          await loadPond(true)
          return true
        } catch (e) {
          showToast('err', '❌ ' + errText(e))
          return false
        } finally {
          release()
        }
      }

      const withBusy = async (fn) => {
        if (!acquire()) {
          showToast('warn', '当前操作还没结束，稍等一下')
          return null
        }
        try {
          return await fn()
        } catch (e) {
          showToast('err', '❌ ' + errText(e))
          return null
        } finally {
          release()
        }
      }

      const runPatrol = () => {
        if (busyRef.current) return Promise.resolve()
        busyRef.current = true
        setBusy(true)
        setPatrolBusy(true)
        return (async () => {
          try {
            let j
            try {
              j = await postJson('/__weibo/patrol', {})
            } catch (e) {
              throw new Error('巡检失败：' + errText(e))
            }
            const errs = Array.isArray(j.errors) ? j.errors.filter(Boolean) : []
            const msg = String(j.message || '完成')
            const text = '巡检完成：' + msg + (errs.length ? ' · 出错：' + errs.join('；') : '')
            showToast(errs.length ? 'err' : 'ok', (errs.length ? '❌ ' : '✅ ') + text)
            await loadPond(true)
          } catch (e) {
            showToast('err', '❌ ' + errText(e))
          } finally {
            busyRef.current = false
            setBusy(false)
            setPatrolBusy(false)
          }
        })()
      }

      const doGuardScan = async () => {
        if (!acquire()) {
          showToast('warn', '上一步还在处理，稍后再试')
          return { ok: false, text: '上一步还在处理，稍后再试' }
        }
        try {
          let j
          try {
            j = await postJson('/__weibo/guard/scan', {})
          } catch (e) {
            const t = errText(e)
            showToast('err', '❌ 扫描失败：' + t)
            return { ok: false, text: t }
          }
          let text = ''
          let kind = 'ok'
          if (j && j.ok === false) {
            text = '跳过：' + (typeof j.skipped === 'string' ? j.skipped : '未执行')
            kind = 'warn'
          } else {
            const sc = (j && j.scanned) || {}
            text = '扫 ' + numOf(sc.posts) + ' 帖 ' + numOf(sc.comments) + ' 评'
              + ' · 待回 ' + numOf(j && j.queued)
              + ' · 回了 ' + numOf(j && j.replied)
              + ' · 失败 ' + numOf(j && j.failed)
            const sk = (j && j.skipped && typeof j.skipped === 'object') ? j.skipped : null
            if (sk) {
              text += ' · 跳过（纯水 ' + numOf(sk.junk) + ' / 自己 ' + numOf(sk.self)
                + ' / 已回 ' + numOf(sk.seen) + ' / 不在白名单 ' + numOf(sk.notWhitelist) + '）'
            }
            if (numOf(j && j.failed) > 0) kind = 'err'
          }
          const prefix = kind === 'ok' ? '✅ ' : (kind === 'err' ? '❌ ' : '· ')
          showToast(kind, prefix + '守护扫描：' + text)
          await loadPond(true)
          return { ok: kind !== 'err', text }
        } finally {
          release()
        }
      }

      const likeMid = async (mid) => {
        if (!mid) return
        if (!acquire()) {
          showToast('warn', '上一步还在处理，稍后再试')
          return
        }
        try {
          try {
            await postJson('/__weibo/like', { mid })
          } catch (e) {
            throw new Error('点赞失败：' + errText(e))
          }
          showToast('ok', '✅ 已点赞')
          await loadPond(true)
          if (stTriedRef.current) await loadState(true)
        } catch (e) {
          showToast('err', '❌ ' + errText(e))
        } finally {
          release()
        }
      }

      const undoMid = async (mid) => {
        if (!mid) return
        if (!acquire()) {
          showToast('warn', '上一步还在处理，稍后再试')
          return
        }
        try {
          try {
            await postJson('/__weibo/likes/undo', { mid })
          } catch (e) {
            throw new Error('撤销赞失败：' + errText(e))
          }
          showToast('ok', '✅ 已撤销赞')
          await loadPond(true)
        } catch (e) {
          showToast('err', '❌ ' + errText(e))
        } finally {
          release()
        }
      }

      const favMid = async (mid, on) => {
        if (!mid) return
        if (!acquire()) {
          showToast('warn', '上一步还在处理，稍后再试')
          return
        }
        try {
          try {
            await postJson('/__weibo/fav', { mid, on: !!on })
          } catch (e) {
            throw new Error((on ? '收藏失败：' : '取消收藏失败：') + errText(e))
          }
          showToast('ok', on ? '✅ 已收藏' : '✅ 已取消收藏')
          await loadPond(true)
          if (stTriedRef.current) await loadState(true)
        } catch (e) {
          showToast('err', '❌ ' + errText(e))
        } finally {
          release()
        }
      }

      const doGuardVerify = () => {
        if (verifyBusy || busyRef.current) return
        withBusy(async () => {
          setVerifyBusy(true)
          try {
            let j
            try {
              j = await postJson('/__weibo/guard/verify', { limit: 5 })
            } catch (e) {
              throw new Error('复核失败：' + errText(e))
            }
            const text = '复核 ' + numOf(j && j.checked) + ' 条 · 已复核 ' + numOf(j && j.verified)
              + '（未找到 ' + numOf(j && j.missing) + '）· 失败 ' + numOf(j && j.failed)
              + ' · 跳过 ' + numOf(j && j.skipped)
            const bad = numOf(j && j.failed) > 0
            showToast(bad ? 'err' : 'ok', (bad ? '❌ ' : '✅ ') + text)
            await loadPond(true)
          } finally {
            setVerifyBusy(false)
          }
        })
      }

      const clearRiskNow = () => {
        withBusy(async () => {
          try {
            await postJson('/__weibo/risk/clear', {})
          } catch (e) {
            throw new Error('解除冷却失败：' + errText(e))
          }
          showToast('ok', '✅ 已解除风控冷却')
          await loadPond(true)
        })
      }

      const commentMid = (mid) => {
        if (!mid || busyRef.current) return
        const raw = window.prompt('评论内容：', '')
        if (raw === null) return
        const text = String(raw).trim()
        if (!text) return
        withBusy(async () => {
          try {
            await postJson('/__weibo/comment', { mid, text })
          } catch (e) {
            throw new Error('评论失败：' + errText(e))
          }
          showToast('ok', '✅ 已评论')
          await loadPond(true)
        })
      }

      const doPost = () => {
        if (busyRef.current) return
        const content = draft
        if (!content.trim()) {
          showToast('warn', '请先写点内容再发布')
          return
        }
        withBusy(async () => {
          let j
          try {
            j = await postJson('/__weibo/post', { content, visible })
          } catch (e) {
            throw new Error('发布失败：' + errText(e))
          }
          setDraft('')
          showToast('ok', '✅ ' + (j.message || '已发布'))
          await loadPond(true)
          if (stTriedRef.current) await loadState(true)
        })
      }

      const refresh = async () => {
        if (busyRef.current) return
        const needState = stTriedRef.current || tab === 'hot' || tab === 'feed'
        const res = await Promise.all([
          loadPond(false),
          needState ? loadState(false) : Promise.resolve({ ok: true }),
        ])
        const bad = res.find((x) => x && x.ok === false)
        if (bad) showToast('err', '❌ ' + (bad.error || '读取失败'))
      }

      const retryState = () => {
        if (stLoading) return
        loadState(false)
      }

      // ── 数据解构 ──
      const d = pond || {}
      const cfg = d.config || {}
      const stats = d.stats || {}
      const daily = d.daily || {}
      const risk = d.risk || {}
      const patrol = d.patrol || {}
      const account = d.account || { login: false, uid: '', name: '' }
      const items = Array.isArray(d.items) ? d.items : []
      const memory = Array.isArray(d.memory) ? d.memory : []
      const scans = Array.isArray(d.scans) ? d.scans : []
      const replyList = Array.isArray(d.replies) ? d.replies : []
      const kws = Array.isArray(stats.keywords) ? stats.keywords : []
      const week = Array.isArray(stats.week) ? stats.week : []
      const diary = d.diary || {}
      const say = d.say || {}

      const login = !!(account && account.login)
      const cm = cfg.commentMode || 'off'
      const mentionReady = Boolean(String(cfg.mentionName || '').trim() || String(cfg.mentionUid || '').trim())
      const dmReady = Boolean(String(cfg.dmUid || '').trim())
      const canWrite = login && !busy

      const replyCap = numOf(daily.replyCap)
      const likeCap = numOf(daily.likeCap)

      // ── Hero ──
      const xpIn = numOf(stats.xpIn)
      const step = numOf(stats.step) || 200
      const lvPct = Math.max(0, Math.min(100, Math.round((xpIn / step) * 100)))
      const hero = h('div', { key: 'hero', className: 'wt-hero' }, [
        h('div', { key: 'ava', className: 'wt-ava' }, h(TideIcon, { key: 'ic', size: 56 })),
        h('div', { key: 'who', style: { minWidth: 0 } }, [
          h('h1', { key: 'n', className: 'wt-name' }, String(account.name || '微博潮')),
          h('div', { key: 'lv', className: 'wt-lv' }, [
            h('b', { key: 'lvb' }, 'Lv.' + (numOf(stats.level) || 1)),
            h('span', { key: 'tr', className: 'wt-track' }, h('i', { style: { width: lvPct + '%' } })),
            h('span', { key: 'num' }, xpIn + '/' + step),
          ]),
        ]),
        h('div', { key: 'say', className: 'wt-say' }, [
          (say && say.text) ? String(say.text) : '今天还没说话。跑一轮，我就有得聊了。',
          h('em', { key: 'e' }, '—— 鱼说'),
        ]),
        h('div', { key: 'meta', className: 'wt-meta' }, [
          h('div', { key: 'l1' }, [
            '微博潮 · ',
            h('span', { key: 'en', className: 'wt-en' }, 'weibo-tide'),
            ' · v' + (d.version || '0.3.0'),
          ]),
          h('div', { key: 'l2' }, '微博潮 · 微博面板'),
        ]),
      ])

      // ── 快捷区 ──
      const onDmToggle = (v) => {
        if (v && !dmReady) {
          showToast('warn', '私信还没绑定 UID，先去设置里绑定收件人')
          return
        }
        saveSettings({ dmOn: v }, '私信')
      }

      const quick = pond ? h('div', { key: 'quick', className: 'wt-quick' }, [
        h('div', { key: 'r1', className: 'wt-quick-row' }, [
          h('span', { key: 'k', className: 'wt-qk' }, '评论'),
          h('div', { key: 'seg', className: 'wt-seg' },
            [['off', '关闭'], ['circle', '圈地自萌'], ['comment', '普通评论']].map(([id, label]) => h('button', {
              key: id,
              type: 'button',
              disabled: busy,
              className: cm === id ? 'on' : '',
              title: id === 'off'
                ? '只扫不回'
                : (id === 'circle'
                    ? '只回明确邀请账号的评论（只回楼中楼）'
                    : '自己微博下正常评论也回（只回楼中楼）'),
              onClick: () => { if (cm !== id) saveSettings({ commentMode: id }, '评论模式') },
            }, label))),
          h('button', {
            key: 'mention',
            type: 'button',
            className: 'wt-pill ' + (mentionReady ? 'ok' : 'warn'),
            title: mentionReady ? '@ 已绑定，点击去设置' : '@ 未绑定，点击去设置',
            onClick: () => setTab('settings'),
          }, mentionReady ? '@ 已绑定' : '@ 未绑定'),
          h('span', { key: 'sp1', style: { flex: 1 } }),
          h('span', { key: 'dmsw', className: 'wt-swlabel' }, [
            h(Switch, { key: 'sw', on: !!cfg.dmOn, disabled: busy, title: '私信', onChange: onDmToggle }),
            h('span', { key: 't' }, '私信'),
          ]),
          h('button', {
            key: 'dmuid',
            type: 'button',
            className: 'wt-pill ' + (dmReady ? 'ok' : 'warn'),
            title: dmReady ? '私信收件人 UID 已绑定，点击去设置' : '私信收件人 UID 未绑定，点击去设置',
            onClick: () => setTab('settings'),
          }, dmReady ? 'UID 已绑定' : 'UID 未绑定'),
          h('span', { key: 'runsw', className: 'wt-swlabel' }, [
            h(Switch, {
              key: 'sw', on: !!cfg.autoRun, disabled: busy, title: '自动运行',
              onChange: (v) => saveSettings({ autoRun: v }, '自动运行'),
            }),
            h('span', { key: 't' }, '自动运行'),
          ]),
          h('span', { key: 'guardsw', className: 'wt-swlabel' }, [
            h(Switch, {
              key: 'sw', on: !!cfg.guardOn, disabled: busy, title: '评论区守护',
              onChange: (v) => saveSettings({ guardOn: v }, '评论区守护'),
            }),
            h('span', { key: 't' }, '评论区守护'),
          ]),
          h('span', { key: 'ltsw', className: 'wt-swlabel' }, [
            h(Switch, {
              key: 'sw', on: !!cfg.longText, disabled: busy, title: '自动长文',
              onChange: (v) => saveSettings({ longText: v }, '自动长文'),
            }),
            h('span', { key: 't' }, '自动长文'),
          ]),
        ]),
        h('div', { key: 'r2', className: 'wt-quick-row' }, [
          h('div', { key: 'stats', className: 'wt-stats' }, [
            h('span', { key: 'it' }, ['看过 ', h('b', { key: 'b' }, String(numOf(stats.items))), ' 条']),
            h('span', { key: 'rp' }, ['回过 ', h('b', { key: 'b' }, String(numOf(stats.replies))), ' 条']),
            h('span', { key: 'dr' }, ['今天回过 ', h('b', { key: 'b' },
              numOf(daily.replies) + '/' + (replyCap === 0 ? '不限' : String(replyCap)))]),
            h('span', { key: 'pt' }, ['今日自动巡逻 ', h('b', { key: 'b' }, String(numOf(patrol.runsToday))), ' 轮']),
            h('span', { key: 'xp' }, ['攒了 ', h('b', { key: 'b' }, String(numOf(stats.xp))), ' 点经验']),
            (d.accountError || loadErr)
              ? h('span', { key: 'err', className: 'wt-bad' },
                  [d.accountError ? ('接口出错：' + d.accountError) : '', loadErr || ''].filter(Boolean).join(' · '))
              : null,
          ]),
          h('span', { key: 'sp2', style: { flex: 1 } }),
          h('button', {
            key: 'run',
            type: 'button',
            className: 'wt-btn primary',
            disabled: busy || patrolBusy,
            onClick: runPatrol,
          }, patrolBusy ? '启动中…' : '跑一轮'),
          h('button', {
            key: 'rf',
            type: 'button',
            className: 'wt-btn',
            disabled: busy || loading || patrolBusy,
            onClick: refresh,
          }, loading ? '读取中…' : '刷新'),
          h('button', {
            key: 'more',
            type: 'button',
            className: 'wt-btn',
            onClick: () => setTab('settings'),
          }, '更多设置'),
        ]),
      ]) : null

      // ── 标签栏 ──
      const TABS = [
        ['history', '历史'],
        ['memory', '记忆'],
        ['diary', '日记'],
        ['hot', '热搜'],
        ['feed', '热门'],
        ['post', '发博'],
        ['settings', '设置'],
      ]
      const tabBar = h('div', { key: 'tabs', className: 'wt-tabs' }, TABS.map(([id, label]) => h('button', {
        key: id,
        type: 'button',
        className: 'wt-tab' + (tab === id ? ' on' : ''),
        'aria-pressed': tab === id ? 'true' : 'false',
        onClick: () => setTab(id),
      }, label)))

      // ── 历史页 ──
      const pickedN = numOf(stats.picked)
      const skippedN = numOf(stats.skipped)
      const totalPS = pickedN + skippedN
      const pPct = totalPS > 0 ? Math.round((pickedN / totalPS) * 100) : 0
      const sPct = totalPS > 0 ? (100 - pPct) : 0
      const donutBg = totalPS > 0
        ? 'conic-gradient(#3b82f6 0% ' + pPct + '%, #94a3b8 ' + pPct + '% 100%)'
        : 'var(--wt-soft)'
      const maxWeek = Math.max(1, ...week.map((w) => numOf(w && w.n)))
      const todayKey = String(daily.date || '')
      const yesterdayKey = prevDayKey(todayKey)

      const itemsFiltered0 = kwSel
        ? items.filter((it) => (String((it && it.keyword) || '').trim() || '未标') === kwSel)
        : items
      const itemsFiltered = onlyPicked ? itemsFiltered0.filter((it) => it && it.picked) : itemsFiltered0
      const groupsMap = new Map()
      const groupKeys = []
      for (const it of itemsFiltered) {
        const key = String((it && it.date) || '') || '未知'
        if (!groupsMap.has(key)) {
          groupsMap.set(key, [])
          groupKeys.push(key)
        }
        groupsMap.get(key).push(it)
      }
      groupKeys.sort((a, b) => {
        if (a === '未知') return 1
        if (b === '未知') return -1
        return a < b ? 1 : (a > b ? -1 : 0)
      })

      const historyTab = h('div', { key: 'history', className: 'wt-cols' }, [
        h('div', { key: 'l', className: 'wt-col' }, [
          h('div', { key: 'ov', className: 'wt-card' }, [
            h('div', { key: 'top', className: 'wt-ov' }, [
              h('div', { key: 'donut', className: 'wt-donut' }, [
                h('div', { key: 'ring', className: 'wt-ring', style: { background: donutBg } },
                  h('div', { key: 'in', className: 'wt-ring-in' }, [
                    h('b', { key: 'n' }, String(numOf(stats.items))),
                    h('span', { key: 'l' }, '看过'),
                  ])),
                h('div', { key: 'lg', className: 'wt-legend' }, [
                  h('span', { key: 'p', title: '挑中 ' + pickedN + ' 条' }, [
                    h('i', { key: 'i', style: { background: '#3b82f6' } }),
                    '挑中 ' + pPct + '%',
                  ]),
                  h('span', { key: 's', title: '跳过 ' + skippedN + ' 条' }, [
                    h('i', { key: 'i', style: { background: '#94a3b8' } }),
                    '跳过 ' + sPct + '%',
                  ]),
                ]),
              ]),
              h('div', { key: 'rt', className: 'wt-ov-right' }, [
                h('div', { key: 'nums', className: 'wt-nums' }, [
                  h('div', { key: 'a' }, [h('b', { key: 'b' }, String(pickedN)), h('span', { key: 's' }, '挑中')]),
                  h('div', { key: 'b' }, [h('b', { key: 'b' }, String(skippedN)), h('span', { key: 's' }, '跳过')]),
                  h('div', { key: 'c' }, [h('b', { key: 'b' }, String(numOf(stats.replies))), h('span', { key: 's' }, '回过')]),
                  h('div', { key: 'd' }, [h('b', { key: 'b' }, String(numOf(stats.days))), h('span', { key: 's' }, '天')]),
                ]),
                h('div', { key: 'bars', className: 'wt-bars' }, week.map((w, i) => {
                  const n = numOf(w && w.n)
                  const date = String((w && w.date) || '')
                  const bh = n > 0 ? Math.max(2, Math.round((n / maxWeek) * 44)) : 2
                  return h('div', {
                    key: 'b' + i,
                    className: 'wt-barcol',
                    title: date + ' · ' + n + ' 条',
                  }, [
                    h('div', { key: 'tr', className: 'wt-bartrack' }, h('div', {
                      key: 'bar',
                      className: 'wt-bar' + (n > 0 ? '' : ' zero'),
                      style: { height: bh + 'px' },
                    })),
                    h('span', { key: 'lb', className: 'wt-barlab' }, date.slice(-2)),
                  ])
                })),
              ]),
            ]),
            h('div', { key: 'kw', className: 'wt-chips' }, [
              h('button', {
                key: 'onlyp',
                type: 'button',
                className: 'wt-chip' + (onlyPicked ? ' on' : ''),
                title: onlyPicked ? '再点一次看全部（含跳过）' : '只看已归档（挑中的）',
                onClick: () => setOnlyPicked((v) => !v),
              }, onlyPicked ? '✓ 只看已归档' : '只看已归档'),
              ...kws.map((x, i) => {
                const k = String((x && x.k) != null ? x.k : '')
                const on = kwSel === k
                return h('button', {
                  key: 'c' + i,
                  type: 'button',
                  className: 'wt-chip' + (on ? ' on' : ''),
                  title: on ? '再点一次取消过滤' : '只看「' + k + '」',
                  onClick: () => setKwSel(on ? null : k),
                }, k + ' ' + String(numOf(x && x.n)))
              }),
            ]),
            h('div', { key: 'like', className: 'wt-today-like' }, [
              '今天已赞 ',
              h('b', { key: 'b' }, String(numOf(daily.likes)) + '/' + (likeCap === 0 ? '不限' : String(likeCap))),
              ' · 今天已收藏 ',
              h('b', { key: 'b2' }, String(numOf(daily.favs)) + '/' + (numOf(daily.favCap) === 0 ? '不限' : String(numOf(daily.favCap)))),
            ]),
          ]),
          h('div', { key: 'wall', className: 'wt-card' },
            groupKeys.length === 0
              ? h('div', { key: 'empty', className: 'wt-empty' },
                  kwSel
                    ? ('没有「' + kwSel + '」的历史记录，点关键词可取消过滤。')
                    : (onlyPicked ? '还没有已归档的记录，点「只看已归档」取消过滤。' : '还没有历史记录。跑一轮巡检，这里就会出现封面墙。'))
              : groupKeys.map((gdate) => {
                  // 同一天里已归档（挑中）排最前，其余按赞数降序，别让「跳过」把挑中的埋到看不见
                  const list = (groupsMap.get(gdate) || []).slice().sort((a, b) => {
                    const pa = a && a.picked ? 0 : 1
                    const pb = b && b.picked ? 0 : 1
                    if (pa !== pb) return pa - pb
                    return (Number(b && b.likes) || 0) - (Number(a && a.likes) || 0)
                  })
                  const fk = 'day:' + gdate
                  const open = fold[fk] !== false
                  const label = gdate === todayKey && todayKey
                    ? '今天'
                    : (gdate === yesterdayKey && yesterdayKey ? '昨天' : gdate)
                  return h('div', { key: 'g:' + gdate, className: 'wt-day' }, [
                    h('div', { key: 'h', className: 'wt-dayhead' }, [
                      h('h3', { key: 't' }, label),
                      h('span', { key: 'm', className: 'm' }, '· ' + list.length + ' 条'),
                      h('button', {
                        key: 'f',
                        type: 'button',
                        className: 'wt-more',
                        onClick: () => setFold(Object.assign({}, fold, { [fk]: !open })),
                      }, open ? '收起' : '展开'),
                    ]),
                    open
                      ? h('div', { key: 'grid', className: 'wt-grid' }, list.map((it, i) => h(HistCard, {
                          key: String((it && it.mid) || 'x') + ':' + i,
                          item: it,
                          canWrite: canWrite,
                          onLike: likeMid,
                          onUndo: undoMid,
                          onFav: favMid,
                          onComment: commentMid,
                        })))
                      : null,
                  ])
                })),
        ]),
        h('div', { key: 'r', className: 'wt-col' }, [
          h(SidePanel, {
            key: 'side',
            scans: scans,
            replies: replyList,
            memory: memory,
            fold: fold,
            setFold: setFold,
            onVerify: doGuardVerify,
            verifyBusy: verifyBusy,
          }),
        ]),
      ])

      // ── 记忆页 ──
      const memRev = memory.slice().reverse()
      const memoryTab = h('div', { key: 'memory', className: 'wt-card' }, [
        h('h2', { key: 'h' }, '鱼记得'),
        memRev.length === 0
          ? h('div', { key: 'e', className: 'wt-empty' }, '还没记住什么')
          : h('div', { key: 'l', className: 'wt-memlist' }, memRev.map((m, i) => {
              const txt = String((m && (m.text ?? m.t ?? m._badLine)) || '')
              const author = String((m && m.author) || '')
              const kw = String((m && m.keyword) || '')
              const vn = String((m && m.valueNote) ?? '')
              return h('div', { key: 'mi' + i, className: 'wt-memitem' }, [
                h('div', { key: 'hd', className: 'wt-memhead' }, [
                  fmtWhen(m && m.at),
                  author ? h('b', { key: 'a' }, '@' + author) : null,
                  kw ? h('span', { key: 'k', className: 'wt-tag' }, kw) : null,
                  h('span', { key: 's' }, '赞 ' + numOf(m && m.likes) + ' · 评 ' + numOf(m && m.comments)),
                ]),
                h('div', { key: 'x', className: 'wt-memtext' }, txt || '（空）'),
                vn ? h('div', { key: 'vn', className: 'wt-vnote', style: { marginTop: 6 } }, '✦ ' + vn) : null,
              ])
            })),
      ])

      // ── 日记页 ──
      const diaryText = (diary && diary.text) ? String(diary.text) : ''
      const diaryTab = h('div', { key: 'diary' }, [
        h('div', { key: 'cur', className: 'wt-card' }, [
          h('h2', { key: 'h' }, '日记 · ' + String((diary && diary.date) || todayKey || '')),
          diaryText
            ? h('div', { key: 't', className: 'wt-diary' }, diaryText)
            : h('div', { key: 'e', className: 'wt-empty' }, '今天还没写。等巡检跑一轮，日记就会自己写出来。'),
        ]),
        h('div', { key: 'arc', className: 'wt-card', style: { marginTop: 12 } }, [
          h('h2', { key: 'h' }, '月度归档'),
          h('div', { key: 'row', className: 'wt-setrow' }, [
            archiveMonths.length
              ? h('div', { key: 'ms', className: 'wt-chips', style: { marginTop: 0 } }, archiveMonths.map((m) => h('button', {
                  key: m,
                  type: 'button',
                  className: 'wt-chip' + (m === archiveMonth ? ' on' : ''),
                  onClick: () => loadArchive(m),
                }, String(m))))
              : h('span', { key: 'e', className: 'wt-empty' }, archiveBusy ? '读取中…' : '还没有月报归档'),
            h('button', {
              key: 'rf',
              type: 'button',
              className: 'wt-btn sm',
              disabled: archiveBusy,
              onClick: () => loadArchive(archiveMonth || undefined),
            }, archiveBusy ? '读取中…' : '刷新'),
          ]),
          archiveErr
            ? h('div', { key: 'err', className: 'wt-bad', style: { fontSize: 11.5, wordBreak: 'break-word' } }, archiveErr)
            : null,
          archiveContent
            ? h('pre', { key: 'c', className: 'wt-archive-pre' }, archiveContent)
            : (archiveErr
                ? null
                : (archiveBusy
                    ? h('div', { key: 'ld', className: 'wt-empty' }, '读取中…')
                    : h('div', { key: 'empty', className: 'wt-empty' },
                        archiveMonth ? ('「' + archiveMonth + '」没有归档内容') : '还没有归档'))),
        ]),
      ])

      let content = null
      if (pond) {
        if (tab === 'history') content = historyTab
        else if (tab === 'memory') content = memoryTab
        else if (tab === 'diary') content = diaryTab
        else if (tab === 'hot') content = h(HotView, {
          key: 'hot', st: st, loading: stLoading, err: stErr, onRetry: retryState,
        })
        else if (tab === 'feed') content = h(FeedView, {
          key: 'feed', st: st, loading: stLoading, err: stErr, busy: busy,
          onRetry: retryState, onLike: likeMid, onFav: favMid, onComment: commentMid,
        })
        else if (tab === 'post') content = h(PostView, {
          key: 'post', login: login, busy: busy, draft: draft, setDraft: setDraft,
          visible: visible, setVisible: setVisible, onPost: doPost,
        })
        else if (tab === 'settings') content = h(SettingsView, {
          key: 'settings',
          d: d,
          busy: busy,
          patrolBusy: patrolBusy,
          account: account,
          accountError: d.accountError || '',
          onSave: saveSettings,
          onPatrol: runPatrol,
          onGuardScan: doGuardScan,
          notify: showToast,
          onRefresh: () => loadPond(true),
        })
      }

      const riskBanner = pond && risk.cooling
        ? h('div', { key: 'riskbar', className: 'wt-riskbar', role: 'status' }, [
            h('span', { key: 't', className: 'wt-risktext' },
              '风控冷却中 · ' + String(risk.reason || '触发风控') + ' · 至 ' + hhmm(risk.until) + '（写操作已暂停，读不受影响）'),
            h('button', {
              key: 'c',
              type: 'button',
              className: 'wt-btn sm',
              disabled: busy,
              onClick: clearRiskNow,
            }, '解除冷却'),
          ])
        : null

      return h('div', { className: 'wt' }, [
        h('style', { key: 'css' }, WT_CSS),
        h('div', { key: 'inner', className: 'wt-inner' }, [
          hero,
          riskBanner,
          quick,
          toast
            ? h('div', { key: 'toast', className: 'wt-toast ' + toast.kind, role: 'status' }, toast.text)
            : null,
          (!pond && loading)
            ? h('div', { key: 'loading', className: 'wt-card', style: { marginTop: 12 } },
                h('div', { className: 'wt-empty' }, '读取中…'))
            : null,
          (!pond && !loading && loadErr)
            ? h('div', { key: 'loaderr', className: 'wt-card', style: { marginTop: 12 } }, [
                h('div', { key: 't', className: 'wt-bad', style: { wordBreak: 'break-word' } }, loadErr),
                h('button', {
                  key: 'b',
                  type: 'button',
                  className: 'wt-btn',
                  style: { marginTop: 8 },
                  onClick: () => loadPond(false),
                }, '重试'),
              ])
            : null,
          pond ? tabBar : null,
          content,
        ]),
      ])
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        // 兼容新旧宿主：优先 ctx.get('slots')，拿不到再退回 ctx.slots
        const slots = (typeof ctx.get === 'function' ? ctx.get('slots') : undefined) || ctx.slots
        if (!slots) {
          console.warn('[weibo-tide] 拿不到 slots 服务，面板未注册')
          return
        }
        slots.inject('sidebar.panellist', () =>
          slots.register(
            { name: 'sidebar.panellist', id: PANEL_ID, order: 86, label: '微博潮' },
            () => h(TideIcon),
          ),
        )
        slots.inject('main', () =>
          slots.register({ name: 'main', key: PANEL_ID }, () => h(Panel)),
        )
      },
    }
  },
})
