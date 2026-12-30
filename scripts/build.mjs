#!/usr/bin/env node
/**
 * Free AI Models & Coding Limits Tracker — Live Data & Programmatic SEO Generator.
 * Zero external dependencies (Node 18+).
 *
 * Outputs into docs/ (GitHub Pages ready):
 *   - docs/index.html
 *   - docs/providers/<slug>/index.html  (7 provider SEO pages)
 *   - docs/guides/<slug>/index.html     (4 editor guide SEO pages)
 *   - docs/api/models.json & docs/api/providers.json
 *   - docs/sitemap.xml, docs/robots.txt, docs/llms.txt, docs/.nojekyll
 */

import fs from "node:fs";
import path from "node:path";
import { PROVIDERS, SITE, TOOL_GUIDES } from "../src/catalog.mjs";

const ROOT = path.resolve(import.meta.dirname, "..");
const DOCS_DIR = path.join(ROOT, "docs");
const OPENROUTER_URL = "https://openrouter.ai/api/v1/models";

const CODING_KEYWORDS = [
  "code", "coder", "coding", "deepseek", "qwen", "claude", "gemini",
  "llama", "mistral", "devstral", "intellect", "nemotron", "glm", "kimi",
  "toolcall", "flint", "particle", "gemma", "phi", "minimax",
];

const FALLBACK_MODELS = [
  { id: "z-ai/glm-5.3:free", name: "Z.ai: GLM 5.3 (free)", context_length: 1048576, modality: "text->text", url: "https://openrouter.ai/z-ai/glm-5.3:free", is_coding_focus: true },
  { id: "nvidia/nemotron-3.5-lightning:free", name: "NVIDIA: Nemotron 3.5 Lightning (free)", context_length: 1000000, modality: "text->text", url: "https://openrouter.ai/nvidia/nemotron-3.5-lightning:free", is_coding_focus: true },
  { id: "google/gemma-4-31b-it:free", name: "Google: Gemma 4 31B (free)", context_length: 262144, modality: "text+image->text", url: "https://openrouter.ai/google/gemma-4-31b-it:free", is_coding_focus: true },
  { id: "openrouter/free", name: "OpenRouter Free Models Router", context_length: 200000, modality: "text+image->text", url: "https://openrouter.ai/openrouter/free", is_coding_focus: false },
];

function esc(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function fmtCtx(ctx) {
  if (!ctx) return "—";
  if (ctx >= 1_000_000) {
    const m = Math.round((ctx / 1_000_000) * 10) / 10;
    return Number.isInteger(m) ? `${m}M` : `${m.toFixed(1)}M`;
  }
  if (ctx >= 1000) return `${Math.floor(ctx / 1000)}K`;
  return String(ctx);
}

function isZero(v) {
  const n = Number(v);
  return Number.isFinite(n) && n === 0;
}

export function normalizeOpenRouterModels(rawList) {
  const seen = new Set();
  const out = [];
  for (const m of rawList || []) {
    const id = String(m?.id || "").trim();
    if (!id || seen.has(id)) continue;
    const pricing = m.pricing || {};
    const free = id.endsWith(":free") || (isZero(pricing.prompt) && isZero(pricing.completion));
    if (!free) continue;
    const arch = m.architecture || {};
    const outMods = Array.isArray(arch.output_modalities) ? arch.output_modalities.map((x) => String(x).toLowerCase()) : [];
    const modality = String(arch.modality || "text->text");
    if (outMods.length > 0 && !outMods.includes("text")) continue;
    if (outMods.length === 0 && modality.includes("->") && !modality.split("->")[1].toLowerCase().includes("text")) continue;

    seen.add(id);
    const name = String(m.name || id).trim();
    const ctx = typeof m.context_length === "number" ? m.context_length : null;
    const blob = `${id} ${name}`.toLowerCase();
    const isCoding = !id.startsWith("~") && CODING_KEYWORDS.some((kw) => blob.includes(kw));
    out.push({
      id,
      name,
      context_length: ctx,
      modality,
      url: `https://openrouter.ai/${id}`,
      is_coding_focus: isCoding,
    });
  }
  out.sort((a, b) => {
    if (a.is_coding_focus !== b.is_coding_focus) return a.is_coding_focus ? -1 : 1;
    return (b.context_length || 0) - (a.context_length || 0) || a.id.localeCompare(b.id);
  });
  return out;
}

async function fetchOpenRouterFree() {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const resp = await fetch(OPENROUTER_URL, {
      headers: { "User-Agent": "FreeAI-Models-Tracker/1.0" },
      signal: controller.signal,
    });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const data = await resp.json();
    return normalizeOpenRouterModels(data.data || []);
  } finally {
    clearTimeout(timer);
  }
}

async function probeUrl(url) {
  const start = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 9000);
  try {
    const resp = await fetch(url, {
      headers: { "User-Agent": "FreeAI-Models-Tracker/1.0" },
      signal: controller.signal,
    });
    const latencyMs = Date.now() - start;
    if (resp.ok) return { status: "online", httpCode: resp.status, latencyMs };
    if (resp.status === 401 || resp.status === 403) return { status: "online", httpCode: resp.status, latencyMs };
    if (resp.status === 429) return { status: "rate_limited", httpCode: resp.status, latencyMs };
    return { status: "degraded", httpCode: resp.status, latencyMs };
  } catch (err) {
    return { status: "unreachable", httpCode: null, latencyMs: Date.now() - start, error: String(err.message || err).slice(0, 80) };
  } finally {
    clearTimeout(timer);
  }
}

function buildEditorConfigs(topCoding) {
  const primary = topCoding[0]?.id || "openrouter/free";
  const top5 = topCoding.slice(0, 5);

  const continueYaml = [
    "# ~/.continue/config.yaml — Auto-updated by Free AI Models Tracker",
    "name: Free AI Coding Stack",
    "version: 1.0.0",
    "schema: v1",
    "models:",
    ...top5.flatMap((m) => [
      `  - name: "${m.name.replace(/"/g, "'")} [${fmtCtx(m.context_length)}]"`,
      "    provider: openrouter",
      `    model: "${m.id}"`,
      '    apiKey: "YOUR_OPENROUTER_API_KEY"',
      "    roles: [chat, edit, apply]",
    ]),
    '  - name: "Gemini 2.5 Flash (Google AI Studio Free)"',
    "    provider: openai",
    '    apiBase: "https://generativelanguage.googleapis.com/v1beta/openai/"',
    '    model: "gemini-2.5-flash"',
    '    apiKey: "YOUR_GEMINI_API_KEY"',
    "    roles: [chat, edit]",
  ].join("\n");

  const clineJson = JSON.stringify(
    {
      apiProvider: "openrouter",
      openRouterApiKey: "YOUR_OPENROUTER_API_KEY",
      openRouterModelId: primary,
      fallbackModels: top5.slice(1).map((m) => m.id).concat(["openrouter/free"]),
    },
    null,
    2
  );

  const cursorJson = JSON.stringify(
    {
      overrideOpenAIBaseUrl: "https://openrouter.ai/api/v1",
      apiKey: "YOUR_OPENROUTER_API_KEY",
      customModels: top5.map((m) => m.id).concat(["openrouter/free"]),
    },
    null,
    2
  );

  const opencodeJson = JSON.stringify(
    {
      $schema: "https://opencode.ai/config.json",
      model: `openrouter/${primary}`,
      provider: {
        openrouter: {
          options: { apiKey: "{env:OPENROUTER_API_KEY}" },
          models: Object.fromEntries(
            top5.map((m) => [m.id, { name: m.name, limit: { context: m.context_length || 128000 } }])
          ),
        },
      },
    },
    null,
    2
  );

  return { continueYaml, clineJson, cursorJson, opencodeJson };
}

const CSS = `
:root {
  --bg: #090e1a;
  --surface: #111827;
  --surface-2: #0f172a;
  --border: #1e293b;
  --text: #e2e8f0;
  --muted: #94a3b8;
  --accent: #38bdf8;
  --green: #10b981;
  --amber: #f59e0b;
  --red: #ef4444;
}
* { box-sizing: border-box; }
body {
  margin: 0;
  font-family: -apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", Roboto, sans-serif;
  background: radial-gradient(circle at 12% 0%, rgba(16,185,129,0.09), transparent 38%),
              radial-gradient(circle at 88% 8%, rgba(56,189,248,0.10), transparent 40%),
              var(--bg);
  color: var(--text);
  line-height: 1.55;
}
a { color: var(--accent); text-decoration: none; }
a:hover { text-decoration: underline; }
.wrap { max-width: 1120px; margin: 0 auto; padding: 24px 20px 64px; }
nav {
  display: flex; justify-content: space-between; align-items: center; gap: 16px;
  padding-bottom: 18px; border-bottom: 1px solid var(--border); flex-wrap: wrap;
}
.brand { font-weight: 800; font-size: 18px; color: #f8fafc; letter-spacing: -0.02em; }
.brand span { color: var(--green); }
.nav-links { display: flex; gap: 16px; font-size: 14px; flex-wrap: wrap; }
.nav-links a { color: var(--muted); }
.nav-links a:hover { color: #f8fafc; text-decoration: none; }
.hero { padding: 34px 0 24px; }
.pill {
  display: inline-block; font-size: 12px; font-weight: 700; letter-spacing: 0.04em;
  text-transform: uppercase; color: #6ee7b7; background: rgba(16,185,129,0.12);
  border: 1px solid rgba(16,185,129,0.35); border-radius: 999px; padding: 4px 12px;
}
h1 { margin: 14px 0 10px; font-size: clamp(28px, 4vw, 42px); line-height: 1.14; color: #f8fafc; letter-spacing: -0.025em; }
.lead { color: var(--muted); font-size: 17px; max-width: 760px; margin: 0; }
.kpis { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 14px; margin: 24px 0 28px; }
.kpi { background: var(--surface); border: 1px solid var(--border); border-radius: 14px; padding: 16px 18px; }
.kpi .val { font-size: 28px; font-weight: 800; color: #f8fafc; }
.kpi .lbl { font-size: 13px; color: var(--muted); margin-top: 2px; }
.section-head { display: flex; justify-content: space-between; align-items: baseline; gap: 12px; margin: 34px 0 14px; flex-wrap: wrap; }
h2 { margin: 0; font-size: 22px; color: #f8fafc; }
.controls { display: flex; gap: 10px; flex-wrap: wrap; margin-bottom: 14px; }
input.search {
  background: var(--surface); border: 1px solid var(--border); color: var(--text);
  padding: 9px 14px; border-radius: 10px; font-size: 14px; min-width: 260px; flex: 1;
}
.btn {
  background: var(--surface); border: 1px solid var(--border); color: var(--text);
  padding: 8px 14px; border-radius: 10px; font-size: 13px; font-weight: 600; cursor: pointer;
}
.btn.active, .btn.primary { background: rgba(56,189,248,0.16); border-color: rgba(56,189,248,0.5); color: #e0f2fe; }
.btn.green { background: rgba(16,185,129,0.16); border-color: rgba(16,185,129,0.55); color: #d1fae5; }
.table-wrap { background: var(--surface); border: 1px solid var(--border); border-radius: 14px; overflow-x: auto; }
table { width: 100%; border-collapse: collapse; font-size: 14px; }
th, td { padding: 12px 14px; text-align: left; border-top: 1px solid var(--border); }
th { border-top: none; color: var(--muted); font-size: 12px; text-transform: uppercase; letter-spacing: 0.04em; background: var(--surface-2); }
code.mid { background: var(--surface-2); border: 1px solid var(--border); padding: 3px 8px; border-radius: 7px; color: #7dd3fc; font-size: 13px; }
.tag { display: inline-block; font-size: 11px; font-weight: 700; padding: 2px 8px; border-radius: 999px; }
.tag-code { background: rgba(16,185,129,0.16); color: #6ee7b7; }
.tag-gen { background: rgba(148,163,184,0.15); color: #cbd5e1; }
.status-online { color: #6ee7b7; font-weight: 700; }
.status-rate_limited { color: #fcd34d; font-weight: 700; }
.status-degraded, .status-unreachable { color: #fca5a5; font-weight: 700; }
.grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(290px, 1fr)); gap: 16px; }
.card { background: var(--surface); border: 1px solid var(--border); border-radius: 14px; padding: 18px 20px; display: flex; flex-direction: column; gap: 10px; }
.card h3 { margin: 0; font-size: 17px; color: #f8fafc; }
.card p { margin: 0; font-size: 14px; color: var(--muted); }
.card-foot { margin-top: auto; padding-top: 8px; display: flex; justify-content: space-between; align-items: center; gap: 8px; font-size: 13px; }
pre {
  background: var(--surface-2); border: 1px solid var(--border); border-radius: 12px;
  padding: 16px; overflow-x: auto; font-size: 13px; color: #cbd5e1; margin: 10px 0 0;
}
.cta-strip {
  margin-top: 38px; background: linear-gradient(135deg, rgba(16,185,129,0.12), rgba(56,189,248,0.12));
  border: 1px solid rgba(56,189,248,0.35); border-radius: 16px; padding: 24px;
  display: grid; grid-template-columns: repeat(auto-fit, minmax(250px, 1fr)); gap: 18px;
}
footer {
  margin-top: 48px; padding-top: 20px; border-top: 1px solid var(--border);
  font-size: 13px; color: var(--muted); display: flex; justify-content: space-between; flex-wrap: wrap; gap: 12px;
}
`;

function renderLayout({ title, description, canonicalPath, jsonLd, bodyHtml, rootPrefix = "./" }) {
  const canonical = `${SITE.baseUrl}${canonicalPath}`;
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${esc(title)}</title>
  <meta name="description" content="${esc(description)}" />
  <link rel="canonical" href="${esc(canonical)}" />
  <meta property="og:type" content="website" />
  <meta property="og:title" content="${esc(title)}" />
  <meta property="og:description" content="${esc(description)}" />
  <meta property="og:url" content="${esc(canonical)}" />
  <meta name="robots" content="index,follow" />
  <style>${CSS}</style>
  ${jsonLd ? `<script type="application/ld+json">${JSON.stringify(jsonLd)}</script>` : ""}
</head>
<body>
  <div class="wrap">
    <nav>
      <a class="brand" href="${rootPrefix}index.html">Free<span>AI</span> Radar</a>
      <div class="nav-links">
        <a href="${rootPrefix}index.html#models">Live Models</a>
        <a href="${rootPrefix}index.html#providers">7 Free APIs</a>
        <a href="${rootPrefix}index.html#configs">Editor Configs</a>
        <a href="${rootPrefix}api/models.json">JSON API</a>
        <a href="${esc(SITE.links.skillguardGithub)}" target="_blank" rel="noopener">SkillGuard</a>
      </div>
    </nav>
    ${bodyHtml}
    <footer>
      <div>Auto-updated every 6 hours via GitHub Actions • Zero ads • Public JSON API</div>
      <div>
        <a href="${rootPrefix}api/models.json">models.json</a> ·
        <a href="${rootPrefix}api/providers.json">providers.json</a> ·
        <a href="${rootPrefix}llms.txt">llms.txt</a> ·
        <a href="${esc(SITE.repoUrl)}" target="_blank" rel="noopener">GitHub</a>
      </div>
    </footer>
  </div>
  <script>
    function copyText(text, btn) {
      navigator.clipboard?.writeText(text).then(() => {
        const orig = btn.textContent;
        btn.textContent = "Copied!";
        setTimeout(() => { btn.textContent = orig; }, 1200);
      });
    }
  </script>
</body>
</html>`;
}

function renderProStrip() {
  return `
  <section class="cta-strip" aria-label="Developer tools and alerts">
    <div class="card" style="background:rgba(15,23,42,0.8)">
      <h3>⚡ Instant Alerts & Weekly Starter Pack</h3>
      <p>Get notified the moment a new :free coding model drops or gets removed — plus hourly downloadable configs for Cursor, Cline, Continue, and OpenCode.</p>
      <div class="card-foot">
        <a class="btn green" href="${esc(SITE.links.proDonut)}" target="_blank" rel="noopener">Open Pro Radar (VK Donut)</a>
      </div>
    </div>
    <div class="card" style="background:rgba(15,23,42,0.8)">
      <h3>🛡️ Audit AI Skills & MCP Before Installing</h3>
      <p>Scan third-party SKILL.md and mcp.json files for hidden affiliate links, .env leaks, RCE, and prompt injection with SkillGuard (CLI + VS Code/Cursor .vsix).</p>
      <div class="card-foot">
        <a class="btn primary" href="${esc(SITE.links.skillguardGithub)}" target="_blank" rel="noopener">Free on GitHub</a>
        <a href="${esc(SITE.links.skillguardPro)}" target="_blank" rel="noopener">Pro Pack →</a>
      </div>
    </div>
    <div class="card" style="background:rgba(15,23,42,0.8)">
      <h3>🤖 Run Your Own Auto-Channel Engine</h3>
      <p>Turn RSS, Hacker News, and GitHub Releases into a self-running VK + Telegram digest with built-in VK Donut monetization (Docker + Python, ~$2/mo LLM cost).</p>
      <div class="card-foot">
        <a class="btn primary" href="${esc(SITE.links.channelEngine)}" target="_blank" rel="noopener">AI Channel Engine →</a>
      </div>
    </div>
  </section>`;
}

function renderHomePage({ models, providers, configs, updatedAt, dateLabel }) {
  const codingCount = models.filter((m) => m.is_coding_focus).length;
  const aliveCount = providers.filter((p) => p.probe?.status === "online").length;
  const maxCtx = Math.max(0, ...models.map((m) => m.context_length || 0));

  const modelRows = models
    .map(
      (m) => `
      <tr data-coding="${m.is_coding_focus ? "1" : "0"}" data-search="${esc(`${m.id} ${m.name} ${m.modality}`).toLowerCase()}">
        <td>
          <code class="mid">${esc(m.id)}</code>
          <div style="font-size:12px;color:var(--muted);margin-top:4px">${esc(m.name)}</div>
        </td>
        <td><strong>${esc(fmtCtx(m.context_length))}</strong></td>
        <td>${m.is_coding_focus ? '<span class="tag tag-code">Coding / Agent</span>' : '<span class="tag tag-gen">General</span>'}</td>
        <td style="font-size:12px;color:var(--muted)">${esc(m.modality)}</td>
        <td>
          <button class="btn" onclick="copyText('${esc(m.id)}', this)">Copy ID</button>
        </td>
      </tr>`
    )
    .join("\n");

  const providerCards = providers
    .map((p) => {
      const st = p.probe?.status || "unknown";
      const lat = p.probe?.latencyMs ? `${p.probe.latencyMs}ms` : "—";
      return `
      <article class="card">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px">
          <h3><a href="./providers/${esc(p.slug)}/">${esc(p.name)}</a></h3>
          <span class="status-${esc(st)}">● ${esc(st)} (${esc(lat)})</span>
        </div>
        <p>${esc(p.freeTierSummary)}</p>
        <p style="font-size:13px"><strong style="color:#e2e8f0">Best for:</strong> ${esc(p.bestFor)}</p>
        <div class="card-foot">
          <a href="./providers/${esc(p.slug)}/">Setup & Limits →</a>
          <a href="${esc(p.keysUrl)}" target="_blank" rel="noopener">Get Free Key ↗</a>
        </div>
      </article>`;
    })
    .join("\n");

  const guideCards = TOOL_GUIDES.map(
    (g) => `
    <article class="card">
      <h3><a href="./guides/${esc(g.slug)}/">${esc(g.tool)}</a></h3>
      <p>${esc(g.seoDescription)}</p>
      <div class="card-foot"><a href="./guides/${esc(g.slug)}/">Copy Live Config →</a></div>
    </article>`
  ).join("\n");

  const bodyHtml = `
    <header class="hero">
      <span class="pill">Live Auto-Updated • ${esc(dateLabel)} UTC</span>
      <h1>Free AI Models & Coding API Limits Tracker</h1>
      <p class="lead">Real-time directory of $0 OpenRouter <code>:free</code> models and 7 OpenAI-compatible free LLM APIs (Google Gemini, NVIDIA NIM, Groq, Cerebras, GitHub Models, Mistral) with live endpoint latency and copy-paste editor configs.</p>
    </header>

    <section class="kpis">
      <div class="kpi"><div class="val">${models.length}</div><div class="lbl">OpenRouter :free models live</div></div>
      <div class="kpi"><div class="val">${codingCount}</div><div class="lbl">Coding & agent-ready models</div></div>
      <div class="kpi"><div class="val">${aliveCount}/${providers.length}</div><div class="lbl">Free API providers online</div></div>
      <div class="kpi"><div class="val">${esc(fmtCtx(maxCtx))}</div><div class="lbl">Largest free context window</div></div>
    </section>

    <section id="models">
      <div class="section-head">
        <h2>Live OpenRouter :free Models ($0 / 1M tokens)</h2>
        <span style="font-size:13px;color:var(--muted)">Updated ${esc(updatedAt)}</span>
      </div>
      <div class="controls">
        <input class="search" id="modelSearch" type="search" placeholder="Filter by model ID, vendor, or modality (e.g. glm, nemotron, gemma, image)..." oninput="filterModels()" />
        <button class="btn active" id="btnAll" onclick="setMode('all')">All (${models.length})</button>
        <button class="btn" id="btnCode" onclick="setMode('coding')">Coding Only (${codingCount})</button>
      </div>
      <div class="table-wrap">
        <table id="modelsTable">
          <thead><tr><th>Model ID</th><th>Context</th><th>Focus</th><th>Modality</th><th>Action</th></tr></thead>
          <tbody>${modelRows}</tbody>
        </table>
      </div>
    </section>

    <section id="providers">
      <div class="section-head">
        <h2>7 Free OpenAI-Compatible LLM API Providers</h2>
        <a href="./api/providers.json">JSON feed →</a>
      </div>
      <div class="grid">${providerCards}</div>
    </section>

    <section id="configs">
      <div class="section-head">
        <h2>Ready-to-Use Editor Configs (Auto-Populated)</h2>
      </div>
      <div class="controls">
        <button class="btn active" id="tab-continue" onclick="showCfg('continue')">Continue.dev (YAML)</button>
        <button class="btn" id="tab-cline" onclick="showCfg('cline')">Cline / Roo Code</button>
        <button class="btn" id="tab-cursor" onclick="showCfg('cursor')">Cursor / Windsurf</button>
        <button class="btn" id="tab-opencode" onclick="showCfg('opencode')">OpenCode</button>
        <button class="btn green" onclick="copyCurrentCfg(this)">Copy Config</button>
      </div>
      <pre id="cfgBox">${esc(configs.continueYaml)}</pre>
      <div class="grid" style="margin-top:18px">${guideCards}</div>
    </section>

    ${renderProStrip()}

    <script>
      let filterMode = "all";
      const CFGS = ${JSON.stringify(configs)};
      let currentCfgKey = "continueYaml";
      function setMode(mode) {
        filterMode = mode;
        document.getElementById("btnAll").classList.toggle("active", mode === "all");
        document.getElementById("btnCode").classList.toggle("active", mode === "coding");
        filterModels();
      }
      function filterModels() {
        const q = (document.getElementById("modelSearch").value || "").toLowerCase().trim();
        for (const tr of document.querySelectorAll("#modelsTable tbody tr")) {
          const matchMode = filterMode === "all" || tr.dataset.coding === "1";
          const matchQ = !q || tr.dataset.search.includes(q);
          tr.style.display = matchMode && matchQ ? "" : "none";
        }
      }
      function showCfg(key) {
        const map = { continue: "continueYaml", cline: "clineJson", cursor: "cursorJson", opencode: "opencodeJson" };
        currentCfgKey = map[key] || "continueYaml";
        document.getElementById("cfgBox").textContent = CFGS[currentCfgKey];
        for (const k of ["continue", "cline", "cursor", "opencode"]) {
          document.getElementById("tab-" + k).classList.toggle("active", k === key);
        }
      }
      function copyCurrentCfg(btn) { copyText(CFGS[currentCfgKey], btn); }
    </script>`;

  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "Dataset",
    name: SITE.name,
    description: "Live auto-updated directory of free AI coding models and OpenAI-compatible free LLM API tiers.",
    url: `${SITE.baseUrl}/`,
    dateModified: updatedAt,
    distribution: [
      { "@type": "DataDownload", encodingFormat: "application/json", contentUrl: `${SITE.baseUrl}/api/models.json` },
      { "@type": "DataDownload", encodingFormat: "application/json", contentUrl: `${SITE.baseUrl}/api/providers.json` },
    ],
  };

  return renderLayout({
    title: "Free AI Models & Coding API Limits Tracker — OpenRouter, Gemini, Groq, NVIDIA NIM (Live)",
    description: "Live tracker of $0 OpenRouter :free coding models (up to 1M context) and 7 free OpenAI-compatible LLM APIs with latency probes, JSON API, and ready Cursor/Cline/Continue configs.",
    canonicalPath: "/",
    jsonLd,
    bodyHtml,
    rootPrefix: "./",
  });
}

function renderProviderPage(provider, topCoding, updatedAt) {
  const modelsList = provider.id === "openrouter" && topCoding.length > 0
    ? topCoding.slice(0, 6).map((m) => m.id).concat(["openrouter/free"])
    : provider.recommendedModels;

  const snippet = `curl ${provider.baseUrl.replace(/\/$/, "")}/chat/completions \\
  -H "Authorization: Bearer $${provider.envVar}" \\
  -H "Content-Type: application/json" \\
  -d '{
    "model": "${modelsList[0]}",
    "messages": [{"role": "user", "content": "Write a Python binary search"}]
  }'`;

  const st = provider.probe?.status || "unknown";
  const lat = provider.probe?.latencyMs ? `${provider.probe.latencyMs}ms` : "—";

  const bodyHtml = `
    <header class="hero">
      <span class="pill">Provider Status: ${esc(st.toUpperCase())} (${esc(lat)}) • Updated ${esc(updatedAt.slice(0, 10))}</span>
      <h1>${esc(provider.seoTitle)}</h1>
      <p class="lead">${esc(provider.freeTierSummary)}</p>
    </header>

    <section class="grid">
      <div class="card">
        <h3>Connection Details</h3>
        <p><strong>Base URL:</strong> <code class="mid">${esc(provider.baseUrl)}</code></p>
        <p><strong>Env Variable:</strong> <code class="mid">${esc(provider.envVar)}</code></p>
        <p><strong>Best For:</strong> ${esc(provider.bestFor)}</p>
        <div class="card-foot">
          <a class="btn green" href="${esc(provider.keysUrl)}" target="_blank" rel="noopener">Get Free API Key ↗</a>
        </div>
      </div>
      <div class="card">
        <h3>Recommended Free Models</h3>
        <ul style="margin:0;padding-left:18px;color:var(--text)">
          ${modelsList.map((m) => `<li style="margin:6px 0"><code class="mid">${esc(m)}</code></li>`).join("")}
        </ul>
        <p style="font-size:13px"><strong style="color:#fcd34d">Limits & Caveats:</strong> ${esc(provider.caveats)}</p>
      </div>
    </section>

    <section>
      <div class="section-head">
        <h2>Quick Test (OpenAI-Compatible curl)</h2>
        <button class="btn primary" onclick="copyText(${JSON.stringify(snippet)}, this)">Copy curl</button>
      </div>
      <pre>${esc(snippet)}</pre>
    </section>

    ${renderProStrip()}`;

  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: [
      {
        "@type": "Question",
        name: `Is ${provider.name} free to use via API?`,
        acceptedAnswer: { "@type": "Answer", text: `${provider.freeTierSummary} ${provider.caveats}` },
      },
      {
        "@type": "Question",
        name: `What is the OpenAI-compatible Base URL for ${provider.name}?`,
        acceptedAnswer: { "@type": "Answer", text: `Use ${provider.baseUrl} with your ${provider.envVar}.` },
      },
    ],
  };

  return renderLayout({
    title: `${provider.seoTitle} | FreeAI Radar`,
    description: provider.seoDescription,
    canonicalPath: `/providers/${provider.slug}/`,
    jsonLd,
    bodyHtml,
    rootPrefix: "../../",
  });
}

function renderGuidePage(guide, topCoding, configs, updatedAt) {
  const cfgMap = {
    "cursor-free-models": configs.cursorJson,
    "cline-roo-free-models": configs.clineJson,
    "continue-dev-free-config": configs.continueYaml,
    "opencode-free-models": configs.opencodeJson,
  };
  const snippet = cfgMap[guide.slug] || configs.cursorJson;

  const bodyHtml = `
    <header class="hero">
      <span class="pill">Editor Setup Guide • Updated ${esc(updatedAt.slice(0, 10))}</span>
      <h1>${esc(guide.seoTitle)}</h1>
      <p class="lead">${esc(guide.intro)}</p>
    </header>

    <section class="card">
      <h3>Step-by-Step Setup</h3>
      <ol style="margin:0;padding-left:20px;color:var(--text)">
        ${guide.steps.map((s) => `<li style="margin:8px 0">${esc(s)}</li>`).join("")}
      </ol>
    </section>

    <section>
      <div class="section-head">
        <h2>Auto-Updated Configuration for ${esc(guide.tool)}</h2>
        <button class="btn green" onclick="copyText(${JSON.stringify(snippet)}, this)">Copy Config</button>
      </div>
      <pre>${esc(snippet)}</pre>
    </section>

    <section>
      <div class="section-head"><h2>Top Live Free Coding Models Right Now</h2></div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Model ID</th><th>Context</th><th>Modality</th><th>Copy</th></tr></thead>
          <tbody>
            ${topCoding
              .slice(0, 6)
              .map(
                (m) => `<tr>
                  <td><code class="mid">${esc(m.id)}</code></td>
                  <td><strong>${esc(fmtCtx(m.context_length))}</strong></td>
                  <td>${esc(m.modality)}</td>
                  <td><button class="btn" onclick="copyText('${esc(m.id)}', this)">Copy</button></td>
                </tr>`
              )
              .join("\n")}
          </tbody>
        </table>
      </div>
    </section>

    ${renderProStrip()}`;

  return renderLayout({
    title: `${guide.seoTitle} | FreeAI Radar`,
    description: guide.seoDescription,
    canonicalPath: `/guides/${guide.slug}/`,
    jsonLd: {
      "@context": "https://schema.org",
      "@type": "HowTo",
      name: guide.seoTitle,
      description: guide.seoDescription,
      step: guide.steps.map((text, idx) => ({ "@type": "HowToStep", position: idx + 1, text })),
    },
    bodyHtml,
    rootPrefix: "../../",
  });
}

function writeFile(relPath, content) {
  const full = path.join(DOCS_DIR, relPath);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, content, "utf8");
}

export async function buildSite({ offline = false } = {}) {
  const updatedAt = new Date().toISOString();
  const dateLabel = updatedAt.slice(0, 16).replace("T", " ");

  let models = FALLBACK_MODELS;
  if (!offline) {
    try {
      const live = await fetchOpenRouterFree();
      if (live.length > 0) models = live;
    } catch (err) {
      console.warn(`OpenRouter fetch failed (${err.message}); using fallback models.`);
    }
  }

  const topCoding = models.filter((m) => m.is_coding_focus && !m.id.startsWith("~"));
  const codingList = topCoding.length > 0 ? topCoding : models;

  const providers = await Promise.all(
    PROVIDERS.map(async (p) => ({
      ...p,
      probe: offline ? { status: "online", httpCode: 200, latencyMs: 120 } : await probeUrl(p.probeUrl),
    }))
  );

  const configs = buildEditorConfigs(codingList);

  // Write static JSON APIs
  writeFile(
    "api/models.json",
    JSON.stringify(
      {
        updated_at: updatedAt,
        source: "https://openrouter.ai/api/v1/models",
        total: models.length,
        coding_total: codingList.length,
        models,
      },
      null,
      2
    ) + "\n"
  );

  writeFile(
    "api/providers.json",
    JSON.stringify({ updated_at: updatedAt, total: providers.length, providers }, null, 2) + "\n"
  );

  // Home page
  writeFile("index.html", renderHomePage({ models, providers, configs, updatedAt, dateLabel }));

  // 7 Provider SEO pages
  const urls = [`${SITE.baseUrl}/`];
  for (const prov of providers) {
    writeFile(`providers/${prov.slug}/index.html`, renderProviderPage(prov, codingList, updatedAt));
    urls.push(`${SITE.baseUrl}/providers/${prov.slug}/`);
  }

  // 4 Editor Guide SEO pages
  for (const guide of TOOL_GUIDES) {
    writeFile(`guides/${guide.slug}/index.html`, renderGuidePage(guide, codingList, configs, updatedAt));
    urls.push(`${SITE.baseUrl}/guides/${guide.slug}/`);
  }

  // SEO & AI discovery metadata
  const sitemap = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...urls.map((u) => `  <url><loc>${esc(u)}</loc><lastmod>${updatedAt.slice(0, 10)}</lastmod><changefreq>daily</changefreq></url>`),
    "</urlset>",
  ].join("\n") + "\n";

  writeFile("sitemap.xml", sitemap);
  writeFile("robots.txt", `User-agent: *\nAllow: /\nSitemap: ${SITE.baseUrl}/sitemap.xml\n`);
  writeFile(".nojekyll", "");

  const llmsTxt = [
    `# ${SITE.name}`,
    "",
    `Live auto-updated directory of $0 free AI coding models and OpenAI-compatible free LLM API limits.`,
    `- Home: ${SITE.baseUrl}/`,
    `- Live Models JSON: ${SITE.baseUrl}/api/models.json`,
    `- Live Providers JSON: ${SITE.baseUrl}/api/providers.json`,
    "",
    "## Provider Pages",
    ...providers.map((p) => `- ${p.name}: ${SITE.baseUrl}/providers/${p.slug}/`),
    "",
    "## Editor Setup Guides",
    ...TOOL_GUIDES.map((g) => `- ${g.tool}: ${SITE.baseUrl}/guides/${g.slug}/`),
    "",
  ].join("\n");
  writeFile("llms.txt", llmsTxt);

  return {
    updatedAt,
    modelsCount: models.length,
    codingCount: codingList.length,
    providersOnline: providers.filter((p) => p.probe.status === "online").length,
    pagesGenerated: urls.length,
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const offline = process.argv.includes("--offline");
  const summary = await buildSite({ offline });
  console.log(JSON.stringify(summary, null, 2));
}
