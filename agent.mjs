#!/usr/bin/env node
/**
 * Gangstars Bot - a small self-hosted AI agent. Zero dependencies, Node 18+.
 *
 *   node agent.mjs              start on http://localhost:7777
 *   PORT=8080 node agent.mjs    different port
 *
 * It talks to any OpenAI-compatible chat API (Groq, OpenRouter, Gemini, Ollama,
 * LM Studio...) using YOUR key. Nothing is sent anywhere except that provider.
 */

import http from 'node:http';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { exec, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const WORKSPACE = path.join(ROOT, 'workspace');
const CONFIG_PATH = path.join(ROOT, 'config.json');
const SESS_DIR = path.join(WORKSPACE, '.sessions');
const UI_PATH = path.join(ROOT, 'ui.html');

fs.mkdirSync(WORKSPACE, { recursive: true });

const DEFAULTS = {
  // openai = any OpenAI-compatible endpoint (OpenRouter, Groq, NVIDIA NIM, Ollama, LM Studio)
  // anthropic = Claude API, gemini = Google Gemini API, cli = a local agent CLI you already have
  provider: process.env.GANGSTARS_PROVIDER || 'openai',
  baseUrl: process.env.GANGSTARS_BASE_URL || 'https://api.groq.com/openai/v1',
  model: process.env.GANGSTARS_MODEL || 'llama-3.3-70b-versatile',
  apiKey: process.env.GANGSTARS_API_KEY || '',
  cliCommand: process.env.GANGSTARS_CLI || 'claude -p {prompt}',
  allowShell: false,  // opt-in: shell is off until the user turns it on
  maxSteps: 12,
  port: Number(process.env.PORT || 7777),
};

function loadConfig() {
  let saved = {};
  try { saved = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8')); } catch { /* first run */ }
  return { ...DEFAULTS, ...saved };
}

let cfg = loadConfig();

// Bind to loopback only unless the user explicitly asks for more.
const HOST = process.env.HOST || '127.0.0.1';
const isLoopback = (h) => h === '127.0.0.1' || h === 'localhost' || h === '::1';

// ---------------------------------------------------------------- conversation

// ---------------------------------------------------------------- bots

const BOTS_PATH = path.join(ROOT, 'bots.json');
const ALL_TOOLS = ['list_dir', 'read_file', 'write_file', 'run_shell', 'fetch_url'];

const FALLBACK_BOTS = [{
  id: 'general',
  name: 'Assistant',
  role: 'General helper',
  blurb: 'Files, shell aur web - sab kuch.',
  icon: 'pulse',
  allowShell: true,
  tools: ALL_TOOLS,
  systemPrompt: 'You are a small self-hosted AI agent running on the user\'s own computer.',
}];

let BOTS = FALLBACK_BOTS;
try {
  const data = JSON.parse(fs.readFileSync(BOTS_PATH, 'utf8'));
  if (Array.isArray(data.bots) && data.bots.length) BOTS = data.bots;
} catch { /* bots.json missing: use the fallback */ }

const getBot = (id) => BOTS.find((b) => b.id === id) || BOTS[0];

function allowedTools(bot) {
  const list = Array.isArray(bot.tools) && bot.tools.length ? bot.tools : ALL_TOOLS;
  const shellOk = cfg.allowShell === true && bot.allowShell === true;
  return list.filter((t) => t !== 'run_shell' || shellOk);
}
const toolsForBot = () => TOOLS.filter((t) => allowedTools(getBot(currentBot)).includes(t.function.name));

function botSystemPrompt(bot) {
  return [
    `You are ${bot.name}${bot.role ? ` - ${bot.role}` : ''}, a bot inside Gangstars Bot, a small self-hosted AI agent running on the user's own computer.`,
    `Your workspace folder is: ${WORKSPACE}`,
    'All file tools are locked inside that folder.',
    `You can use these tools: ${allowedTools(bot).join(', ')}.`,
    '',
    bot.systemPrompt || '',
    '',
    'Rules:',
    '- Use a tool when the task needs a real file, real command output or a real page. Do not guess what a file or page says.',
    '- Do not claim you did something unless a tool result shows it happened.',
    '- If a tool fails, say what failed in one line and try a different approach once.',
    "- Answer in the user's language (Hindi, Hinglish or English). Be brief and concrete.",
  ].join('\n');
}

fs.mkdirSync(SESS_DIR, { recursive: true });

let messages = [];
let currentId = '';
let currentBot = BOTS[0].id;

const sessionFile = (id) => path.join(SESS_DIR, `${id}.json`);
const freshId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

function listSessions() {
  const out = [];
  for (const name of fs.readdirSync(SESS_DIR)) {
    if (!name.endsWith('.json')) continue;
    try {
      const data = JSON.parse(fs.readFileSync(path.join(SESS_DIR, name), 'utf8'));
      const firstUser = (data.messages || []).find((m) => m.role === 'user');
      out.push({
        id: name.replace(/\.json$/, ''),
        title: firstUser ? String(firstUser.content).replace(/\s+/g, ' ').slice(0, 64) : 'New chat',
        botId: data.botId || BOTS[0].id,
        updatedAt: data.updatedAt || 0,
      });
    } catch { /* skip broken file */ }
  }
  return out.sort((a, b) => b.updatedAt - a.updatedAt);
}

function saveSession() {
  const id = currentId;
  const payload = JSON.stringify({ id, botId: currentBot, updatedAt: Date.now(), messages });
  fsp.writeFile(sessionFile(id), payload).catch(() => {});
}

function openSession(id, botId) {
  currentId = id || freshId();
  let loaded = null;
  try { loaded = JSON.parse(fs.readFileSync(sessionFile(currentId), 'utf8')); } catch { /* new session */ }
  const bot = getBot(botId || (loaded && loaded.botId) || currentBot);
  currentBot = bot.id;
  if (loaded && Array.isArray(loaded.messages) && loaded.messages.length) {
    messages = loaded.messages;
    const sys = messages.find((m) => m.role === 'system');
    if (sys) sys.content = botSystemPrompt(bot);
    else messages.unshift({ role: 'system', content: botSystemPrompt(bot) });
  } else {
    messages = [{ role: 'system', content: botSystemPrompt(bot) }];
  }
  saveSession();
}

openSession((listSessions()[0] || {}).id);

// ---------------------------------------------------------------- helpers

const clip = (s, n = 12000) => {
  s = String(s ?? '');
  return s.length > n ? `${s.slice(0, n)}\n\n[...cut, ${s.length - n} more characters]` : s;
};

function safePath(p) {
  const rel = String(p ?? '').replace(/^[/\\]+/, '');
  const abs = path.resolve(WORKSPACE, rel);
  if (abs !== WORKSPACE && !abs.startsWith(WORKSPACE + path.sep)) {
    throw new Error(`Blocked: "${p}" is outside the workspace folder.`);
  }
  return abs;
}

function run(cmd) {
  return new Promise((resolve) => {
    exec(cmd, { cwd: WORKSPACE, timeout: 60000, maxBuffer: 4 * 1024 * 1024, shell: '/bin/bash' },
      (err, stdout, stderr) => {
        resolve({
          ok: !err,
          code: err ? (typeof err.code === 'number' ? err.code : 1) : 0,
          stdout: String(stdout || ''),
          stderr: String(stderr || ''),
        });
      });
  });
}

function htmlToText(html) {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<\/(p|div|li|tr|h[1-6]|section|article|br)>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/[ \t\u00a0]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

// ---------------------------------------------------------------- tools

const TOOLS = [
  {
    type: 'function',
    function: {
      name: 'list_dir',
      description: 'List files and folders inside the workspace. Path is relative to the workspace root.',
      parameters: {
        type: 'object',
        properties: { path: { type: 'string', description: 'Relative folder path, default "."' } },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'read_file',
      description: 'Read a text file from the workspace. Returns up to 12000 characters.',
      parameters: {
        type: 'object',
        properties: { path: { type: 'string', description: 'Relative file path' } },
        required: ['path'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'write_file',
      description: 'Create or overwrite a text file in the workspace. Parent folders are created automatically.',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Relative file path' },
          content: { type: 'string', description: 'Full file content' },
        },
        required: ['path', 'content'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'run_shell',
      description: 'Run a bash command inside the workspace folder and return its output. 60 second timeout.',
      parameters: {
        type: 'object',
        properties: { command: { type: 'string', description: 'Command to run' } },
        required: ['command'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'fetch_url',
      description: 'Fetch a web page over http/https and return it as readable text.',
      parameters: {
        type: 'object',
        properties: { url: { type: 'string', description: 'Full URL including https://' } },
        required: ['url'],
      },
    },
  },
];

async function callTool(name, args) {
  const bot = getBot(currentBot);
  if (!allowedTools(bot).includes(name)) {
    if (name === 'run_shell') {
      return `${bot.name} does not have shell access. Shell is off by default: enable it in Settings and make sure this bot has "allowShell": true in bots.json.`;
    }
    return `${bot.name} is not allowed to use ${name}.`;
  }
  switch (name) {
    case 'list_dir': {
      const dir = safePath(args.path || '.');
      const entries = await fsp.readdir(dir, { withFileTypes: true });
      if (!entries.length) return '(empty folder)';
      const rows = await Promise.all(entries.slice(0, 300).map(async (e) => {
        const full = path.join(dir, e.name);
        if (e.isDirectory()) return `${e.name}/`;
        const st = await fsp.stat(full).catch(() => null);
        return `${e.name}  ${st ? st.size + ' bytes' : ''}`;
      }));
      return rows.join('\n');
    }

    case 'read_file': {
      const file = safePath(args.path);
      const st = await fsp.stat(file);
      if (st.size > 2 * 1024 * 1024) return `Refused: file is ${st.size} bytes, too big to read as text.`;
      return clip(await fsp.readFile(file, 'utf8'));
    }

    case 'write_file': {
      const file = safePath(args.path);
      await fsp.mkdir(path.dirname(file), { recursive: true });
      await fsp.writeFile(file, String(args.content ?? ''), 'utf8');
      const st = await fsp.stat(file);
      return `Saved ${path.relative(WORKSPACE, file)} (${st.size} bytes).`;
    }

    case 'run_shell': {
      const r = await run(String(args.command || ''));
      const out = [r.stdout && `stdout:\n${clip(r.stdout, 6000)}`, r.stderr && `stderr:\n${clip(r.stderr, 3000)}`]
        .filter(Boolean).join('\n\n');
      return `exit ${r.code}\n${out || '(no output)'}`;
    }

    case 'fetch_url': {
      const url = new URL(String(args.url || ''));
      if (!/^https?:$/.test(url.protocol)) return 'Refused: only http and https URLs.';
      const res = await fetch(url, {
        headers: { 'User-Agent': 'Mozilla/5.0 (compatible; Gangstars Bot-agent/0.1)' },
        redirect: 'follow',
        signal: AbortSignal.timeout(20000),
      });
      const type = res.headers.get('content-type') || '';
      const raw = (await res.text()).slice(0, 500000);
      const text = /html|xml/i.test(type) ? htmlToText(raw) : raw;
      return `HTTP ${res.status} (${type || 'unknown type'})\n\n${clip(text, 12000)}`;
    }

    default:
      return `Unknown tool: ${name}`;
  }
}

// ---------------------------------------------------------------- SSE reader

async function readSSE(res, onData) {
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';
    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line.startsWith('data:')) continue;
      const data = line.slice(5).trim();
      if (!data || data === '[DONE]') continue;
      let chunk;
      try { chunk = JSON.parse(data); } catch { continue; }
      onData(chunk);
    }
  }
}

// --------------------------------------------------- provider: openai-compatible

async function callOpenAI(emit, signal) {
  if (!cfg.apiKey && !/localhost|127\.0\.0\.1|0\.0\.0\.0/.test(cfg.baseUrl)) {
    throw new Error('No API key set. Open Settings and paste your key (or point the base URL at a local model).');
  }

  const res = await fetch(`${cfg.baseUrl.replace(/\/+$/, '')}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(cfg.apiKey ? { Authorization: `Bearer ${cfg.apiKey}` } : {}),
    },
    body: JSON.stringify({
      model: cfg.model,
      messages,
      stream: true,
      temperature: 0.4,
      tools: toolsForBot(),
      tool_choice: 'auto',
    }),
    signal,
  });

  if (!res.ok || !res.body) {
    const detail = await res.text().catch(() => '');
    throw new Error(`Provider returned ${res.status}. ${clip(detail, 600)}`);
  }

  let content = '';
  const calls = new Map();
  await readSSE(res, (chunk) => {
    const delta = chunk.choices?.[0]?.delta;
    if (!delta) return;
    if (delta.content) {
      content += delta.content;
      emit({ type: 'text', delta: delta.content });
    }
    for (const tc of delta.tool_calls || []) {
      const i = tc.index ?? 0;
      const cur = calls.get(i) || { id: '', name: '', arguments: '' };
      if (tc.id) cur.id = tc.id;
      if (tc.function?.name) cur.name += tc.function.name;
      if (tc.function?.arguments) cur.arguments += tc.function.arguments;
      calls.set(i, cur);
    }
  });

  const toolCalls = [...calls.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([i, c]) => ({ id: c.id || `call_${i}`, name: c.name, arguments: c.arguments || '{}' }))
    .filter((c) => c.name);

  return { content, toolCalls };
}

// ------------------------------------------------------------ provider: anthropic

function toAnthropic(history) {
  const system = history.filter((m) => m.role === 'system').map((m) => m.content).join('\n\n');
  const out = [];
  for (const m of history) {
    if (m.role === 'system') continue;
    if (m.role === 'user') {
      out.push({ role: 'user', content: [{ type: 'text', text: String(m.content) }] });
    } else if (m.role === 'assistant') {
      const blocks = [];
      if (m.content) blocks.push({ type: 'text', text: m.content });
      for (const tc of m.tool_calls || []) {
        let input = {};
        try { input = JSON.parse(tc.function.arguments || '{}'); } catch { /* empty */ }
        blocks.push({ type: 'tool_use', id: tc.id, name: tc.function.name, input });
      }
      if (blocks.length) out.push({ role: 'assistant', content: blocks });
    } else if (m.role === 'tool') {
      const block = { type: 'tool_result', tool_use_id: m.tool_call_id, content: String(m.content) };
      const last = out[out.length - 1];
      const allResults = last && last.role === 'user' && Array.isArray(last.content)
        && last.content.every((b) => b.type === 'tool_result');
      if (allResults) last.content.push(block);
      else out.push({ role: 'user', content: [block] });
    }
  }
  return { system, messages: out };
}

async function callAnthropic(emit, signal) {
  if (!cfg.apiKey) throw new Error('No Anthropic API key set. Open Settings and paste one.');
  const converted = toAnthropic(messages);

  const res = await fetch(`${cfg.baseUrl.replace(/\/+$/, '')}/messages`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': cfg.apiKey,
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify({
      model: cfg.model,
      max_tokens: 4096,
      system: converted.system,
      messages: converted.messages,
      tools: toolsForBot().map((t) => ({
        name: t.function.name,
        description: t.function.description,
        input_schema: t.function.parameters,
      })),
      stream: true,
    }),
    signal,
  });

  if (!res.ok || !res.body) {
    const detail = await res.text().catch(() => '');
    throw new Error(`Anthropic returned ${res.status}. ${clip(detail, 600)}`);
  }

  let content = '';
  const blocks = new Map();
  await readSSE(res, (evt) => {
    if (evt.type === 'content_block_start' && evt.content_block?.type === 'tool_use') {
      blocks.set(evt.index, { id: evt.content_block.id, name: evt.content_block.name, json: '' });
    } else if (evt.type === 'content_block_delta') {
      const d = evt.delta || {};
      if (d.type === 'text_delta' && d.text) {
        content += d.text;
        emit({ type: 'text', delta: d.text });
      } else if (d.type === 'input_json_delta' && blocks.has(evt.index)) {
        blocks.get(evt.index).json += d.partial_json || '';
      }
    }
  });

  const toolCalls = [...blocks.values()].map((b, i) => ({
    id: b.id || `call_${i}`, name: b.name, arguments: b.json || '{}',
  }));

  return { content, toolCalls };
}

// --------------------------------------------------------------- provider: gemini

function toGemini(history) {
  const system = history.filter((m) => m.role === 'system').map((m) => m.content).join('\n\n');
  const contents = [];
  const nameById = {};
  for (const m of history) {
    if (m.role === 'system') continue;
    if (m.role === 'user') {
      contents.push({ role: 'user', parts: [{ text: String(m.content) }] });
    } else if (m.role === 'assistant') {
      const parts = [];
      if (m.content) parts.push({ text: m.content });
      for (const tc of m.tool_calls || []) {
        nameById[tc.id] = tc.function.name;
        let args = {};
        try { args = JSON.parse(tc.function.arguments || '{}'); } catch { /* empty */ }
        parts.push({ functionCall: { name: tc.function.name, args } });
      }
      if (parts.length) contents.push({ role: 'model', parts });
    } else if (m.role === 'tool') {
      const part = {
        functionResponse: { name: nameById[m.tool_call_id] || 'tool', response: { result: String(m.content) } },
      };
      const last = contents[contents.length - 1];
      if (last && last.role === 'user' && last.parts && last.parts[0] && last.parts[0].functionResponse) {
        last.parts.push(part);
      } else {
        contents.push({ role: 'user', parts: [part] });
      }
    }
  }
  return { system, contents };
}

async function callGemini(emit, signal) {
  if (!cfg.apiKey) throw new Error('No Gemini API key set. Open Settings and paste one.');
  const converted = toGemini(messages);
  const url = `${cfg.baseUrl.replace(/\/+$/, '')}/models/${encodeURIComponent(cfg.model)}:streamGenerateContent?alt=sse`;

  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': cfg.apiKey },
    body: JSON.stringify({
      system_instruction: converted.system ? { parts: [{ text: converted.system }] } : undefined,
      contents: converted.contents,
      tools: [{ functionDeclarations: toolsForBot().map((t) => t.function) }],
    }),
    signal,
  });

  if (!res.ok || !res.body) {
    const detail = await res.text().catch(() => '');
    throw new Error(`Gemini returned ${res.status}. ${clip(detail, 600)}`);
  }

  let content = '';
  const calls = [];
  await readSSE(res, (chunk) => {
    const parts = chunk.candidates?.[0]?.content?.parts || [];
    for (const p of parts) {
      if (p.text) {
        content += p.text;
        emit({ type: 'text', delta: p.text });
      }
      if (p.functionCall) {
        calls.push({
          id: `call_${calls.length}_${Date.now()}`,
          name: p.functionCall.name,
          arguments: JSON.stringify(p.functionCall.args || {}),
        });
      }
    }
  });

  return { content, toolCalls: calls };
}

// ----------------------------------------------------------- provider: local CLI

function buildCliPrompt() {
  const system = messages.find((m) => m.role === 'system')?.content || '';
  const turns = messages
    .filter((m) => (m.role === 'user' || m.role === 'assistant') && String(m.content || '').trim())
    .map((m) => `${m.role === 'user' ? 'User' : 'Assistant'}: ${m.content}`)
    .join('\n\n');
  return `${system}\n\nConversation so far:\n\n${turns}\n\nReply to the last user message. You are working inside this folder: ${WORKSPACE}`;
}

function callCli(emit, signal) {
  return new Promise((resolve, reject) => {
    const template = (cfg.cliCommand || 'claude -p {prompt}').trim();
    const prompt = buildCliPrompt();
    const parts = template.split(/\s+/);
    const cmd = parts.shift();
    const hasSlot = parts.includes('{prompt}');
    const args = parts.map((p) => (p === '{prompt}' ? prompt : p));
    if (!hasSlot) args.push(prompt);

    const child = spawn(cmd, args, { cwd: WORKSPACE, env: process.env });
    let content = '';
    let errText = '';
    let settled = false;

    const onAbort = () => child.kill('SIGTERM');
    if (signal) signal.addEventListener('abort', onAbort, { once: true });

    child.stdout.on('data', (buf) => {
      const text = buf.toString();
      content += text;
      emit({ type: 'text', delta: text });
    });
    child.stderr.on('data', (buf) => { errText += buf.toString(); });

    child.on('error', (err) => {
      if (settled) return;
      settled = true;
      reject(new Error(`Could not start "${cmd}". Is it installed and on your PATH? (${err.message})`));
    });

    child.on('close', (code) => {
      if (settled) return;
      settled = true;
      if (signal) signal.removeEventListener('abort', onAbort);
      if (code !== 0 && !content) {
        return reject(new Error(`${cmd} exited with code ${code}. ${clip(errText, 600)}`));
      }
      resolve({ content, toolCalls: [] });
    });
  });
}

// ---------------------------------------------------------------- dispatcher

async function callModel(emit, signal) {
  switch (cfg.provider) {
    case 'anthropic': return callAnthropic(emit, signal);
    case 'gemini': return callGemini(emit, signal);
    case 'cli': return callCli(emit, signal);
    default: return callOpenAI(emit, signal);
  }
}

async function agentLoop(emit, signal) {
  const maxSteps = cfg.provider === 'cli' ? 1 : cfg.maxSteps;
  for (let step = 0; step < maxSteps; step++) {
    const { content, toolCalls } = await callModel(emit, signal);

    const assistant = { role: 'assistant', content: content || '' };
    if (toolCalls.length) {
      assistant.tool_calls = toolCalls.map((t) => ({
        id: t.id, type: 'function', function: { name: t.name, arguments: t.arguments },
      }));
    }
    messages.push(assistant);
    saveSession();

    if (!toolCalls.length) {
      emit({ type: 'done' });
      return;
    }

    for (const tc of toolCalls) {
      let args = {};
      try { args = JSON.parse(tc.arguments || '{}'); } catch { /* keep empty */ }
      emit({ type: 'tool_start', id: tc.id, name: tc.name, args });
      let result;
      try {
        result = await callTool(tc.name, args);
      } catch (err) {
        result = `Error: ${err.message}`;
      }
      emit({ type: 'tool_end', id: tc.id, name: tc.name, result: clip(result, 6000) });
      messages.push({ role: 'tool', tool_call_id: tc.id, content: String(result) });
      saveSession();
    }
  }
  emit({ type: 'text', delta: `\n\n_(stopped: hit the ${maxSteps}-step limit)_` });
  emit({ type: 'done' });
}

// ---------------------------------------------------------------- http server

function json(res, code, data) {
  const body = JSON.stringify(data);
  res.writeHead(code, { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) });
  res.end(body);
}

function readBody(req, limit = 2 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) { reject(new Error('Request too big')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);

  try {
    if (url.pathname === '/' || url.pathname === '/ui.html') {
      const html = await fsp.readFile(UI_PATH);
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      return res.end(html);
    }

    if (url.pathname === '/api/config' && req.method === 'GET') {
      return json(res, 200, {
        botId: currentBot,
        provider: cfg.provider,
        baseUrl: cfg.baseUrl,
        model: cfg.model,
        hasKey: Boolean(cfg.apiKey),
        keyHint: cfg.apiKey ? `${cfg.apiKey.slice(0, 4)}...${cfg.apiKey.slice(-4)}` : '',
        cliCommand: cfg.cliCommand,
        allowShell: Boolean(cfg.allowShell),
        workspace: WORKSPACE,
        maxSteps: cfg.maxSteps,
      });
    }

    if (url.pathname === '/api/config' && req.method === 'POST') {
      const patch = JSON.parse(await readBody(req) || '{}');
      if (typeof patch.provider === 'string' && ['openai', 'anthropic', 'gemini', 'cli'].includes(patch.provider)) {
        cfg.provider = patch.provider;
      }
      if (typeof patch.baseUrl === 'string' && patch.baseUrl.trim()) cfg.baseUrl = patch.baseUrl.trim();
      if (typeof patch.model === 'string' && patch.model.trim()) cfg.model = patch.model.trim();
      if (typeof patch.apiKey === 'string' && patch.apiKey.trim()) cfg.apiKey = patch.apiKey.trim();
      if (typeof patch.cliCommand === 'string' && patch.cliCommand.trim()) cfg.cliCommand = patch.cliCommand.trim();
      if (typeof patch.allowShell === 'boolean') cfg.allowShell = patch.allowShell;
      if (typeof patch.clearKey === 'boolean' && patch.clearKey) cfg.apiKey = '';
      const toSave = {
        provider: cfg.provider,
        baseUrl: cfg.baseUrl,
        model: cfg.model,
        apiKey: cfg.apiKey,
        cliCommand: cfg.cliCommand,
        allowShell: cfg.allowShell,
      };
      await fsp.writeFile(CONFIG_PATH, JSON.stringify(toSave, null, 2));
      return json(res, 200, { ok: true });
    }

    if (url.pathname === '/api/history' && req.method === 'GET') {
      return json(res, 200, {
        messages: messages.filter((m) => m.role === 'user' || m.role === 'assistant' || m.role === 'tool'),
      });
    }

    if (url.pathname === '/api/bots' && req.method === 'GET') {
      return json(res, 200, {
        current: currentBot,
        bots: BOTS.map((b) => ({
          id: b.id, name: b.name, role: b.role, blurb: b.blurb, icon: b.icon,
          allowShell: b.allowShell !== false, tools: allowedTools(b),
        })),
      });
    }

    if (url.pathname === '/api/sessions' && req.method === 'GET') {
      return json(res, 200, { current: currentId, botId: currentBot, sessions: listSessions() });
    }

    if (url.pathname === '/api/sessions/new' && req.method === 'POST') {
      const payload = JSON.parse(await readBody(req) || '{}');
      openSession(freshId(), payload.botId);
      return json(res, 200, { id: currentId, botId: currentBot });
    }

    if (url.pathname === '/api/sessions/select' && req.method === 'POST') {
      const payload = JSON.parse(await readBody(req) || '{}');
      const id = String(payload.id || '');
      if (!id || !fs.existsSync(sessionFile(id))) return json(res, 404, { error: 'No such session' });
      openSession(id);
      return json(res, 200, { id: currentId });
    }

    if (url.pathname === '/api/reset' && req.method === 'POST') {
      openSession(freshId());
      return json(res, 200, { ok: true, id: currentId });
    }

    if (url.pathname === '/api/chat' && req.method === 'POST') {
      const payload = JSON.parse(await readBody(req) || '{}');
      const text = String(payload.message || '').trim();
      if (!text) return json(res, 400, { error: 'Empty message' });

      res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        Connection: 'keep-alive',
      });
      const emit = (event) => {
        if (!res.writableEnded) res.write(`data: ${JSON.stringify(event)}\n\n`);
      };

      const controller = new AbortController();
      req.on('close', () => controller.abort());

      messages.push({ role: 'user', content: text });
      saveSession();

      try {
        await agentLoop(emit, controller.signal);
      } catch (err) {
        if (err.name !== 'AbortError') emit({ type: 'error', message: err.message });
        else emit({ type: 'error', message: 'Stopped.' });
      }
      res.end();
      return;
    }

    if (url.pathname === '/health') return json(res, 200, { ok: true });

    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('Not found');
  } catch (err) {
    if (!res.headersSent) json(res, 500, { error: err.message });
    else res.end();
  }
});

server.listen(cfg.port, HOST, () => {
  console.log('');
  console.log('  gangstars  -  apna agent, apni key, zero bill');
  console.log(`  open     http://${isLoopback(HOST) ? 'localhost' : HOST}:${cfg.port}`);
  console.log(`  bind     ${HOST}${isLoopback(HOST) ? '  (local only)' : '  (reachable from your network)'}`);
  console.log(`  workspace ${WORKSPACE}`);
  console.log(`  model    ${cfg.model}  (${cfg.baseUrl})`);
  console.log(`  shell    ${cfg.allowShell ? 'on (unsandboxed, runs as your user)' : 'off - enable in Settings if you need it'}`);
  if (!cfg.apiKey) console.log('  no API key yet - open Settings in the page and paste one.');
  if (!isLoopback(HOST)) {
    console.log('');
    console.log('  WARNING: bound to ' + HOST + ' - there is no login or auth, so anyone who can');
    console.log('  reach this port can use your agent and its tools. Use HOST=127.0.0.1 for local only.');
  }
  console.log('');
});
