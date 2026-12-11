# Setup guide

Everything from a blank machine to a working agent. About five minutes.

Screenshots for each step are on the live setup page:
<https://ramneekandravipalbains07-coder.github.io/gangstars-bot/setup.html>

---

## 1. Install Node.js 18 or newer

Check what you have:

```bash
node -v
```

If the version is below 18, or the command is missing, install the LTS build from
<https://nodejs.org/en/download>. Close the terminal, open a new one, and run `node -v` again.

## 2. Clone and run

```bash
git clone https://github.com/ramneekandravipalbains07-coder/gangstars-bot.git
cd gangstars-bot
node agent.mjs
```

You should see:

```
gangstars  -  apna agent, apni key, zero bill
open      http://localhost:7777
workspace ./workspace
model     llama-3.3-70b-versatile  (https://api.groq.com/openai/v1)
no API key yet - open Settings in the page and paste one.
```

Open <http://localhost:7777> in your browser.

Port 7777 taken? Run `PORT=8080 node agent.mjs` (PowerShell: `$env:PORT=8080; node agent.mjs`).

## 3. Get a free API key

Pick one. All three work, all three have a free tier.

| Provider | Get a key | Free tier |
|---|---|---|
| OpenRouter | <https://openrouter.ai/keys> | Models with a `:free` suffix cost nothing, with rate limits. Example: `meta-llama/llama-3.3-70b-instruct:free` |
| Groq | <https://console.groq.com/keys> | Free tier, very fast. Example: `llama-3.3-70b-versatile` |
| Google Gemini | <https://aistudio.google.com/apikey> | Free tier. Example: `gemini-2.5-flash`. Choose provider "Google Gemini" |
| Ollama (local) | <https://ollama.com/download> | No key, no bill. Base URL `http://localhost:11434/v1` |

Model names change. Use the exact id your provider lists today; a stale name returns a 404.

## 4. Paste the key in Settings

In the app, open **Settings** (bottom of the sidebar, or the model chip at the top). Choose the
provider, then use a preset button (Groq, OpenRouter, NVIDIA NIM, Gemini, Anthropic, Ollama) to fill
the base URL and model, paste the key, and hit **Save**.

The key is written to `config.json` next to `agent.mjs`, which is gitignored. Nothing leaves your
machine except the request to the provider you chose.

## 5. Pick a bot and give it a first task

The sidebar lists 13 bots. Each has its own system prompt and its own tool permissions:

| Bot | Does | Tools |
|---|---|---|
| Coder | writes and fixes code | files, shell, web |
| Researcher | reads pages, answers with sources | files, web |
| Writer | drafts prose | files |
| Editor | tightens an existing draft | files |
| Planner | turns a goal into ordered steps | files |
| Trader | market notes, never places orders | files, web |
| Analyst | reads data files, computes numbers | files, shell |
| Scout | finds options with real links | files, web |
| Designer | HTML/CSS and layout | files |
| Teacher | explains things simply | files, web |
| Fixer | debugs broken things | files, shell, web |
| Scheduler | time blocks and reminders | files |
| Critic | finds what is wrong | files (read only) |

Click a bot to start a new chat with it. Give it something that needs a tool:

```
workspace me kya hai? ek notes.md banao jisme aaj ka plan ho
```

The agent calls `list_dir`, then `write_file`. Both show up as rows in the chat; click a row to see
the output.

You can add your own bots by editing `bots.json` (id, name, role, blurb, icon, tools, systemPrompt)
and restarting the server.

## 6. Troubleshooting

| Symptom | Fix |
|---|---|
| `401` / unauthorized | Key is wrong or expired. Paste it again in Settings. |
| `404` model not found | The model id does not match the provider's current name. Copy it from the provider dashboard. |
| The model never calls a tool | Small or very cheap models often skip tools. Try a larger model. |
| Shell tool refuses | Tick "Shell commands allow karo" in Settings, and check the bot allows shell. |
| Port 7777 busy | `PORT=8080 node agent.mjs` |
| `Blocked: ... outside the workspace` | File tools only reach inside `workspace/`. Move the file there. |
| Nothing happens on send | Open the browser console, or check the terminal running `node agent.mjs` for the error. |

## What this does not do

No sandbox: tools run with your user permissions. No auth: keep it on localhost. No vector memory:
chats are JSON files in `workspace/.sessions/`. No booking or payments.
