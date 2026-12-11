# Gangstars Bot

A tiny self-hosted AI agent for your own computer. Chat UI, a real tool loop (files, shell, web),
and **your** model API key. One Node file, zero dependencies, no subscription.

```
git clone https://github.com/ramneekandravipalbains07-coder/gangstars-bot.git
cd gangstars-bot
node agent.mjs
```

Open <http://localhost:7777>, click **Settings**, pick a provider, paste your key. Done.

Requires Node 18 or newer. There is nothing to `npm install`.

---

## What it does

Thirteen bots ship with it - Coder, Researcher, Writer, Editor, Planner, Trader, Analyst, Scout,
Designer, Teacher, Fixer, Scheduler, Critic. Each has its own system prompt and tool permissions,
listed in `bots.json` (edit it to add your own).


| | |
|---|---|
| **Chat** | Sidebar with your past chats, streaming replies, tool steps shown as collapsible rows. |
| **Files** | `list_dir`, `read_file`, `write_file` - all locked inside the `workspace/` folder. |
| **Shell** | `run_shell` runs bash inside `workspace/`, 60 second timeout, can be turned off in Settings. |
| **Web** | `fetch_url` fetches a page and converts HTML to readable text. |
| **History** | Each chat is saved in `workspace/.sessions/`, so a restart doesn't lose it. |

## Setup

Step by step, with screenshots: [GUIDE.md](GUIDE.md) or the live page
<https://ramneekandravipalbains07-coder.github.io/gangstars-bot/setup.html>.

## Providers

Settings has a provider dropdown, a base URL, a model and a key. Nothing else to configure.

| Provider | Base URL | Notes |
|---|---|---|
| OpenRouter | `https://openrouter.ai/api/v1` | Has `:free` models, so a real bill of zero is possible. |
| Groq | `https://api.groq.com/openai/v1` | Free tier with rate limits. Fast. |
| NVIDIA NIM | `https://integrate.api.nvidia.com/v1` | Free developer credits. |
| Ollama (local) | `http://localhost:11434/v1` | No key needed, runs on your machine. |
| LM Studio (local) | `http://localhost:1234/v1` | No key needed. |
| Google Gemini | `https://generativelanguage.googleapis.com/v1beta` | Uses Gemini's own API shape, not the OpenAI one. |
| Anthropic | `https://api.anthropic.com/v1` | Uses `/v1/messages` with tool use. |
| Local CLI | - | Runs a CLI you already have, e.g. `claude -p {prompt}` or `codex exec {prompt}`. |

The model name matters: use the exact id your provider lists today. Model names change often, and a
wrong name returns a 404 from the provider. Tool calling must be supported by the model you pick;
small models often skip tools or call them with bad arguments.

## Configuration

Settings writes `config.json` next to `agent.mjs`. That file is gitignored. You can also edit it by hand:

```json
{
  "provider": "openai",
  "baseUrl": "https://api.groq.com/openai/v1",
  "model": "llama-3.3-70b-versatile",
  "apiKey": "your-key",
  "cliCommand": "claude -p {prompt}",
  "allowShell": true
}
```

Environment variables override nothing at runtime once the file exists, but they work for a first run:

```bash
GANGSTARS_PROVIDER=openai GANGSTARS_BASE_URL=https://api.groq.com/openai/v1 \
GANGSTARS_MODEL=llama-3.3-70b-versatile GANGSTARS_API_KEY=xxx PORT=7777 node agent.mjs
```

`PORT` changes the port (default `7777`). `HOST` changes the bind address (default `127.0.0.1`, local
only). Only set `HOST` if you understand that there is no auth.

## Workspace

Everything the agent touches lives in `workspace/`, created on first run next to `agent.mjs`.
Paths are resolved inside that folder; `../` tricks are rejected.

Chats live in `workspace/.sessions/`. Delete a file there to forget one chat, or delete the folder to wipe everything.

## Honest limits

- **No sandbox.** The file tools and (when enabled) the shell run with your user's permissions. An
  agent with shell access can do anything you can do.
- **Shell is off by default.** Two switches must both be on: `allowShell` in Settings, and
  `"allowShell": true` on that bot in `bots.json`. Coder, Fixer and Analyst ship with it; the rest do not.
- **Localhost only.** The server binds to `127.0.0.1`. There is no login and no auth. `HOST=0.0.0.0`
  exists for people who really want LAN access, and it prints a warning, but don't do it on a network
  you don't control.
- **You pay your provider, not us.** Gangstars Bot has no billing, no proxy, no account. Free tiers exist,
  and local models cost nothing, but the rate limits are the provider's.
- **Small memory.** One conversation, saved to a JSON file. No vector store, no RAG, no multi-user.
- **CLI mode has no tool loop.** The CLI does its own work; Gangstars Bot just sends the prompt and shows the output.
- **It can be wrong.** The model decides which tool to call. Read what it did before you trust the result.

## Files

```
agent.mjs      the whole backend: HTTP server, providers, tools, agent loop
ui.html        the chat UI (one file, no build step)
index.html     the landing page served by GitHub Pages (screenshot inlined)
setup.html     the setup page with screenshots
bots.json      the 13 bot definitions: prompt, tools, icon
GUIDE.md       step by step setup guide
config.example.json
```

## License

MIT. See [LICENSE](LICENSE).
