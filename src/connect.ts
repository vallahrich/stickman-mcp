import { spawn } from "node:child_process";
import { constants, existsSync } from "node:fs";
import { access, stat } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const PACKAGE_NAME = "@vallahrich/stickman-mcp";
export const PACKAGE_VERSION = "0.5.2";
// Not on npm yet, so generated configs run the GitHub release tarball.
export const RELEASE_TARBALL_URL = `https://github.com/vallahrich/stickman-mcp/releases/download/v${PACKAGE_VERSION}/vallahrich-stickman-mcp-${PACKAGE_VERSION}.tgz`;
export const BROWSER_PACKAGE_ENTRY = "@vallahrich/stickman-mcp/browser";
export const MCP_BIN_NAME = "stickman-mcp";
export const DEFAULT_HTTP_PORT = 3847;
export const DEFAULT_SERVER_NAME = "stickman";
export const DEFAULT_ROOT_DIR = "./stickman-output";

export const MCP_CLIENT_TARGETS = Object.freeze([
  "claude-desktop", "cursor", "vscode", "copilot-cli", "windsurf", "http-client", "docker"
] as const);
export type McpClientTarget = (typeof MCP_CLIENT_TARGETS)[number];

export const MCP_TRANSPORT_MODES = Object.freeze(["stdio", "http"] as const);
export type McpTransportMode = (typeof MCP_TRANSPORT_MODES)[number];

export interface GenerateClientConfigOptions {
  target: McpClientTarget;
  transport?: McpTransportMode;
  rootDir?: string;
  command?: string;
  url?: string;
  port?: number;
  authTokenEnv?: string;
  serverName?: string;
}

export interface GeneratedClientConfig {
  target: McpClientTarget;
  transport: McpTransportMode;
  configPathHint: string;
  format: "json" | "yaml" | "shell" | "dockerfile";
  content: string;
  instructions: string[];
  notes: string[];
}

export const FRAMEWORK_TARGETS = Object.freeze([
  "react", "vue", "svelte", "nextjs", "vanilla", "web-component", "lottie-react", "css-sprite"
] as const);
export type FrameworkTarget = (typeof FRAMEWORK_TARGETS)[number];

export interface GenerateFrameworkEmbedOptions {
  framework: FrameworkTarget;
  specJson?: string;
  animationName?: string;
  width?: number;
  height?: number;
  autoplay?: boolean;
  loop?: boolean;
  interactive?: boolean;
}

export interface GeneratedFrameworkEmbed {
  framework: FrameworkTarget;
  filenameHint: string;
  language: string;
  code: string;
  installHint: string;
  notes: string[];
}

export interface DoctorCheck {
  id: string;
  label: string;
  status: "ok" | "warn" | "error";
  detail: string;
  remediation?: string;
}

export interface DoctorCapabilities {
  svg: boolean;
  html: boolean;
  lottie: boolean;
  spriteSheet: boolean;
  motionJson: boolean;
  gifVideo: boolean;
  mcpStdio: boolean;
  mcpHttp: boolean;
}

export interface DoctorReport {
  ok: boolean;
  nodeVersion: string;
  platform: string;
  checks: DoctorCheck[];
  capabilities: DoctorCapabilities;
}

export function isMcpClientTarget(value: unknown): value is McpClientTarget {
  return typeof value === "string" && (MCP_CLIENT_TARGETS as readonly string[]).includes(value);
}

export function isMcpTransportMode(value: unknown): value is McpTransportMode {
  return typeof value === "string" && (MCP_TRANSPORT_MODES as readonly string[]).includes(value);
}

export function isFrameworkTarget(value: unknown): value is FrameworkTarget {
  return typeof value === "string" && (FRAMEWORK_TARGETS as readonly string[]).includes(value);
}

function resolvePort(options: GenerateClientConfigOptions): number {
  if (options.port !== undefined) {
    if (!Number.isInteger(options.port) || options.port < 1 || options.port > 65535) {
      throw new RangeError(`Invalid port "${String(options.port)}". Expected an integer between 1 and 65535.`);
    }
    return options.port;
  }
  if (options.url) {
    try {
      const parsedPort = Number(new URL(options.url.trim()).port);
      if (Number.isInteger(parsedPort) && parsedPort >= 1 && parsedPort <= 65535) return parsedPort;
    } catch {
      // Non-standard URL template; fall back to default port.
    }
  }
  return DEFAULT_HTTP_PORT;
}

function resolveAuthTokenEnv(value: string | undefined): string | undefined {
  if (value === undefined) return undefined;
  const trimmed = value.trim();
  if (!trimmed) throw new TypeError("authTokenEnv must be a non-empty environment variable name.");
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(trimmed)) {
    throw new TypeError(
      `Invalid authTokenEnv "${trimmed}". Expected a valid environment variable name matching /^[A-Za-z_][A-Za-z0-9_]*$/.`
    );
  }
  return trimmed;
}

function resolveStdioLaunch(commandOption: string | undefined, rootDir: string): { command: string; args: string[] } {
  const cmd = commandOption?.trim();
  if (!cmd || cmd === "npx") return { command: "npx", args: ["-y", `--package=${RELEASE_TARBALL_URL}`, MCP_BIN_NAME, "--root", rootDir] };
  if (cmd === "node") return { command: "node", args: ["./dist/mcp.js", "--root", rootDir] };
  return { command: cmd, args: ["--root", rootDir] };
}

function deriveHealthUrl(mcpUrl: string): string {
  try {
    return `${new URL(mcpUrl).origin}/health`;
  } catch {
    return mcpUrl.replace(/\/mcp\/?$/, "/health");
  }
}

type JsonMcpClientTarget = "claude-desktop" | "cursor" | "vscode" | "copilot-cli" | "windsurf";

interface ResolvedClientContext {
  transport: McpTransportMode;
  serverName: string;
  rootDir: string;
  port: number;
  url: string;
  authTokenEnv: string | undefined;
  stdio: { command: string; args: string[] };
}

interface JsonClientDescriptor {
  containerKey?: "mcpServers" | "servers";
  configPathHint: string;
  stdioType?: "stdio" | "local";
  httpType?: "http";
  urlField?: "url" | "serverUrl";
  authStyle?: "plain" | "env";
  includeToolsAll?: boolean;
  openStep: string;
  verifyStep: (serverName: string) => string;
  notes: (ctx: ResolvedClientContext) => string[];
}

const JSON_CLIENT_DESCRIPTORS: Record<JsonMcpClientTarget, JsonClientDescriptor> = {
  "claude-desktop": {
    configPathHint:
      "~/Library/Application Support/Claude/claude_desktop_config.json (macOS) | %APPDATA%\\Claude\\claude_desktop_config.json (Windows)",
    openStep: "Open claude_desktop_config.json in Claude Desktop Settings -> Developer -> Edit Config.",
    verifyStep: () => "Restart Claude Desktop and verify Stickman MCP tools appear in the tool picker.",
    notes: ({ transport, port, rootDir, url }) => [
      "Merge the server entry into your existing mcpServers object rather than overwriting other servers.",
      "Exported artifacts are strictly confined to the directory passed to --root.",
      transport === "http"
        ? `Start the HTTP server first: ${MCP_BIN_NAME} --http --port ${port} --root ${rootDir}. For older Claude Desktop versions without native remote URL support, bridge via \`npx -y mcp-remote ${url}\`.`
        : 'For a local source checkout, set command to `node` and args to `["/abs/path/to/dist/mcp.js", "--root", "/abs/output/dir"]`.'
    ]
  },
  cursor: {
    configPathHint: ".cursor/mcp.json",
    authStyle: "env",
    openStep: "Create or update .cursor/mcp.json in your project root.",
    verifyStep: () => "Reload Cursor or open Settings -> MCP to confirm the server connects.",
    notes: ({ transport, url }) => [
      "Use .cursor/mcp.json for project-scoped config or ~/.cursor/mcp.json for global config.",
      ...(transport === "http" ? [`Ensure Stickman MCP is listening in Streamable HTTP mode at ${url}.`] : [])
    ]
  },
  vscode: {
    containerKey: "servers",
    configPathHint: ".vscode/mcp.json",
    stdioType: "stdio",
    httpType: "http",
    authStyle: "env",
    openStep: "Create or open .vscode/mcp.json in your workspace.",
    verifyStep: () => "Run the Command Palette command `MCP: List Servers` and start the server.",
    notes: ({ transport, authTokenEnv }) => [
      "VS Code uses a top-level `servers` object in .vscode/mcp.json (distinct from .mcp.json `mcpServers`).",
      "Keep write tools disabled until you have reviewed the configured --root directory.",
      ...(transport === "http" && authTokenEnv
        ? [`Set ${authTokenEnv} in your environment or replace \${env:${authTokenEnv}} with a VS Code promptString input.`]
        : [])
    ]
  },
  "copilot-cli": {
    configPathHint: "~/.copilot/mcp-config.json",
    stdioType: "local",
    httpType: "http",
    includeToolsAll: true,
    openStep: "Edit ~/.copilot/mcp-config.json (or run `/mcp add` inside Copilot CLI).",
    verifyStep: (name) => `Verify with \`copilot mcp get ${name}\` or \`/mcp show ${name}\`.`,
    notes: () => [
      "Copilot CLI user config lives at ~/.copilot/mcp-config.json; project configs can use .mcp.json or .github/mcp.json.",
      'Replace `"tools": ["*"]` with an explicit read-only tool allowlist if you want to block file exports.'
    ]
  },
  windsurf: {
    configPathHint: "~/.codeium/windsurf/mcp_config.json",
    urlField: "serverUrl",
    openStep: "Open ~/.codeium/windsurf/mcp_config.json (or Windsurf Settings -> Cascade -> MCP).",
    verifyStep: () => "Click Refresh in the Windsurf MCP panel to load Stickman tools.",
    notes: () => [
      "Windsurf uses `serverUrl` for Streamable HTTP MCP endpoints and `command`/`args` for local stdio servers."
    ]
  }
};

function buildJsonClientConfig(target: JsonMcpClientTarget, ctx: ResolvedClientContext): GeneratedClientConfig {
  const desc = JSON_CLIENT_DESCRIPTORS[target];
  const containerKey = desc.containerKey ?? "mcpServers";
  const urlField = desc.urlField ?? "url";
  const authExpr =
    ctx.authTokenEnv &&
    (desc.authStyle === "env" ? `Bearer \${env:${ctx.authTokenEnv}}` : `Bearer \${${ctx.authTokenEnv}}`);

  const serverEntry: Record<string, unknown> =
    ctx.transport === "stdio"
      ? { ...(desc.stdioType ? { type: desc.stdioType } : {}), command: ctx.stdio.command, args: ctx.stdio.args }
      : {
          ...(desc.httpType ? { type: desc.httpType } : {}),
          [urlField]: ctx.url,
          ...(authExpr ? { headers: { Authorization: authExpr } } : {})
        };
  if (desc.includeToolsAll) serverEntry.tools = ["*"];

  return {
    target,
    transport: ctx.transport,
    configPathHint: desc.configPathHint,
    format: "json",
    content: JSON.stringify({ [containerKey]: { [ctx.serverName]: serverEntry } }, null, 2),
    instructions: [
      desc.openStep,
      `Add the "${ctx.serverName}" entry under "${containerKey}".`,
      desc.verifyStep(ctx.serverName)
    ],
    notes: desc.notes(ctx)
  };
}

function buildHttpClientConfig(ctx: ResolvedClientContext): GeneratedClientConfig {
  const { transport, serverName, rootDir, port, url, authTokenEnv, stdio } = ctx;
  const isStdio = transport === "stdio";
  const transportImport = isStdio
    ? 'import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";'
    : 'import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";';
  const transportSetup = isStdio
    ? `const transport = new StdioClientTransport({ command: ${JSON.stringify(stdio.command)}, args: ${JSON.stringify(stdio.args)} });`
    : authTokenEnv
      ? `const token = process.env.${authTokenEnv};\nconst transport = new StreamableHTTPClientTransport(new URL(${JSON.stringify(url)}), {\n  requestInit: token ? { headers: { Authorization: \`Bearer \${token}\` } } : undefined\n});`
      : `const transport = new StreamableHTTPClientTransport(new URL(${JSON.stringify(url)}));`;

  const curlSection = isStdio
    ? ""
    : `\n\n# 2) curl health check\ncurl -fsS ${JSON.stringify(deriveHealthUrl(url))}\n\n# 3) curl MCP initialize check\ncurl -fsS -X POST ${JSON.stringify(url)} \\\n  -H "Content-Type: application/json" \\\n  -H "Accept: application/json, text/event-stream"${authTokenEnv ? ` \\\n  -H "Authorization: Bearer \${${authTokenEnv}}"` : ""} \\\n  -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-03-26","capabilities":{},"clientInfo":{"name":"curl-check","version":"1.0.0"}}}'`;

  const content = `${isStdio ? "// TypeScript MCP client (stdio transport)" : "# 1) TypeScript Streamable HTTP client (save as scripts/stickman-mcp-client.ts)"}
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
${transportImport}

${transportSetup}

const client = new Client({ name: "${serverName}${isStdio ? "" : "-http"}-client", version: "1.0.0" });
await client.connect(transport);
const { tools } = await client.listTools();
console.log("Tools:", tools.map((tool) => tool.name));
console.log(await client.callTool({ name: "stickman_discover", arguments: {} }));
await client.close();${curlSection}`;

  return {
    target: "http-client",
    transport,
    configPathHint: "scripts/stickman-mcp-client.ts",
    format: "shell",
    content,
    instructions: isStdio
      ? [
          "Install `@modelcontextprotocol/sdk` in your client project.",
          "Save the TypeScript snippet to scripts/stickman-mcp-client.ts.",
          "Execute it with `npx tsx scripts/stickman-mcp-client.ts`."
        ]
      : [
          `Launch Stickman MCP over HTTP on port ${port}.`,
          "Run the curl health and initialize checks to confirm endpoint connectivity.",
          "Use the TypeScript snippet with `npx tsx scripts/stickman-mcp-client.ts` to call tools programmatically."
        ],
    notes: isStdio
      ? [
          "Run with `npx tsx scripts/stickman-mcp-client.ts` after installing `@modelcontextprotocol/sdk`.",
          'Switch `transport: "http"` to generate a Streamable HTTP client + curl health/initialize snippet.'
        ]
      : [
          `Start Stickman MCP in Streamable HTTP mode: \`${MCP_BIN_NAME} --http --port ${port} --root ${rootDir}\`.`,
          "Uses `@modelcontextprotocol/sdk/client/streamableHttp.js` (`StreamableHTTPClientTransport`).",
          ...(authTokenEnv ? [`Export ${authTokenEnv} before running the TypeScript client or curl initialize request.`] : [])
        ]
  };
}

function buildDockerConfig(ctx: ResolvedClientContext): GeneratedClientConfig {
  const { transport, serverName, rootDir, port, url, authTokenEnv } = ctx;
  const containerRoot = "/data/stickman-output";
  const imageName = `${serverName}-mcp`;
  const isStdio = transport === "stdio";

  const cmdArgs = isStdio
    ? ["--root", containerRoot]
    : ["--http", "--host", "0.0.0.0", "--port", String(port), "--root", containerRoot, ...(authTokenEnv ? ["--auth-token-env", authTokenEnv] : [])];

  const dockerRunCmd = isStdio
    ? `docker run --rm -i -v "$(pwd)/stickman-output:${containerRoot}" ${imageName}`
    : `docker run --rm -p ${port}:${port}${authTokenEnv ? ` -e ${authTokenEnv}` : ""} -v "$(pwd)/stickman-output:${containerRoot}" ${imageName} --http --host 0.0.0.0 --port ${port} --root ${containerRoot}${authTokenEnv ? ` --auth-token-env ${authTokenEnv}` : ""}`;

  const httpExtras = isStdio
    ? ""
    : `${authTokenEnv ? `\nENV ${authTokenEnv}=""` : ""}\nEXPOSE ${port}\nHEALTHCHECK --interval=30s --timeout=5s --start-period=5s --retries=3 \\\n  CMD node -e "fetch('http://127.0.0.1:${port}/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"`;

  const content = `# Multi-stage Dockerfile for Stickman MCP (${isStdio ? "stdio" : "Streamable HTTP"} mode)
FROM node:22-slim AS builder
WORKDIR /app
COPY package.json package-lock.json* ./
RUN npm ci
COPY tsconfig.json ./
COPY src ./src
RUN npm run build && npm prune --omit=dev

FROM node:22-slim AS runtime
WORKDIR /app
RUN mkdir -p ${containerRoot} && chown -R node:node ${containerRoot}
COPY --from=builder /app/package.json ./package.json
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/dist ./dist
RUN ln -sf /app/dist/mcp.js /usr/local/bin/${MCP_BIN_NAME} && chmod +x /app/dist/mcp.js${httpExtras}
USER node
VOLUME ["${containerRoot}"]
ENTRYPOINT ["${MCP_BIN_NAME}"]
CMD [${cmdArgs.map((arg) => JSON.stringify(arg)).join(", ")}]

# Build & run${isStdio ? " (interactive stdio)" : ""}:
# docker build -t ${imageName} .
# ${dockerRunCmd}`;

  return {
    target: "docker",
    transport,
    configPathHint: "Dockerfile",
    format: "dockerfile",
    content,
    instructions: [
      "Save the multi-stage Dockerfile in the repository root.",
      `Build the image: \`docker build -t ${imageName} .\``,
      isStdio
        ? `Run over stdio: \`${dockerRunCmd}\``
        : authTokenEnv
          ? `Export a non-empty Bearer token in \`${authTokenEnv}\` and run the authenticated HTTP server (enforced via \`--auth-token-env ${authTokenEnv}\`): \`${dockerRunCmd}\``
          : `Run the HTTP server: \`${dockerRunCmd}\``
    ],
    notes: isStdio
      ? [
          "Pass `-i` (without `-t`) when attaching an MCP stdio client to a Docker container.",
          `Bind-mount your local output directory (${rootDir}) to ${containerRoot}.`
        ]
      : [
          `Exposes Streamable HTTP MCP endpoint at ${url} (container listens on 0.0.0.0:${port}).`,
          `Bind-mount your host export folder (${rootDir}) to ${containerRoot}.`,
          ...(authTokenEnv
            ? [
                `Container enforces Bearer auth via \`--auth-token-env ${authTokenEnv}\` (fails closed if unset or empty). Pass \`-e ${authTokenEnv}\` at runtime and configure clients with header \`Authorization: Bearer <token>\`.`
              ]
            : [])
        ]
  };
}

export function generateMcpClientConfig(options: GenerateClientConfigOptions): GeneratedClientConfig {
  if (!isMcpClientTarget(options.target)) {
    throw new TypeError(
      `Unsupported MCP client target "${String(options.target)}". Expected one of: ${MCP_CLIENT_TARGETS.join(", ")}.`
    );
  }
  if (options.transport !== undefined && !isMcpTransportMode(options.transport)) {
    throw new TypeError(
      `Unsupported MCP transport "${String(options.transport)}". Expected one of: ${MCP_TRANSPORT_MODES.join(", ")}.`
    );
  }

  const target = options.target;
  const port = resolvePort(options);
  const rootDir = options.rootDir?.trim() || DEFAULT_ROOT_DIR;
  const ctx: ResolvedClientContext = {
    transport: options.transport ?? (target === "http-client" || target === "docker" ? "http" : "stdio"),
    serverName: options.serverName?.trim() || DEFAULT_SERVER_NAME,
    rootDir,
    port,
    url: options.url?.trim() || `http://127.0.0.1:${port}/mcp`,
    authTokenEnv: resolveAuthTokenEnv(options.authTokenEnv),
    stdio: resolveStdioLaunch(options.command, rootDir)
  };

  const result =
    target === "http-client"
      ? buildHttpClientConfig(ctx)
      : target === "docker"
        ? buildDockerConfig(ctx)
        : buildJsonClientConfig(target, ctx);

  if (ctx.transport === "stdio" && ctx.authTokenEnv) {
    result.notes.push(
      `authTokenEnv (${ctx.authTokenEnv}) is ignored for local stdio transport; Bearer headers apply only to Streamable HTTP.`
    );
  }
  return result;
}

function toSlug(name: string): string {
  return (
    name.trim().replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") ||
    "stickman-scene"
  );
}

function toPascalCase(name: string): string {
  const combined = name
    .trim()
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .split(/[^a-zA-Z0-9]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join("");
  if (!combined) return "StickmanScene";
  return /^[0-9]/.test(combined) ? `Stickman${combined}` : combined;
}

function validateDimension(value: number | undefined, fallback: number, name: string): number {
  if (value === undefined) return fallback;
  if (!Number.isFinite(value) || value <= 0) throw new RangeError(`${name} must be a positive finite number.`);
  return Math.round(value);
}

function resolveSpecExpression(specJson: string | undefined, width: number, height: number): string {
  if (specJson !== undefined) {
    const trimmed = specJson.trim();
    if (!trimmed) throw new TypeError("specJson must be valid JSON when provided.");
    try {
      return JSON.stringify(JSON.parse(trimmed), null, 2);
    } catch (error) {
      throw new TypeError(`specJson is not valid JSON: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  return JSON.stringify(
    {
      version: "stickman.animation/v2",
      canvas: { width, height, fps: 30 },
      durationMs: 1400,
      actors: [
        {
          id: "host",
          x: Math.round(width / 2),
          groundY: Math.round(height * 0.82),
          scale: height < 240 ? Math.max(0.4, Number(((height * 0.65) / 160).toFixed(2))) : 1,
          facing: "right",
          actions: [{ action: "wave", startMs: 0, durationMs: 1400 }]
        }
      ]
    },
    null,
    2
  );
}

function escapeJsonForScriptTag(json: string): string {
  return json.replaceAll("<", "\\u003c").replaceAll(">", "\\u003e").replaceAll("&", "\\u0026");
}

interface ResolvedEmbedContext {
  componentName: string;
  slug: string;
  width: number;
  height: number;
  autoplay: boolean;
  loop: boolean;
  interactive: boolean;
  specLiteral: string;
  hasCustomSpec: boolean;
  playerAttrs: string;
}

type EmbedBuilderOutput = Omit<GeneratedFrameworkEmbed, "framework" | "installHint"> & { installHint?: string };

function buildLoopWatchBlock(
  targetExpr: string,
  indent: string,
  opts: { declareRaf?: boolean; guard?: string; disposedCheck?: boolean; rafVar?: string } = {}
): string {
  const raf = opts.rafVar ?? "rafId";
  const guard = opts.guard ? `if (${opts.guard}) return; ` : "";
  const restart = `${opts.disposedCheck ? "!s.disposed && " : ""}!s.playing && s.timeMs >= ${targetExpr}.durationMs && ${targetExpr}.durationMs > 0`;
  const next = opts.disposedCheck
    ? `if (!s.disposed) ${raf} = window.requestAnimationFrame(tickLoop);`
    : `${raf} = window.requestAnimationFrame(tickLoop);`;
  return `${opts.declareRaf ? `\n${indent}let ${raf} = 0;` : ""}
${indent}const tickLoop = () => { ${guard}const s = ${targetExpr}.snapshot(); if (${restart}) { ${targetExpr}.seek(0); ${targetExpr}.play(); } ${next} };
${indent}${raf} = window.requestAnimationFrame(tickLoop);`;
}

const FRAMEWORK_EMBED_BUILDERS: Record<FrameworkTarget, (ctx: ResolvedEmbedContext) => EmbedBuilderOutput> = {
  react: ({ componentName, width, height, autoplay, loop, specLiteral, playerAttrs }) => ({
    filenameHint: `${componentName}.tsx`,
    language: "tsx",
    notes: [
      `Registers and renders the <stickman-player> custom element from ${BROWSER_PACKAGE_ENTRY}.`,
      "Pass any compiled v1/v2 program or animation spec via the `spec` prop."
    ],
    code: `import { useEffect, useRef } from "react";
import { registerStickmanPlayerElement, type StickmanPlayerElement } from "${BROWSER_PACKAGE_ENTRY}";

declare global {
  namespace JSX {
    interface IntrinsicElements {
      "stickman-player": React.DetailedHTMLProps<
        React.HTMLAttributes<StickmanPlayerElement> & { autoplay?: boolean; controls?: boolean },
        StickmanPlayerElement
      >;
    }
  }
}

const DEFAULT_SPEC = ${specLiteral};
export interface ${componentName}Props { spec?: unknown; onMarker?: (detail: unknown) => void; }

export function ${componentName}({ spec = DEFAULT_SPEC, onMarker }: ${componentName}Props) {
  const playerRef = useRef<StickmanPlayerElement | null>(null);
  useEffect(() => {
    registerStickmanPlayerElement();
    const el = playerRef.current;
    if (!el) return;
    el.setProgram(spec);${autoplay ? "\n    el.play();" : ""}
    const handleMarker = (event: Event) => onMarker?.((event as CustomEvent).detail);
    el.addEventListener("stickman:marker", handleMarker);${loop ? buildLoopWatchBlock("el", "    ", { declareRaf: true }) : ""}
    return () => {${loop ? "\n      window.cancelAnimationFrame(rafId);" : ""}
      el.removeEventListener("stickman:marker", handleMarker);
      el.pause?.();
    };
  }, [spec, onMarker]);

  return <stickman-player ref={playerRef}${playerAttrs} style={{ width: "100%", maxWidth: ${width}, aspectRatio: "${width} / ${height}" }} />;
}`
  }),

  vue: ({ componentName, width, height, autoplay, loop, specLiteral, playerAttrs }) => ({
    filenameHint: `${componentName}.vue`,
    language: "vue",
    notes: [
      "Configure Vue compilerOptions.isCustomElement to treat `stickman-player` as a native custom element.",
      `Uses <stickman-player> from ${BROWSER_PACKAGE_ENTRY} with clean unmount disposal.`
    ],
    code: `<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from "vue";
import { registerStickmanPlayerElement, type StickmanPlayerElement } from "${BROWSER_PACKAGE_ENTRY}";

const props = withDefaults(defineProps<{ spec?: unknown }>(), { spec: () => (${specLiteral}) });
const emit = defineEmits<{ (event: "marker", detail: unknown): void }>();
const playerRef = ref<StickmanPlayerElement | null>(null);${loop ? "\nlet rafId = 0;" : ""}
const handleMarker = (event: Event) => emit("marker", (event as CustomEvent).detail);

onMounted(() => {
  registerStickmanPlayerElement();
  const el = playerRef.value;
  if (!el) return;
  el.setProgram(props.spec);${autoplay ? "\n  el.play();" : ""}
  el.addEventListener("stickman:marker", handleMarker);${loop ? buildLoopWatchBlock("playerRef.value", "  ", { guard: "!playerRef.value" }) : ""}
});
onBeforeUnmount(() => {${loop ? "\n  window.cancelAnimationFrame(rafId);" : ""}
  playerRef.value?.removeEventListener("stickman:marker", handleMarker);
  playerRef.value?.dispose();
});
</script>

<template>
  <stickman-player ref="playerRef"${playerAttrs} :style="{ width: '100%', maxWidth: '${width}px', aspectRatio: '${width} / ${height}' }" />
</template>`
  }),

  svelte: ({ componentName, width, height, autoplay, loop, specLiteral, playerAttrs }) => ({
    filenameHint: `${componentName}.svelte`,
    language: "svelte",
    notes: [
      "Mounts <stickman-player> inside Svelte onMount() so SvelteKit SSR remains safe.",
      "Respects prefers-reduced-motion automatically via the custom element runtime."
    ],
    code: `<script lang="ts">
  import { onMount } from "svelte";
  import { registerStickmanPlayerElement, type StickmanPlayerElement } from "${BROWSER_PACKAGE_ENTRY}";

  export let spec: unknown = ${specLiteral};
  export let onMarker: ((detail: unknown) => void) | undefined = undefined;
  let playerEl: StickmanPlayerElement | null = null;

  onMount(() => {
    registerStickmanPlayerElement();
    if (!playerEl) return;
    playerEl.setProgram(spec);${autoplay ? "\n    playerEl.play();" : ""}
    const handleMarker = (event: Event) => onMarker?.((event as CustomEvent).detail);
    playerEl.addEventListener("stickman:marker", handleMarker);${loop ? buildLoopWatchBlock("playerEl", "    ", { declareRaf: true, guard: "!playerEl" }) : ""}
    return () => {${loop ? "\n      window.cancelAnimationFrame(rafId);" : ""}
      playerEl?.removeEventListener("stickman:marker", handleMarker);
      playerEl?.dispose();
    };
  });
</script>

<stickman-player bind:this={playerEl}${playerAttrs} style="width: 100%; max-width: ${width}px; aspect-ratio: ${width} / ${height};"></stickman-player>`
  }),

  nextjs: ({ componentName, width, height, autoplay, loop, specLiteral, playerAttrs }) => ({
    filenameHint: `components/${componentName}.tsx`,
    language: "tsx",
    notes: [
      'Uses the Next.js App Router `"use client"` boundary and dynamic `import()` inside `useEffect` so SSR never touches `window` or `customElements`.',
      "Add a JSX intrinsic type declaration for `stickman-player` in your project's `types/stickman.d.ts` if needed."
    ],
    code: `"use client";

import { useEffect, useRef } from "react";
import type { StickmanPlayerElement } from "${BROWSER_PACKAGE_ENTRY}";

const DEFAULT_SPEC = ${specLiteral};
export interface ${componentName}Props { spec?: unknown; }

export default function ${componentName}({ spec = DEFAULT_SPEC }: ${componentName}Props) {
  const playerRef = useRef<StickmanPlayerElement | null>(null);
  useEffect(() => {
    let disposed = false;${loop ? "\n    let rafId = 0;" : ""}
    void import("${BROWSER_PACKAGE_ENTRY}").then(({ registerStickmanPlayerElement }) => {
      if (disposed) return;
      registerStickmanPlayerElement();
      const el = playerRef.current;
      if (!el) return;
      el.setProgram(spec);${autoplay ? "\n      el.play();" : ""}${loop ? buildLoopWatchBlock("el", "      ", { guard: "disposed || !el" }) : ""}
    });
    return () => {
      disposed = true;${loop ? "\n      window.cancelAnimationFrame(rafId);" : ""}
      playerRef.current?.pause?.();
    };
  }, [spec]);

  return (
    <div style={{ width: "100%", maxWidth: ${width}, aspectRatio: "${width} / ${height}" }}>
      <stickman-player ref={playerRef}${playerAttrs} />
    </div>
  );
}`
  }),

  vanilla: ({ componentName, slug, width, height, autoplay, loop, interactive, specLiteral }) => ({
    filenameHint: `${slug}.ts`,
    language: "ts",
    notes: [
      `Mounts the canonical SVG overlay directly via \`mountBrowserAnimation\` from ${BROWSER_PACKAGE_ENTRY}.`,
      "Explicit `{ approved: true }` host authorization and layout invalidation safeguards are preserved."
    ],
    code: `import { compileAnimation } from "${PACKAGE_NAME}";
import { mountBrowserAnimation, type MountedBrowserPlayer } from "${BROWSER_PACKAGE_ENTRY}";

const spec = ${specLiteral};

export function mount${componentName}(container: HTMLElement): { player: MountedBrowserPlayer; destroy: () => void } {
  const compiled = compileAnimation(spec);
  if (!compiled.valid || !compiled.program) {
    throw new Error(compiled.diagnostics.map((d) => \`\${d.path}: \${d.message}\`).join("; "));
  }
  const stage = document.createElement("div");
  Object.assign(stage.style, { width: "${width}px", height: "${height}px", position: "relative" });
  container.appendChild(stage);
  const player = mountBrowserAnimation(stage, compiled.program, { approved: true, positionHost: "relative" });${autoplay ? "\n  player.play();" : ""}${
    interactive
      ? `
  const toggleBtn = document.createElement("button");
  toggleBtn.type = "button";
  toggleBtn.textContent = ${autoplay ? '"Pause"' : '"Play"'};
  toggleBtn.addEventListener("click", () => {
    const s = player.snapshot();
    if (s.playing) { player.pause(); toggleBtn.textContent = "Play"; }
    else { if (s.timeMs >= player.durationMs) player.seek(0); player.play(); toggleBtn.textContent = "Pause"; }
  });
  container.appendChild(toggleBtn);`
      : ""
  }${loop ? buildLoopWatchBlock("player", "  ", { declareRaf: true, disposedCheck: true, rafVar: "loopId" }) : ""}

  return {
    player,
    destroy() {${loop ? "\n      window.cancelAnimationFrame(loopId);" : ""}
      player.dispose();
      stage.remove();${interactive ? "\n      toggleBtn.remove();" : ""}
    }
  };
}`
  }),

  "web-component": ({ slug, width, height, autoplay, loop, specLiteral, playerAttrs }) => ({
    filenameHint: `${slug}.html`,
    language: "html",
    notes: [
      `Works with any bundler or import map resolving ${BROWSER_PACKAGE_ENTRY}.`,
      "Listen for `stickman:marker` custom events on the <stickman-player> element to synchronize captions or UI."
    ],
    code: `<figure style="max-width: ${width}px; margin: 0;">
  <stickman-player id="${slug}-player"${playerAttrs} style="width: 100%; aspect-ratio: ${width} / ${height};"></stickman-player>
  <script type="application/json" id="${slug}-spec">${escapeJsonForScriptTag(specLiteral)}</script>
</figure>
<script type="module">
  import { registerStickmanPlayerElement } from "${BROWSER_PACKAGE_ENTRY}";
  registerStickmanPlayerElement();
  const player = document.getElementById("${slug}-player");
  const specEl = document.getElementById("${slug}-spec");
  if (player && specEl) {
    player.setProgram(JSON.parse(specEl.textContent || "{}"));${autoplay ? "\n    player.play();" : ""}${loop ? buildLoopWatchBlock("player", "    ", { declareRaf: true }) : ""}
  }
</script>`
  }),

  "lottie-react": ({ componentName, slug, width, height, autoplay, loop, interactive, specLiteral, hasCustomSpec }) => {
    const dataSetup = hasCustomSpec
      ? `const animationData = ${specLiteral};`
      : `import animationData from "./${slug}.lottie.json";`;
    const imports = interactive
      ? `import { useRef, useState } from "react";\nimport Lottie, { type LottieRefCurrentProps } from "lottie-react";`
      : `import Lottie from "lottie-react";`;
    const body = interactive
      ? `  const lottieRef = useRef<LottieRefCurrentProps | null>(null);
  const [playing, setPlaying] = useState(${autoplay});
  const togglePlayback = () => { playing ? lottieRef.current?.pause() : lottieRef.current?.play(); setPlaying(!playing); };
  return (
    <div style={{ width: ${width}, maxWidth: "100%" }}>
      <Lottie lottieRef={lottieRef} animationData={animationData} autoplay={${autoplay}} loop={${loop}} style={{ width: "100%", height: ${height} }} />
      <button type="button" onClick={togglePlayback}>{playing ? "Pause" : "Play"}</button>
    </div>
  );`
      : `  return <Lottie animationData={animationData} autoplay={${autoplay}} loop={${loop}} style={{ width: ${width}, maxWidth: "100%", height: ${height} }} />;`;

    return {
      filenameHint: `${componentName}Lottie.tsx`,
      language: "tsx",
      installHint: "npm install lottie-react",
      notes: [
        'Zero Stickman runtime dependency: renders a Lottie JSON asset exported by Stickman MCP (`format: "lottie"`).',
        `Export \`./${slug}.lottie.json\` via Stickman MCP export before bundling.`
      ],
      code: `${imports}\n${dataSetup}\n\nexport function ${componentName}Lottie() {\n${body}\n}`
    };
  },

  "css-sprite": ({ componentName, slug, width, height, autoplay, loop, interactive }) => {
    const timing = loop ? "steps(var(--frames)) infinite" : "steps(calc(var(--frames) - 1), end) 1";
    const endPos = loop ? `calc(-${width}px * var(--frames)) 0` : `calc(-${width}px * (var(--frames) - 1)) 0`;
    return {
      filenameHint: `${slug}-sprite.html`,
      language: "html",
      installHint: "No runtime dependencies required (pure HTML + CSS @keyframes)",
      notes: [
        `Zero-JavaScript playback backed by a horizontal SVG sprite sheet (\`./${slug}-sprite.svg\`, exported with \`format: "spritesheet-svg"\`).`,
        "Update `--frames` and animation duration to match the exported sprite sheet frame count and duration."
      ],
      code: `<style>
  .${slug}-sprite {
    --frames: 24; width: ${width}px; height: ${height}px;
    background-image: url("./${slug}-sprite.svg"); background-repeat: no-repeat;
    background-size: calc(${width}px * var(--frames)) ${height}px;
    animation: ${slug}-play 1.6s ${timing} forwards;
    animation-play-state: ${autoplay ? "running" : "paused"};
  }${interactive ? `\n  .${slug}-toggle:checked ~ .${slug}-sprite { animation-play-state: ${autoplay ? "paused" : "running"}; }` : ""}
  @keyframes ${slug}-play { from { background-position: 0 0; } to { background-position: ${endPos}; } }
  @media (prefers-reduced-motion: reduce) { .${slug}-sprite { animation: none; background-position: 0 0; } }
</style>
<div class="${slug}-wrapper">${
  interactive
    ? `\n  <input id="${slug}-toggle" class="${slug}-toggle" type="checkbox" hidden />\n  <label for="${slug}-toggle" style="display:inline-block;margin-bottom:8px;cursor:pointer;">Toggle ${componentName}</label>`
    : ""
}
  <div class="${slug}-sprite" role="img" aria-label="${componentName} animation"></div>
</div>`
    };
  }
};

export function generateFrameworkEmbed(options: GenerateFrameworkEmbedOptions): GeneratedFrameworkEmbed {
  if (!isFrameworkTarget(options.framework)) {
    throw new TypeError(
      `Unsupported framework target "${String(options.framework)}". Expected one of: ${FRAMEWORK_TARGETS.join(", ")}.`
    );
  }
  const rawName = options.animationName?.trim() || "StickmanScene";
  const width = validateDimension(options.width, 640, "width");
  const height = validateDimension(options.height, 360, "height");
  const autoplay = options.autoplay ?? true;
  const interactive = options.interactive ?? true;
  const built = FRAMEWORK_EMBED_BUILDERS[options.framework]({
    componentName: toPascalCase(rawName),
    slug: toSlug(rawName),
    width,
    height,
    autoplay,
    loop: options.loop ?? false,
    interactive,
    specLiteral: resolveSpecExpression(options.specJson, width, height),
    hasCustomSpec: Boolean(options.specJson),
    playerAttrs: `${autoplay ? " autoplay" : ""}${interactive ? " controls" : ""}`
  });
  return {
    framework: options.framework,
    installHint: `npm install ${PACKAGE_NAME}`,
    ...built
  };
}

async function checkModuleImportable(specifier: string): Promise<boolean> {
  try {
    await import(specifier);
    return true;
  } catch {
    return false;
  }
}

async function detectFfmpeg(): Promise<{ available: boolean; source?: string }> {
  try {
    const mod: unknown = await import("ffmpeg-static");
    const candidate =
      typeof mod === "string"
        ? mod
        : typeof mod === "object" && mod !== null && "default" in mod && typeof (mod as { default: unknown }).default === "string"
          ? (mod as { default: string }).default
          : undefined;
    if (candidate && existsSync(candidate)) return { available: true, source: `ffmpeg-static (${candidate})` };
  } catch {
    // Optional dependency not installed; probe system PATH next.
  }

  const systemAvailable = await new Promise<boolean>((done) => {
    let settled = false;
    const finish = (v: boolean) => { if (!settled) { settled = true; done(v); } };
    try {
      const child = spawn("ffmpeg", ["-version"], { stdio: "ignore", windowsHide: true });
      const timer = setTimeout(() => { child.kill(); finish(false); }, 3000);
      child.once("error", () => { clearTimeout(timer); finish(false); });
      child.once("close", (code) => { clearTimeout(timer); finish(code === 0); });
    } catch {
      finish(false);
    }
  });
  return systemAvailable ? { available: true, source: "system ffmpeg on PATH" } : { available: false };
}

async function checkRootDir(rootDir: string): Promise<DoctorCheck> {
  const resolvedRoot = resolve(rootDir);
  const base = { id: "root-dir", label: "Export root directory" };
  try {
    if (!(await stat(resolvedRoot)).isDirectory()) {
      return { ...base, status: "error", detail: `Path exists but is not a directory: ${resolvedRoot}`, remediation: "Provide a directory path for --root rather than a file." };
    }
  } catch {
    return { ...base, status: "warn", detail: `Directory does not exist yet: ${resolvedRoot}`, remediation: `Create the export directory before writing artifacts (mkdir -p "${resolvedRoot}").` };
  }
  try {
    await access(resolvedRoot, constants.W_OK);
    return { ...base, status: "ok", detail: `Writable directory: ${resolvedRoot}` };
  } catch {
    return { ...base, status: "error", detail: `Directory is not writable: ${resolvedRoot}`, remediation: "Adjust directory permissions or choose a writable --root path." };
  }
}

export async function runDoctor(options?: { rootDir?: string }): Promise<DoctorReport> {
  const nodeVersion = process.version;
  const platform = `${process.platform}-${process.arch}`;
  const pkgRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
  const nodeMajor = Number.parseInt((nodeVersion.startsWith("v") ? nodeVersion.slice(1) : nodeVersion).split(".")[0] ?? "0", 10) || 0;

  const [hasResvg, ffmpeg, hasMcpStdio, hasMcpHttp] = await Promise.all([
    checkModuleImportable("@resvg/resvg-js"),
    detectFfmpeg(),
    checkModuleImportable("@modelcontextprotocol/sdk/server/stdio.js"),
    checkModuleImportable("@modelcontextprotocol/sdk/server/streamableHttp.js")
  ]);

  const specs: Array<[string, string, boolean, string, "warn" | "error", string, string]> = [
    ["node-version", "Node.js runtime", nodeMajor >= 20, `Node.js ${nodeVersion} meets >= 20 requirement.`, "error", `Node.js ${nodeVersion} is below the minimum supported version (>= 20).`, "Upgrade to Node.js 20 LTS or newer (https://nodejs.org/)."],
    ["dist-build", "Compiled dist/ build", existsSync(resolve(pkgRoot, "dist", "index.js")) && existsSync(resolve(pkgRoot, "dist", "mcp.js")), `Found dist/index.js and dist/mcp.js under ${pkgRoot}.`, "warn", `Missing compiled build outputs in ${resolve(pkgRoot, "dist")}.`, "Run `npm run build` to compile TypeScript sources into dist/."],
    ["resvg", "Optional rasterizer (@resvg/resvg-js)", hasResvg, "@resvg/resvg-js is installed (PNG storyboards and video frame rasterization enabled).", "warn", "@resvg/resvg-js is not installed; SVG, HTML, Lottie, and sprite sheet exports still work.", "Install optional dependency for PNG/GIF/MP4/WebM export: npm install @resvg/resvg-js"],
    ["ffmpeg", "Optional video encoder (FFmpeg)", ffmpeg.available, `FFmpeg available via ${ffmpeg.source}.`, "warn", "Neither ffmpeg-static nor system ffmpeg on PATH was found; GIF/MP4/WebM encoding is unavailable.", "Install ffmpeg-static (`npm install ffmpeg-static`) or add `ffmpeg` to your system PATH."],
    ["mcp-stdio", "MCP stdio transport", hasMcpStdio, "@modelcontextprotocol/sdk stdio server transport is available.", "error", "@modelcontextprotocol/sdk/server/stdio.js could not be loaded.", "Reinstall dependencies with `npm ci` or `npm install`."],
    ["mcp-http", "MCP Streamable HTTP transport", hasMcpHttp, "@modelcontextprotocol/sdk Streamable HTTP server transport is available.", "warn", "@modelcontextprotocol/sdk/server/streamableHttp.js could not be loaded.", "Upgrade @modelcontextprotocol/sdk to ^1.25.2 or newer to enable HTTP MCP transport."]
  ];

  const checks: DoctorCheck[] = specs.map(([id, label, ok, okDetail, failStatus, failDetail, remediation]) =>
    ok ? { id, label, status: "ok", detail: okDetail } : { id, label, status: failStatus, detail: failDetail, remediation }
  );
  if (options?.rootDir?.trim()) checks.push(await checkRootDir(options.rootDir));

  return {
    ok: checks.every((check) => check.status !== "error"),
    nodeVersion,
    platform,
    checks,
    capabilities: {
      svg: true,
      html: true,
      lottie: true,
      spriteSheet: true,
      motionJson: true,
      gifVideo: hasResvg && ffmpeg.available,
      mcpStdio: hasMcpStdio,
      mcpHttp: hasMcpHttp
    }
  };
}

const STATUS_BADGES: Record<DoctorCheck["status"], string> = { ok: "[OK]  ", warn: "[WARN]", error: "[ERR] " };
const CAP_LABELS: Array<[string, keyof DoctorCapabilities]> = [
  ["SVG", "svg"], ["HTML", "html"], ["Lottie", "lottie"], ["SpriteSheet", "spriteSheet"],
  ["MotionJSON", "motionJson"], ["GIF/MP4/WebM", "gifVideo"], ["MCP stdio", "mcpStdio"], ["MCP HTTP", "mcpHttp"]
];

export function formatDoctorReport(report: DoctorReport): string {
  const lines = [
    `Stickman MCP Doctor — ${report.ok ? "READY" : "ISSUES FOUND"}`,
    `Environment: Node ${report.nodeVersion} (${report.platform})`,
    "",
    "Checks:"
  ];
  for (const check of report.checks) {
    lines.push(`  ${STATUS_BADGES[check.status]} ${check.label}: ${check.detail}`);
    if (check.remediation) lines.push(`         Fix: ${check.remediation}`);
  }
  lines.push("", "Capabilities:", `  ${CAP_LABELS.map(([name, key]) => `${name}: ${report.capabilities[key] ? "yes" : "no"}`).join(" | ")}`);
  return lines.join("\n");
}
