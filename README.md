# Training Timer: an in-chat timer for Claude and ChatGPT

This is an MCP App, which is an MCP server whose tool shows an interactive widget inside the chat.
MCP Apps is the shared standard that both **Claude** and **ChatGPT** support, so you build it once and it works in both.

Ask the assistant something like:

- "Start a 10 minute timer for the reconciliation exercise"
- "Run a workshop timer: 5 min intro, 20 min hands-on, 10 min Q&A"
- "Give me 6 rounds of 45s work / 15s rest"
- "Start a stopwatch"

The assistant calls the `start_timer` tool and a timer appears in the conversation, with these controls:
Start/Pause, Skip, Reset and sound on/off. It also shows a progress ring and the agenda list.
The timer quietly tells the assistant when each step changes and when it finishes.
When it's done, a **"Tell the assistant I'm done"** button posts a message so the session can continue.

## Files

| File | What it is |
|---|---|
| `server.mjs` | MCP server: the `start_timer` tool plus the `ui://training-timer/timer.html` widget resource |
| `view/timer.html` | The timer UI. The MCP Apps client library is inlined at startup, so it needs no network access |

## Run it

```bash
npm install
npm start                # HTTP:  http://localhost:3000/mcp
#  open http://localhost:3000/preview to see the widget in a browser (demo agenda)
npm run stdio            # stdio: for local desktop clients
```

## Connect it to Claude

**Claude Desktop (local, quickest to try).** Add this to `claude_desktop_config.json`, then restart Claude Desktop:

```json
{
  "mcpServers": {
    "training-timer": {
      "command": "node",
      "args": ["/absolute/path/to/training-timer/server.mjs", "--stdio"]
    }
  }
}
```

**claude.ai / Claude apps (remote).** The server has to be reachable on a public HTTPS URL (see *Deploy* below).
Then go to **Settings → Connectors → Add custom connector** and paste `https://YOUR-HOST/mcp`.
On Team or Enterprise plans, an org owner may need to add the connector.

## Connect it to ChatGPT

ChatGPT also needs a public HTTPS URL. In ChatGPT, turn on **Developer mode**
(Settings → Apps & Connectors → Advanced settings). Then create an app/connector that points at `https://YOUR-HOST/mcp`.
To list it publicly in ChatGPT's app directory, you have to submit it to OpenAI for review.

## Deploy on Render (recommended)

This repository includes a `render.yaml` Blueprint, so the setup is already written.

1. Sign in at https://dashboard.render.com, using **Sign in with GitHub** if you can.
2. Click **New + → Blueprint** and connect the `Training-timer` repository. If you don't see it, use *Configure GitHub* to give Render access to it.
3. Click **Apply**. Render installs and starts the server, which takes a couple of minutes.
4. Copy your service URL, for example `https://training-timer-xxxx.onrender.com`, and check that `/healthz` shows `{"ok":true}`.
5. Your MCP address is that URL plus `/mcp`. Add it in Claude (Settings → Connectors → Add custom connector) and in ChatGPT (Developer mode → create app).

The server recognises Render automatically, so you don't need to set any variables.
Every push to `main` redeploys the server.
On the **free** plan, the service goes to sleep after about 15 minutes with no use.
The first timer after that can take up to a minute to appear.
For training sessions, change `plan: free` to `plan: starter` in `render.yaml` so it stays awake.
If you use a custom domain, add it as an `ALLOWED_HOSTS` environment variable.

## Deploy elsewhere

Any Node 20+ host works (Railway, Fly.io, a VM, etc.):

```bash
HOST=0.0.0.0 PORT=3000 ALLOWED_HOSTS=timer.yourdomain.com npm start
```

To test quickly from your laptop, use a tunnel (for example `cloudflared tunnel --url http://localhost:3000` or `ngrok http 3000`).
Run the server with `HOST=0.0.0.0` and add the tunnel's hostname to `ALLOWED_HOSTS`.

The server is stateless and has no authentication, which is fine for a timer because it stores no data.
If you need to know who is using it, add OAuth with the SDK's `requireBearerAuth` helper (see `@modelcontextprotocol/express`).

## Ideas to extend

- Preset sessions for your courses (e.g. a `start_course_session` tool that loads a stored agenda)
- A timed quiz: show a question and lock answers when time runs out (`app.callServerTool`)
- Log completed sessions to a spreadsheet or LMS
