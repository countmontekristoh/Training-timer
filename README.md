# ⏱️ Training Timer

**An interactive timer that appears inside AI chats.** It works as an MCP connector for **Claude** and **ChatGPT**.

Ask the assistant *"Run a workshop timer: 5 min intro, 20 min hands-on, 5 min Q&A"* and a live, clickable timer appears in the conversation.
It's useful for training sessions, workshops, timed exercises, study sprints and interval workouts. Nobody has to leave the chat to find a timer app.

**Live server:** [training-timer.onrender.com](https://training-timer.onrender.com) · **Try the UI in your browser:** [/preview](https://training-timer.onrender.com/preview) · **Technical deep dive:** [BUILD_NOTES.md](BUILD_NOTES.md)

| Light theme | Dark theme |
|---|---|
| ![Training Timer running a workshop agenda, light theme](docs/timer-light.png) | ![Training Timer paused mid-session, dark theme](docs/timer-dark.png) |

---

## What it does

- **Four timer modes from plain English:**
  - a simple **countdown** ("10 minutes for the exercise")
  - **interval training** ("6 rounds of 45s work / 15s rest")
  - a multi-step **agenda** ("5 min intro, 20 min hands-on, 5 min Q&A")
  - a **stopwatch**
- **Full controls inside the chat:** start, pause, resume, skip to the next step, reset, and sound on/off. The spacebar toggles start/pause.
- **Clear progress display:** a progress ring, the current step, the time left overall, what's next, and an agenda checklist.
  The ring turns green during rest and red in the last 10 seconds of a step.
- **Audio cues:** beeps when a step changes and when the timer finishes. The sound is generated in the browser, so no audio files are needed.
- **Keeps the assistant informed:** the timer quietly tells the AI which step is running and when the session ends.
  When it's done, a **"Tell the assistant I'm done"** button continues the conversation, so the assistant can move on to a debrief or the next exercise.
- **Matches the chat's theme:** it follows the host's light or dark mode automatically.

## Why it's an MCP connector

The [Model Context Protocol](https://modelcontextprotocol.io) (MCP) is the open standard AI assistants use to connect to outside tools.
This project uses the **MCP Apps** extension, which lets a tool return an **interactive interface** as well as text.

MCP Apps is supported by both Claude and ChatGPT, so **one server works in both**, with no separate plugin for each platform.

## How it works

```
 You: "Run a 5/20/5 workshop timer"
        │
        ▼
 AI assistant ──calls tool──►  start_timer { steps: [...] }      (Training Timer server)
        │                         │
        │                         ├─ text summary     → for the AI to read
        │                         └─ structured plan  → for the timer screen
        ▼
 Chat app loads the timer screen  ui://training-timer/timer.html
        │  shows it in a secure sandbox (iframe)
        ▼
 Timer screen  ⇄  chat app   (messages between the two)
   • receives the plan and renders the countdown
   • sends progress updates to the AI's context
   • can post "I'm done" back into the conversation
```

1. **The tool.** `start_timer` checks its input against a schema, then converts any request (countdown, intervals, agenda, stopwatch) into one standard *plan*: named steps with durations.
2. **The UI resource.** The tool points to an HTML resource (`ui://…`). The chat app fetches it and shows it inline.
   The screen is one self-contained file: the MCP Apps client library is built into it when the server starts, so it loads no outside code.
3. **The timer.** It counts down using real clock times rather than counting ticks, so it stays accurate when the browser slows down background tabs.

## Tech stack

| Area | Technology |
|---|---|
| Runtime | **Node.js** 20+ (ES modules, no build step) |
| Protocol | **Model Context Protocol** TypeScript SDK v2 (`@modelcontextprotocol/server`, `/node`, `/express`) |
| In-chat UI | **MCP Apps** (`@modelcontextprotocol/ext-apps`) |
| Web server | **Express** with the MCP **Streamable HTTP** transport (stateless) |
| Validation | **Zod** schemas for the tool's input and output |
| Front end | Plain **HTML, CSS and JavaScript**, an SVG progress ring and the **Web Audio API**. No framework. |
| Hosting | **Render**, deployed from a `render.yaml` Blueprint with auto-deploy from GitHub |
| Testing |Tested manually during development: the MCP tool via a client script, and the timer UI in the browser preview and inside Claude. |

## Engineering highlights

- **Works on several platforms:** built on an open standard instead of a vendor-specific plugin API, so it works in Claude, ChatGPT, VS Code and other MCP clients.
- **Stateless and lightweight:** each request gets a fresh MCP server instance and nothing is stored. It restarts and scales without losing anything.
- **Secure by default:** the server checks the `Host` header to block DNS-rebinding attacks, and requests sent to unknown hostnames get a 403.
  The UI runs in the chat app's sandbox and makes no network requests.
- **Easy to deploy:** the server detects Render automatically (`RENDER_EXTERNAL_HOSTNAME`), so there are no environment variables to set.
  It also has a `/healthz` endpoint for Render's health checks.
- **Two transports from one codebase:** HTTP for remote connectors, and stdio for local desktop clients.

## Run it locally

You need **Node.js 20 or newer**.

```bash
git clone https://github.com/countmontekristoh/Training-timer.git
cd Training-timer
npm install
npm start
```

| URL | What it is |
|---|---|
| `http://localhost:3000/mcp` | The MCP endpoint |
| `http://localhost:3000/preview` | The timer UI with a demo agenda, viewable in any browser |
| `http://localhost:3000/healthz` | Health check |

**Use it with Claude Desktop (local, no hosting needed).** Add this to `claude_desktop_config.json`, then restart Claude Desktop:

```json
{
  "mcpServers": {
    "training-timer": {
      "command": "node",
      "args": ["/absolute/path/to/Training-timer/server.mjs", "--stdio"]
    }
  }
}
```

## Deployment (Render)

The app is hosted on [Render](https://render.com) as a Node web service. The setup is defined in [`render.yaml`](render.yaml):

- **Build:** `npm ci` · **Start:** `npm start` · **Health check:** `/healthz`
- **Auto-deploy:** every push to `main` redeploys. If a build or health check fails, the previous version keeps running.
- **No configuration needed:** Render's `PORT` and `RENDER_EXTERNAL_HOSTNAME` are picked up automatically.
  For a custom domain, add it as `ALLOWED_HOSTS`.

**To deploy your own copy:** fork this repository, then in Render choose **New + → Blueprint**, select the repository and click **Apply**.

> On Render's free plan the service sleeps after about 15 minutes with no traffic.
> The first request afterwards takes up to a minute while it wakes. Switch to `plan: starter` to keep it always on.

## Add it to Claude as a custom connector

1. In Claude ([claude.ai](https://claude.ai) or the desktop app), open **Settings → Connectors**.
2. Click **Add custom connector**.
3. Name it **Training Timer** and enter the URL:
   ```
   https://training-timer.onrender.com/mcp
   ```
4. Save. Then, in a chat, enable the connector from the tools menu if it isn't already on.
5. Try it: *"Start a training timer: 5 min intro, 15 min exercise, 5 min debrief."*

> Custom connectors are available on Claude's paid plans. On Team and Enterprise plans, an organization owner may need to add the connector.

**ChatGPT:** go to **Settings → Apps & Connectors → Advanced settings** and turn on **Developer mode**.
Then create an app with the same `/mcp` URL.

## Example prompts

- "Give me a 10 minute countdown for the reconciliation exercise."
- "Set up 8 rounds of 20 seconds work and 10 seconds rest."
- "Run my onboarding session: welcome 5 min, systems tour 15 min, break 10 min, quiz 10 min."
- "Start a stopwatch while I practise this presentation."

## Project structure

```
├── server.mjs         MCP server: start_timer tool, UI resource, HTTP and stdio transports
├── view/timer.html    The timer UI (HTML/CSS/JS), with the MCP Apps client inlined at startup
├── render.yaml        Render Blueprint (deployment settings)
├── docs/              Screenshots
├── BUILD_NOTES.md     Architecture, deployment and how to extend the project
└── package.json
```

## Roadmap

- Saved course agendas (e.g. "start the Excel basics session")
- Timed quizzes that lock answers when time runs out
- Logging completed sessions to a spreadsheet or LMS

For architecture details, testing and step-by-step guides to adding features, see **[BUILD_NOTES.md](BUILD_NOTES.md)**.
