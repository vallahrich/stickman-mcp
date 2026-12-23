import { randomUUID, timingSafeEqual } from "node:crypto";
import { createServer, type IncomingMessage, type Server as HttpServer, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import type { Server as McpServer } from "@modelcontextprotocol/sdk/server/index.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import type { Transport } from "@modelcontextprotocol/sdk/shared/transport.js";
import { isInitializeRequest } from "@modelcontextprotocol/sdk/types.js";
import { MCP_SERVER_VERSION, createMcpServer } from "./mcp.js";

export const DEFAULT_MCP_HTTP_HOST = "127.0.0.1";
export const DEFAULT_MCP_HTTP_PORT = 3847;
export const DEFAULT_MCP_HTTP_PATH = "/mcp";
export const DEFAULT_MCP_HEALTH_PATH = "/health";
export const DEFAULT_MCP_MAX_SESSIONS = 100;
export const DEFAULT_MCP_MAX_BODY_BYTES = 5 * 1024 * 1024; // 5 MiB

export interface McpHttpServerOptions {
  outputRoot: string;
  allowedRoots?: string[];
  host?: string;
  port?: number;
  path?: string;
  healthPath?: string;
  stateless?: boolean;
  corsOrigin?: string | boolean;
  authToken?: string;
  requireAuthForHealth?: boolean;
  maxSessions?: number;
  maxBodyBytes?: number;
  enableJsonResponse?: boolean;
}

export interface StartedMcpHttpServer {
  server: HttpServer;
  host: string;
  port: number;
  path: string;
  healthPath: string;
  url: string;
  healthUrl: string;
  stateless: boolean;
  getActiveSessionCount: () => number;
  close: () => Promise<void>;
}

interface ActiveSession {
  server: McpServer;
  transport: StreamableHTTPServerTransport;
}

class PayloadTooLargeError extends Error {
  constructor(limitBytes: number) {
    super(`Request body exceeds maximum allowed size of ${limitBytes} bytes.`);
    this.name = "PayloadTooLargeError";
  }
}

function normalizeEndpointPath(raw: string | undefined, fallback: string): string {
  const value = (raw ?? fallback).trim();
  if (!value) return fallback;
  const withLeading = value.startsWith("/") ? value : `/${value}`;
  return withLeading.length > 1 && withLeading.endsWith("/") ? withLeading.slice(0, -1) : withLeading;
}

function formatHostForUrl(host: string): string {
  return host.includes(":") && !host.startsWith("[") ? `[${host}]` : host;
}

function constantTimeTokenEquals(provided: string, expected: string): boolean {
  const providedBuf = Buffer.from(provided, "utf8");
  const expectedBuf = Buffer.from(expected, "utf8");
  if (providedBuf.length !== expectedBuf.length) {
    const dummy = Buffer.alloc(expectedBuf.length);
    timingSafeEqual(dummy, expectedBuf);
    return false;
  }
  return timingSafeEqual(providedBuf, expectedBuf);
}

function extractBearerToken(req: IncomingMessage): string | null {
  const header = req.headers.authorization;
  if (typeof header !== "string") return null;
  const match = /^Bearer\s+(\S+)$/i.exec(header.trim());
  return match?.[1] ?? null;
}

function isLoopbackHost(host: string): boolean {
  const normalized = host.trim().toLowerCase().replace(/^\[|\]$/g, "");
  return normalized === "127.0.0.1" || normalized === "localhost" || normalized === "::1";
}

function extractHostHeaderHostname(hostHeader: string | undefined): string | null {
  if (typeof hostHeader !== "string") return null;
  const trimmed = hostHeader.trim();
  if (!trimmed || /[\s/@\\]/.test(trimmed)) return null;
  if (trimmed === "::1") return "::1";
  try {
    const parsed = new URL(`http://${trimmed}`);
    if (parsed.username || parsed.password || parsed.pathname !== "/" || parsed.search || parsed.hash) {
      return null;
    }
    return parsed.hostname.toLowerCase();
  } catch {
    return null;
  }
}

function isLoopbackOrigin(origin: string): boolean {
  try {
    const parsed = new URL(origin);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return false;
    return isLoopbackHost(parsed.hostname);
  } catch {
    return false;
  }
}

function isOriginAllowedByCors(origin: string, corsOrigin: string | boolean | undefined): boolean {
  if (!corsOrigin) return false;
  if (corsOrigin === true || corsOrigin === "*") return true;
  return origin === corsOrigin;
}

const CORS_ALLOW_METHODS = "GET, POST, DELETE, OPTIONS";
const CORS_ALLOW_HEADERS =
  "Content-Type, Authorization, Mcp-Session-Id, Last-Event-ID, MCP-Protocol-Version";

function applyCorsHeaders(
  req: IncomingMessage,
  res: ServerResponse,
  corsOrigin: string | boolean | undefined
): void {
  if (!corsOrigin) return;
  const isWildcard = corsOrigin === true || corsOrigin === "*";
  if (!isWildcard) {
    res.setHeader("Vary", "Origin");
    if (req.headers.origin !== corsOrigin) return;
  }
  res.setHeader("Access-Control-Allow-Origin", isWildcard ? "*" : corsOrigin);
  res.setHeader("Access-Control-Allow-Methods", CORS_ALLOW_METHODS);
  res.setHeader("Access-Control-Allow-Headers", CORS_ALLOW_HEADERS);
  res.setHeader("Access-Control-Expose-Headers", "Mcp-Session-Id");
  res.setHeader("Access-Control-Max-Age", "86400");
}

function sendJson(
  res: ServerResponse,
  statusCode: number,
  body: unknown,
  extraHeaders: Record<string, string> = {}
): void {
  if (res.headersSent) return;
  const payload = JSON.stringify(body);
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": String(Buffer.byteLength(payload, "utf8")),
    ...extraHeaders
  });
  res.end(payload);
}

function sendJsonError(
  res: ServerResponse,
  statusCode: number,
  error: string,
  message: string,
  extraHeaders: Record<string, string> = {}
): void {
  sendJson(res, statusCode, { error, message }, extraHeaders);
}

function sendJsonRpcError(
  res: ServerResponse,
  statusCode: number,
  code: number,
  message: string,
  extraHeaders: Record<string, string> = {}
): void {
  sendJson(res, statusCode, { jsonrpc: "2.0", error: { code, message }, id: null }, extraHeaders);
}

function sendInternalRpcError(
  res: ServerResponse,
  err: unknown,
  fallback = "Internal MCP server error."
): void {
  if (!res.headersSent) {
    sendJsonRpcError(res, 500, -32603, err instanceof Error ? err.message : fallback);
  }
}

async function closeSessionResources(
  transport: StreamableHTTPServerTransport,
  server: McpServer,
  closeTransport = true
): Promise<void> {
  await Promise.allSettled([
    ...(closeTransport ? [transport.close().catch(() => undefined)] : []),
    server.close().catch(() => undefined)
  ]);
}

async function readJsonBodyWithLimit(req: IncomingMessage, maxBodyBytes: number): Promise<unknown> {
  const declaredLengthHeader = req.headers["content-length"];
  if (typeof declaredLengthHeader === "string" && declaredLengthHeader.trim() !== "") {
    const declaredLength = Number(declaredLengthHeader);
    if (Number.isFinite(declaredLength) && declaredLength > maxBodyBytes) {
      req.resume();
      throw new PayloadTooLargeError(maxBodyBytes);
    }
  }

  return await new Promise<unknown>((resolveBody, rejectBody) => {
    const chunks: Buffer[] = [];
    let receivedBytes = 0;
    let settled = false;

    const fail = (err: Error) => {
      if (settled) return;
      settled = true;
      rejectBody(err);
    };

    req.on("data", (chunk: Buffer | string) => {
      if (settled) return;
      const buf = typeof chunk === "string" ? Buffer.from(chunk, "utf8") : chunk;
      receivedBytes += buf.length;
      if (receivedBytes > maxBodyBytes) {
        req.pause();
        fail(new PayloadTooLargeError(maxBodyBytes));
        return;
      }
      chunks.push(buf);
    });

    req.on("error", (err) => {
      fail(err instanceof Error ? err : new Error(String(err)));
    });

    req.on("aborted", () => {
      fail(new Error("Request aborted by client."));
    });

    req.on("end", () => {
      if (settled) return;
      settled = true;
      const raw = Buffer.concat(chunks).toString("utf8").trim();
      if (!raw) {
        rejectBody(new Error("Invalid JSON request body: empty body"));
        return;
      }
      try {
        resolveBody(JSON.parse(raw));
      } catch (err) {
        rejectBody(new Error(`Invalid JSON request body: ${err instanceof Error ? err.message : String(err)}`));
      }
    });
  });
}

function getHeaderSessionId(req: IncomingMessage): string | undefined {
  const value = req.headers["mcp-session-id"];
  const raw = Array.isArray(value) ? value[0] : value;
  const trimmed = typeof raw === "string" ? raw.trim() : "";
  return trimmed.length > 0 ? trimmed : undefined;
}

function containsInitializeRequest(parsedBody: unknown): boolean {
  return Array.isArray(parsedBody) ? parsedBody.some(isInitializeRequest) : isInitializeRequest(parsedBody);
}

export async function startMcpHttpServer(options: McpHttpServerOptions): Promise<StartedMcpHttpServer> {
  if (!options || typeof options.outputRoot !== "string" || options.outputRoot.trim().length === 0) {
    throw new TypeError("startMcpHttpServer requires a non-empty outputRoot.");
  }

  const host = options.host?.trim() || DEFAULT_MCP_HTTP_HOST;
  const requestedPort = options.port ?? DEFAULT_MCP_HTTP_PORT;
  if (!Number.isInteger(requestedPort) || requestedPort < 0 || requestedPort > 65535) {
    throw new RangeError(`Invalid port "${String(requestedPort)}". Expected an integer between 0 and 65535.`);
  }

  const endpointPath = normalizeEndpointPath(options.path, DEFAULT_MCP_HTTP_PATH);
  const healthPath = normalizeEndpointPath(options.healthPath, DEFAULT_MCP_HEALTH_PATH);
  const stateless = options.stateless === true;
  const corsOrigin = options.corsOrigin;
  const authToken = options.authToken && options.authToken.length > 0 ? options.authToken : undefined;
  const requireAuthForHealth = options.requireAuthForHealth === true;
  const maxSessions = options.maxSessions ?? DEFAULT_MCP_MAX_SESSIONS;
  const maxBodyBytes = options.maxBodyBytes ?? DEFAULT_MCP_MAX_BODY_BYTES;
  const enableJsonResponse = options.enableJsonResponse ?? false;

  if (!Number.isInteger(maxSessions) || maxSessions < 1) {
    throw new RangeError("maxSessions must be a positive integer.");
  }
  if (!Number.isInteger(maxBodyBytes) || maxBodyBytes < 1024) {
    throw new RangeError("maxBodyBytes must be an integer >= 1024.");
  }

  const serverConfig = {
    outputRoot: options.outputRoot,
    ...(options.allowedRoots && options.allowedRoots.length > 0 ? { allowedRoots: options.allowedRoots } : {})
  };

  const loopbackBound = isLoopbackHost(host);
  const sessions = new Map<string, ActiveSession>();

  const checkBearerAuth = (req: IncomingMessage, res: ServerResponse): boolean => {
    if (!authToken) return true;
    const token = extractBearerToken(req);
    if (!token || !constantTimeTokenEquals(token, authToken)) {
      sendJsonError(res, 401, "unauthorized", "Missing or invalid Bearer token.", {
        "WWW-Authenticate": 'Bearer realm="stickman-mcp"'
      });
      return false;
    }
    return true;
  };

  const forwardSessionRequest = async (
    sessionId: string,
    req: IncomingMessage,
    res: ServerResponse,
    parsedBody?: unknown
  ): Promise<void> => {
    const existing = sessions.get(sessionId);
    if (!existing) {
      sendJsonRpcError(res, 404, -32001, `Session "${sessionId}" not found.`);
      return;
    }
    try {
      if (parsedBody !== undefined) {
        await existing.transport.handleRequest(req, res, parsedBody);
      } else {
        await existing.transport.handleRequest(req, res);
      }
    } catch (err) {
      sendInternalRpcError(res, err);
    }
  };

  const handleRequest = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    if (loopbackBound) {
      const requestHostname = extractHostHeaderHostname(req.headers.host);
      if (!requestHostname || !isLoopbackHost(requestHostname)) {
        sendJsonError(
          res,
          403,
          "forbidden_host",
          "Host header must be a loopback address for this local MCP server."
        );
        return;
      }
    }

    applyCorsHeaders(req, res, corsOrigin);

    let pathname: string;
    try {
      const parsedUrl = new URL(req.url ?? "/", `http://${req.headers.host ?? "localhost"}`);
      pathname = normalizeEndpointPath(parsedUrl.pathname, "/");
    } catch {
      sendJsonError(res, 400, "bad_request", "Malformed request URL.");
      return;
    }

    const method = (req.method ?? "GET").toUpperCase();

    if (method === "OPTIONS" && (pathname === endpointPath || pathname === healthPath)) {
      res.writeHead(204, { Allow: CORS_ALLOW_METHODS });
      res.end();
      return;
    }

    if (pathname === healthPath) {
      if (method !== "GET") {
        sendJsonError(res, 405, "method_not_allowed", "Use GET for health checks.", { Allow: "GET, OPTIONS" });
        return;
      }
      if (requireAuthForHealth && !checkBearerAuth(req, res)) return;
      sendJson(res, 200, {
        ok: true,
        name: "stickman-mcp",
        version: MCP_SERVER_VERSION,
        transport: "streamable-http",
        mode: stateless ? "stateless" : "stateful",
        endpoint: endpointPath,
        activeSessions: sessions.size,
        capabilities: { tools: true, resources: true, prompts: true }
      });
      return;
    }

    if (pathname !== endpointPath) {
      sendJsonError(res, 404, "not_found", `Endpoint "${pathname}" not found.`);
      return;
    }

    if (loopbackBound && req.headers.origin !== undefined) {
      const rawOrigin = Array.isArray(req.headers.origin) ? req.headers.origin[0] : req.headers.origin;
      const trimmedOrigin = typeof rawOrigin === "string" ? rawOrigin.trim() : "";
      if (!isLoopbackOrigin(trimmedOrigin) && !isOriginAllowedByCors(trimmedOrigin, corsOrigin)) {
        sendJsonError(
          res,
          403,
          "forbidden_origin",
          "Origin header is not allowed for this loopback MCP server."
        );
        return;
      }
    }

    if (!checkBearerAuth(req, res)) return;

    if (method === "POST") {
      let parsedBody: unknown;
      try {
        parsedBody = await readJsonBodyWithLimit(req, maxBodyBytes);
      } catch (err) {
        if (err instanceof PayloadTooLargeError) {
          sendJsonRpcError(res, 413, -32000, err.message);
        } else {
          sendJsonRpcError(res, 400, -32700, err instanceof Error ? err.message : "Failed to read request body.");
        }
        return;
      }

      if (stateless) {
        const mcpServer = createMcpServer(serverConfig);
        const transport = new StreamableHTTPServerTransport({ enableJsonResponse, maxRequestBodySize: maxBodyBytes });
        let cleanedUp = false;
        const cleanupStateless = () => {
          if (cleanedUp) return;
          cleanedUp = true;
          void closeSessionResources(transport, mcpServer);
        };
        res.once("close", cleanupStateless);
        try {
          // The SDK's onclose accessor is typed with `| undefined`, which
          // exactOptionalPropertyTypes rejects against its own Transport.
          await mcpServer.connect(transport as Transport);
          await transport.handleRequest(req, res, parsedBody);
        } catch (err) {
          cleanupStateless();
          sendInternalRpcError(res, err);
        }
        return;
      }

      const sessionId = getHeaderSessionId(req);
      if (sessionId) {
        await forwardSessionRequest(sessionId, req, res, parsedBody);
        return;
      }

      if (!containsInitializeRequest(parsedBody)) {
        sendJsonRpcError(res, 400, -32000, "Bad Request: Missing Mcp-Session-Id header for non-initialize request.");
        return;
      }

      if (sessions.size >= maxSessions) {
        sendJsonRpcError(res, 503, -32000, `Server busy: active session limit (${maxSessions}) reached.`);
        return;
      }

      const mcpServer = createMcpServer(serverConfig);
      let registeredSessionId: string | undefined;
      let sessionClosed = false;

      const closeCurrentSession = async (sid?: string, closeTransport = true): Promise<void> => {
        if (sessionClosed) return;
        sessionClosed = true;
        const key = sid ?? registeredSessionId;
        if (key) sessions.delete(key);
        await closeSessionResources(transport, mcpServer, closeTransport);
      };

      const transport = new StreamableHTTPServerTransport({
        sessionIdGenerator: () => randomUUID(),
        enableJsonResponse,
        maxRequestBodySize: maxBodyBytes,
        onsessioninitialized: (sid) => {
          registeredSessionId = sid;
          sessions.set(sid, { server: mcpServer, transport });
        },
        onsessionclosed: (sid) => {
          void closeCurrentSession(sid);
        }
      });
      transport.onclose = () => {
        void closeCurrentSession(transport.sessionId, false);
      };

      try {
        await mcpServer.connect(transport as Transport);
        await transport.handleRequest(req, res, parsedBody);
        if (!registeredSessionId) {
          await closeCurrentSession();
        }
      } catch (err) {
        await closeCurrentSession(transport.sessionId);
        sendInternalRpcError(res, err);
      }
      return;
    }

    if (method === "GET" || method === "DELETE") {
      if (stateless) {
        sendJsonRpcError(
          res,
          405,
          -32000,
          `Method ${method} is not allowed in stateless Streamable HTTP mode.`,
          { Allow: "POST, OPTIONS" }
        );
        return;
      }

      const sessionId = getHeaderSessionId(req);
      if (!sessionId) {
        sendJsonRpcError(res, 400, -32000, "Bad Request: Missing Mcp-Session-Id header.");
        return;
      }
      await forwardSessionRequest(sessionId, req, res);
      return;
    }

    sendJsonRpcError(res, 405, -32000, `Method ${method} not allowed.`, {
      Allow: stateless ? "POST, OPTIONS" : CORS_ALLOW_METHODS
    });
  };

  const httpServer = createServer((req, res) => {
    void handleRequest(req, res).catch((err) => {
      sendInternalRpcError(res, err, "Unexpected server error.");
    });
  });

  await new Promise<void>((resolveListen, rejectListen) => {
    const onError = (err: Error) => {
      httpServer.off("listening", onListening);
      rejectListen(err);
    };
    const onListening = () => {
      httpServer.off("error", onError);
      resolveListen();
    };
    httpServer.once("error", onError);
    httpServer.once("listening", onListening);
    httpServer.listen(requestedPort, host);
  });

  const address = httpServer.address() as AddressInfo | null;
  const boundPort = address ? address.port : requestedPort;
  const baseUrl = `http://${formatHostForUrl(host)}:${boundPort}`;
  let closed = false;

  const close = async (): Promise<void> => {
    if (closed) return;
    closed = true;
    const active = [...sessions.values()];
    sessions.clear();
    await Promise.allSettled(active.map(({ transport, server }) => closeSessionResources(transport, server)));
    await new Promise<void>((resolveClose) => {
      httpServer.close(() => resolveClose());
      if (typeof httpServer.closeAllConnections === "function") {
        httpServer.closeAllConnections();
      }
    });
  };

  return {
    server: httpServer,
    host,
    port: boundPort,
    path: endpointPath,
    healthPath,
    url: `${baseUrl}${endpointPath}`,
    healthUrl: `${baseUrl}${healthPath}`,
    stateless,
    getActiveSessionCount: () => sessions.size,
    close
  };
}
