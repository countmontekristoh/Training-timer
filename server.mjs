// Training Timer: an MCP App that shows an interactive timer inside the chat.
// Works in any host that supports MCP Apps (Claude, ChatGPT, VS Code, Goose...).
//
//   npm start            -> Streamable HTTP on http://localhost:3000/mcp
//   node server.mjs --stdio  -> stdio (for Claude Desktop / local clients)

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { z } from "zod";
import { McpServer } from "@modelcontextprotocol/server";
import {
  registerAppTool,
  registerAppResource,
  RESOURCE_MIME_TYPE,
} from "@modelcontextprotocol/ext-apps/server";

const here = path.dirname(fileURLToPath(import.meta.url));
const VIEW_URI = "ui://training-timer/timer.html";

// ---------------------------------------------------------------------------
// Build the single-file view: inline the MCP Apps client bundle into the HTML
// so the widget needs no network access (hosts sandbox it with a strict CSP).
// ---------------------------------------------------------------------------
function buildViewHtml() {
  const bundlePath = path.join(
    here,
    "node_modules/@modelcontextprotocol/ext-apps/dist/src/app-with-deps.js",
  );
  let bundle = readFileSync(bundlePath, "utf8");
  // The bundle is an ES module ending in `export{a as B, ...};`. Turn that
  // export list into a local object so we can use it from an inline script.
  const m = bundle.match(/export\s*\{([^}]*)\};?\s*$/);
  if (!m) throw new Error("Unexpected ext-apps bundle format");
  const mapping = m[1]
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => {
      const [local, exported] = s.split(/\s+as\s+/);
      return `${JSON.stringify(exported ?? local)}:${local}`;
    })
    .join(",");
  bundle =
    bundle.slice(0, m.index) + `\nwindow.McpApps={${mapping}};\n`;

  const template = readFileSync(path.join(here, "view/timer.html"), "utf8");
  // Escape any "</script" in the bundle so it can't close the tag early.
  const safeBundle = bundle.replace(/<\/script/gi, "<\\/script");
  return template.replace("/*__MCP_APPS_BUNDLE__*/", () => safeBundle);
}
const VIEW_HTML = buildViewHtml();

// ---------------------------------------------------------------------------
// Turn whatever the model asked for into an ordered list of timer steps.
// ---------------------------------------------------------------------------
function buildPlan(args) {
  const steps = [];
  if (args.steps?.length) {
    for (const s of args.steps) steps.push({ name: s.name, seconds: s.seconds });
  } else if (args.mode === "intervals") {
    const rounds = args.rounds ?? 5;
    const work = args.work_seconds ?? 30;
    const rest = args.rest_seconds ?? 15;
    for (let i = 1; i <= rounds; i++) {
      steps.push({ name: `Work · round ${i}/${rounds}`, seconds: work, kind: "work" });
      if (i < rounds && rest > 0)
        steps.push({ name: `Rest · round ${i}/${rounds}`, seconds: rest, kind: "rest" });
    }
  } else if (args.mode === "stopwatch") {
    // Stopwatch has no steps; the view counts up.
  } else {
    steps.push({ name: args.label ?? "Countdown", seconds: args.duration_seconds ?? 300 });
  }
  const mode = args.mode === "stopwatch" && !args.steps?.length ? "stopwatch" : "steps";
  const total = steps.reduce((a, s) => a + s.seconds, 0);
  return {
    title: args.label ?? (mode === "stopwatch" ? "Stopwatch" : "Training timer"),
    mode,
    steps,
    totalSeconds: total,
    autoStart: args.auto_start ?? false,
    sound: args.sound ?? true,
  };
}

function fmt(sec) {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return m ? (s ? `${m}m ${s}s` : `${m} min`) : `${s}s`;
}

// ---------------------------------------------------------------------------
// MCP server
// ---------------------------------------------------------------------------
function createServer() {
  const server = new McpServer({ name: "training-timer", version: "1.0.0" });

  const stepSchema = z.object({
    name: z.string().describe("What happens in this step, e.g. 'Group discussion'"),
    seconds: z.number().int().min(1).max(86400).describe("Length of the step in seconds"),
  });

  registerAppTool(
    server,
    "start_timer",
    {
      title: "Start a training timer",
      description:
        "Show an interactive timer in the chat. Use it for training sessions, exercises, " +
        "workshops, timed quizzes, breaks, presentations and workouts. Choose ONE of: " +
        "`duration_seconds` for a simple countdown; `mode: 'intervals'` with work/rest/rounds " +
        "for interval training; `steps` for a multi-part agenda (e.g. 5 min intro, 15 min " +
        "exercise, 10 min debrief); or `mode: 'stopwatch'` to count up. The user controls " +
        "start, pause, skip and reset in the widget.",
      inputSchema: z.object({
        label: z.string().max(80).optional().describe("Title shown on the timer"),
        mode: z
          .enum(["countdown", "intervals", "stopwatch"])
          .optional()
          .describe("Defaults to countdown, or to an agenda when `steps` is given"),
        duration_seconds: z.number().int().min(1).max(86400).optional()
          .describe("Countdown length in seconds (countdown mode)"),
        work_seconds: z.number().int().min(1).max(3600).optional()
          .describe("Work interval length (intervals mode, default 30)"),
        rest_seconds: z.number().int().min(0).max(3600).optional()
          .describe("Rest interval length (intervals mode, default 15)"),
        rounds: z.number().int().min(1).max(100).optional()
          .describe("Number of rounds (intervals mode, default 5)"),
        steps: z.array(stepSchema).min(1).max(50).optional()
          .describe("Ordered agenda of named steps; overrides the other timing fields"),
        auto_start: z.boolean().optional().describe("Start immediately (default false)"),
        sound: z.boolean().optional().describe("Beep at step changes and the end (default true)"),
      }),
      outputSchema: z.object({
        title: z.string(),
        mode: z.enum(["steps", "stopwatch"]),
        steps: z.array(z.object({ name: z.string(), seconds: z.number(), kind: z.string().optional() })),
        totalSeconds: z.number(),
        autoStart: z.boolean(),
        sound: z.boolean(),
      }),
      _meta: { ui: { resourceUri: VIEW_URI } },
    },
    async (args) => {
      const plan = buildPlan(args);
      const summary =
        plan.mode === "stopwatch"
          ? `Stopwatch "${plan.title}" is shown in the chat.`
          : `Timer "${plan.title}" is shown in the chat: ${plan.steps.length} step(s), ` +
            `${fmt(plan.totalSeconds)} total. ` +
            plan.steps.map((s) => `${s.name} (${fmt(s.seconds)})`).join(", ") +
            ". The user starts it with the Start button.";
      return {
        content: [{ type: "text", text: summary }],
        structuredContent: plan,
      };
    },
  );

  registerAppResource(
    server,
    "Training Timer",
    VIEW_URI,
    { description: "Interactive countdown / interval / agenda timer" },
    async () => ({
      contents: [
        {
          uri: VIEW_URI,
          mimeType: RESOURCE_MIME_TYPE,
          text: VIEW_HTML,
          _meta: { ui: { prefersBorder: true } },
        },
      ],
    }),
  );

  return server;
}

// ---------------------------------------------------------------------------
// Transports
// ---------------------------------------------------------------------------
if (process.argv.includes("--stdio")) {
  const { StdioServerTransport } = await import("@modelcontextprotocol/server/stdio");
  await createServer().connect(new StdioServerTransport());
} else {
  const { createMcpExpressApp } = await import("@modelcontextprotocol/express");
  const { NodeStreamableHTTPServerTransport } = await import("@modelcontextprotocol/node");

  const port = Number(process.env.PORT ?? 3000);
  // When deployed or tunnelled (ngrok, cloudflared...), set HOST=0.0.0.0 and
  // ALLOWED_HOSTS to your public hostname(s), comma-separated.
  // On Render this is automatic: Render sets RENDER_EXTERNAL_HOSTNAME.
  const renderHost = process.env.RENDER_EXTERNAL_HOSTNAME;
  const host = process.env.HOST ?? (renderHost ? "0.0.0.0" : "127.0.0.1");
  const allowedHosts = [
    ...(process.env.ALLOWED_HOSTS?.split(",") ?? []),
    ...(renderHost ? [renderHost] : []),
  ].map((h) => h.trim()).filter(Boolean);
  const app = createMcpExpressApp({ host, ...(allowedHosts.length ? { allowedHosts } : {}) });

  app.get("/", (_req, res) => res.type("text").send("Training Timer MCP server. Endpoint: /mcp"));
  app.get("/healthz", (_req, res) => res.json({ ok: true }));
  app.get("/preview", (_req, res) => res.type("html").send(VIEW_HTML));

  app.post("/mcp", async (req, res) => {
    // Stateless: one server + transport per request.
    const server = createServer();
    const transport = new NodeStreamableHTTPServerTransport({ sessionIdGenerator: undefined });
    res.on("close", () => {
      transport.close();
      server.close();
    });
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  });
  for (const m of ["get", "delete"]) {
    app[m]("/mcp", (_req, res) =>
      res.status(405).json({ jsonrpc: "2.0", error: { code: -32000, message: "Method not allowed" }, id: null }),
    );
  }

  app.listen(port, host, () => {
    console.log(`Training Timer MCP server on http://${host}:${port}/mcp`);
  });
}
