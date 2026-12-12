# Build notes

These notes are for whoever maintains this project. They explain how the Training Timer works, how it is deployed, how the development environment is set up, and how to extend it.
For end-user setup (connecting to Claude or ChatGPT), see `README.md`.

---

## 1. What it is

The Training Timer is an **MCP App**: an MCP (Model Context Protocol) server whose tool comes with an interactive HTML widget.
Hosts that support the MCP Apps extension show that widget inline in the conversation. Claude, ChatGPT, VS Code and Goose all support it.
Because MCP Apps is a shared standard, one server works in both Claude and ChatGPT. There is no separate "ChatGPT plugin" or "Claude add-on" codebase.

- **Live server:** https://training-timer.onrender.com
- **MCP address (what you give to Claude and ChatGPT):** `https://training-timer.onrender.com/mcp`
- **Repository:** https://github.com/countmontekristoh/Training-timer

## 2. How it works

### Files

| File | Role |
|---|---|
| `server.mjs` | The whole server: defines the tool, builds and serves the widget, and runs the HTTP or stdio transport. Plain ES modules, so there is no build step. |
| `view/timer.html` | The widget: HTML, CSS and the timer logic in one file. It contains a `/*__MCP_APPS_BUNDLE__*/` placeholder. |
| `render.yaml` | Render Blueprint (deployment settings). |
| `package.json` | Dependencies and the `start` / `stdio` scripts. Node 20 or newer. |

### Request flow

```
User: "Run a 5/15/5 workshop timer"
  │
  ▼
Model calls tool  start_timer { steps:[…] }  ──►  server.mjs → buildPlan()
  │                                                  returns:
  │                                                  • content: text summary (the model reads this)
  │                                                  • structuredContent: the plan (the widget reads this)
  ▼
Host sees the tool's _meta.ui.resourceUri = "ui://training-timer/timer.html"
  │  → reads that resource from the server (mimeType text/html;profile=mcp-app)
  │  → renders it in a sandboxed iframe
  ▼
Widget (App class from @modelcontextprotocol/ext-apps) talks to the host via postMessage:
  ui/initialize ─► host        ◄─ ui/notifications/tool-input  (arguments)
                               ◄─ ui/notifications/tool-result (structuredContent → load(plan))
  ui/update-model-context ─►   (quietly tells the model: "Now on step 2/3…", "finished")
  ui/message ─►                ("Tell the assistant I'm done" button posts a user message)
  ui/notifications/size-changed ─► (autoResize keeps the iframe height right)
```

### The tool: `start_timer`

The input is checked with a zod schema. It takes one of these forms:

- `duration_seconds`: a simple countdown.
- `mode: "intervals"` with `work_seconds`, `rest_seconds` and `rounds`: interval training. Rest steps get `kind: "rest"` and are shown in green.
- `steps: [{name, seconds}]`: a named agenda. This overrides the other timing fields.
- `mode: "stopwatch"`: counts up.

There are also two optional settings: `label`, and `auto_start` / `sound`.

`buildPlan()` turns any of these forms into one standard plan, `{ title, mode: "steps" | "stopwatch", steps[], totalSeconds, autoStart, sound }`.
That plan is the only thing the widget needs.
The tool's `description` acts as its instructions to the model: it tells the model when and how to call the tool. Edit it carefully.

### The widget (`view/timer.html`)

- Timing is based on timestamps (`stepEndsAt = Date.now() + remaining`), not on counting ticks.
  So the timer stays accurate when the browser slows down background tabs.
- The beeps use WebAudio, so the widget needs no audio files.
- It picks up the host's light or dark theme.
- Space toggles start/pause.
- If you open the file directly in a browser (not inside an iframe), it loads a **demo plan**.
  That is what `/preview` shows.

### Why the client library is inlined

Hosts load widgets in a sandbox with a strict content security policy, so loading scripts from a CDN is unreliable.
When the server starts, `buildViewHtml()` does the following:

1. Reads `node_modules/@modelcontextprotocol/ext-apps/dist/src/app-with-deps.js`, about 530 KB.
2. Rewrites the bundle's final `export{…}` statement into `window.McpApps = {…}`, so it works in a normal inline `<script>`.
3. Escapes any `</script` and inserts the bundle at the placeholder.

As a result, the widget is one self-contained HTML file of about 515 KB, built once at startup and kept in memory.

⚠️ **This is fragile.** If an `ext-apps` update changes how its bundle ends, the server throws `Unexpected ext-apps bundle format` at startup.
Render would then fail the deploy, and the live version keeps running.
If that happens, either update the regular expression in `buildViewHtml()`, or bundle the widget with a tool such as Vite and `vite-plugin-singlefile`.

### Transports and security

- **HTTP (default):** `POST /mcp` uses the Streamable HTTP transport in **stateless** mode: a new server and transport for every request.
  `GET` and `DELETE` on `/mcp` return 405.
  The server has no sessions and stores no data, so it scales horizontally and survives restarts.
- **stdio:** `node server.mjs --stdio`, for Claude Desktop or local clients.
- **Host-header check (protects against DNS rebinding):** `createMcpExpressApp` only accepts requests whose `Host` header is in the allowed list.
  - Locally it binds to `127.0.0.1` and allows only localhost.
  - On Render it binds to `0.0.0.0` and allows `RENDER_EXTERNAL_HOSTNAME` plus anything listed in `ALLOWED_HOSTS`.
  - Requests that use any other hostname get **403**. If you add a custom domain, add it to `ALLOWED_HOSTS`, or every request to it will be refused.
- **No authentication.** That is acceptable because the tool only formats a plan and stores nothing.
  Add OAuth (`requireBearerAuth` in `@modelcontextprotocol/express`) before adding anything that reads or writes user data.

### Other routes

| Route | Purpose |
|---|---|
| `GET /` | Plain-text banner |
| `GET /healthz` | `{"ok":true}`, used by Render's health check |
| `GET /preview` | The widget in demo mode. Open it in a browser to check the UI quickly. |

### Dependency note

`@modelcontextprotocol/ext-apps` 2.x requires the **v2** MCP SDK packages: `@modelcontextprotocol/server`, `client`, `node` and `express`.
It does not work with the older single `@modelcontextprotocol/sdk` package. Keep these packages on the same major version when you upgrade.

## 3. Deployment on Render

The settings are in `render.yaml`, which Render applies as a Blueprint (New + → Blueprint → this repository):

| Setting | Value |
|---|---|
| Service | `training-timer`, web service, Node runtime, `NODE_VERSION=22` |
| Build / start | `npm ci` / `npm start` |
| Health check | `/healthz` |
| Auto-deploy | On: every push to `main` redeploys |
| Plan | `free` |

**Environment variables:** you don't need to set any.
Render provides `PORT` and `RENDER_EXTERNAL_HOSTNAME`, and `server.mjs` picks both up automatically.
`ALLOWED_HOSTS` (hostnames separated by commas) is optional and only needed for custom domains.

**Free plan behaviour:** the service sleeps after about 15 minutes with no traffic.
The first request after that waits for a cold start of up to about a minute, and the timer may appear late or the host may time out.
Before a live training session, either open `/healthz` to wake the server or change `plan: free` to `plan: starter`.

**Deploying a change:** commit and push to `main`. Render builds automatically.
If the build or the health check fails, the previous version keeps serving, so a broken push does not take the live server down.

## 4. Claude Code cloud environment ("training-timer")

This project was built in a Claude Code cloud session. The cloud workspace could not reach the Render URL at first,
because the session's network allowlist blocks hosts that aren't listed. To test the live server, we created a separate **personal** cloud environment
rather than widening the Default environment that all sessions use.

| Setting | Value |
|---|---|
| Name | `training-timer` |
| Scope | Personal (visible only to its owner) |
| Linked repository | `countmontekristoh/training-timer` |
| Network | Limited. **Extra allowed host: `training-timer.onrender.com`**, plus the usual defaults: package registries (npm etc.), GitHub, and MCP server hosts |
| Environment variables | None |
| Secrets | None |
| Setup script | None. Sessions run `npm ci` themselves. |

The Default environment was **not** changed.

To work on this project in a future cloud session, choose the **training-timer** environment and this repository when you start the session.
To reach another host, such as a custom domain or an external API for a new feature, add it to this environment's allowed hosts under the environment settings.

**Testing the live server from a cloud session.** Node's `fetch` doesn't use the workspace's HTTPS proxy unless you tell it to:

```bash
NODE_USE_ENV_PROXY=1 NODE_EXTRA_CA_CERTS=/root/.ccr/ca-bundle.crt node your-check.mjs
```

Without these variables you get `getaddrinfo ENOTFOUND`. `curl` works without them.

## 5. Developing and testing

```bash
npm install
npm start                 # http://127.0.0.1:3000/mcp  (+ /preview, /healthz)
npm run stdio             # stdio mode
```

**Checking the tools with a client.** Save this as a `.mjs` file in the project folder, so the imports resolve, and run it with Node:

```js
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
const c = new Client({ name: "check", version: "1" });
await c.connect(new StreamableHTTPClientTransport(new URL("http://127.0.0.1:3000/mcp")));
console.log((await c.listTools()).tools.map(t => t.name));
const r = await c.callTool({ name: "start_timer", arguments: { duration_seconds: 60 } });
console.log(r.content[0].text, r.structuredContent);
await c.close();
```

To check the live server instead, change the URL to `https://training-timer.onrender.com/mcp`.

**Checking the widget's host connection.**
1. Save `/preview` to a file.
2. Load it in an `<iframe>` from a small "fake host" page.
3. Have that page answer `ui/initialize` and then post `ui/notifications/tool-result` with a `structuredContent` plan.
4. Drive it with Playwright: click `#startBtn` and read `#time`, `#step` and `#meta`.

This is how version 1 was verified: the handshake, step changes, `update-model-context` messages and the end state.
Other good testing tools are the MCP Inspector, MCPJam and the `basic-host` example in the `ext-apps` repository.

The final check is always a real conversation in Claude and in ChatGPT, because hosts differ slightly in how they size and theme widgets.

## 6. Adding features

### A new option on the existing timer
1. Add the field to `inputSchema` in `start_timer`, with a clear `.describe()`. The model reads it.
2. Handle it in `buildPlan()` and add it to the plan object, and to `outputSchema` too, or the call fails validation.
3. Read it in `load(plan)` in `view/timer.html`.

### A new tool that reuses the timer widget
Register another `registerAppTool` with the same `_meta: { ui: { resourceUri: VIEW_URI } }`, and return a plan in `structuredContent`.
Example: a `start_course_session` tool that loads a stored agenda by course name (`{ course: "excel-basics" }`).
Keep course agendas in a JSON file in the repository.

### A new widget
1. Create `view/<name>.html` with the same placeholder line.
2. Make `buildViewHtml()` take a template path.
3. Register a new `ui://training-timer/<name>.html` resource with `registerAppResource`.
4. Point the new tool's `_meta.ui.resourceUri` at it.

### Widget ↔ server interaction
Inside the widget, `app.callServerTool({ name, arguments })` calls a server tool directly, without going through the model. For example, a timed quiz could fetch questions and submit answers this way.
To hide a tool like that from the model, register it with `_meta.ui.visibility: ["app"]`.

### Anything that stores data or calls other services
- Add authentication first (see *Transports and security*).
- Store secrets as Render environment variables, never in the repository.
- Remember that `/mcp` is stateless. Keep any state in a database, not in memory.
- If the widget itself needs to load something from the network (images, an API), declare it in the resource's `_meta.ui.csp`. Otherwise the host blocks it.
- Add new outside hosts to the `training-timer` cloud environment if you develop in Claude Code's cloud.

### Before pushing
1. `npm start`, then open `/preview` and check the UI.
2. Run the client check above.
3. Push to `main` and watch the Render deploy log.
4. Check `/healthz` on the live server.
5. Try one real call in Claude or ChatGPT.
