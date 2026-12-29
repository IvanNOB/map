// Entrada para Engine.IO 6.6.9. No recrea el protocolo, las salas ni la autenticación.
import { EventEmitter } from "node:events";
import { Buffer } from "node:buffer";

const DENY = { "cache-control": "no-store" };
const reject = status => new Response(null, { status, headers: DENY });
const kAccept = Symbol("upgrade");
const kPair = Symbol("pair");
const kReply = Symbol("reply");

// Se aplica tanto al polling como al upgrade. Un cliente nativo puede omitir
// Origin, pero una sesión del navegador siempre debe venir del propio panel.
export function checkTransport(request, allowedOrigins = []) {
  const url = new URL(request.url);
  const origin = request.headers.get("origin");
  if (url.pathname !== "/socket.io/") return 404;
  if (origin !== null && origin !== url.origin && !allowedOrigins.includes(origin)) return 403;
  const query = url.searchParams;
  if (["EIO", "transport", "sid", "order_code"].some(k => query.getAll(k).length > 1)) return 400;
  if (query.get("EIO") !== "4") return 400;
  if (query.has("sid") && !/^[\w-]{1,128}$/.test(query.get("sid"))) return 400;
  const upgrade = request.headers.get("upgrade");
  if (upgrade !== null) {
    if (upgrade.toLowerCase() !== "websocket" || request.method !== "GET") return 400;
    if (query.get("transport") !== "websocket") return 400;
  } else {
    if (!["GET", "POST", "OPTIONS"].includes(request.method)) return 405;
    if (query.get("transport") !== "polling") return 400;
  }
  return 0;
}

function bytes(data) {
  return typeof data === "string" ? Buffer.byteLength(data) : data.byteLength;
}

class PairSocket extends EventEmitter {
  constructor(server, connection, maxPayload) {
    super();
    this.endpoint = server;
    this._socket = connection;
    this.maxPayload = maxPayload;
    this.closed = false;
    this.onMessage = ({ data }) => {
      if (this.closed) return;
      const size = bytes(data);
      if (!Number.isSafeInteger(size) || size > this.maxPayload) {
        this.close(1009, "Payload too large");
        return;
      }
      const binary = typeof data !== "string";
      this.emit("message", binary ? Buffer.from(data) : data, binary);
    };
    this.onClose = () => this.close();
    this.onError = () => {
      try {
        if (this.listenerCount("error")) this.emit("error", new Error("WebSocket disconnected"));
      } finally {
        this.close(1011, "Disconnected");
      }
    };
    server.binaryType = "arraybuffer";
    server.addEventListener("message", this.onMessage);
    server.addEventListener("close", this.onClose);
    server.addEventListener("error", this.onError);
    server.accept();
  }
  get readyState() { return this.endpoint.readyState; }
  send(data, options, cb) {
    const done = typeof options === "function" ? options : cb;
    let error;
    try {
      if (this.closed || this.readyState !== 1) throw new Error("Socket closed");
      if (bytes(data) > this.maxPayload) throw new Error("Payload too large");
      this.endpoint.send(data);
    } catch (e) { error = e; }
    // Engine.IO espera drain después de entregar todos los paquetes de una tanda.
    queueMicrotask(() => {
      try { done?.(error); }
      finally { if (error) this.close(1011, "Write failed"); }
    });
  }
  close(code = 1000, reason = "") {
    if (this.closed) return;
    this.closed = true;
    const ws = this.endpoint;
    ws.removeEventListener("message", this.onMessage);
    ws.removeEventListener("close", this.onClose);
    ws.removeEventListener("error", this.onError);
    try { ws.close(code, reason); } catch { /* ya cerrado por el runtime */ }
    this._socket.emit("close");
    this.emit("close", code, reason);
  }
}

// Extensión pública wsEngine. El verificador de Engine.IO decide si acepta
// el sid antes de que se cree el WebSocketPair. Sin estado global por petición.
export class PairEngine extends EventEmitter {
  constructor(options = {}) {
    super();
    this.maxPayload = options.maxPayload ?? 1_000_000;
    this.active = new Set();
  }
  handleUpgrade(req, connection, _head, accept) {
    if (!connection[kAccept] || connection.destroyed) return connection.destroy();
    let socket;
    try {
      const extra = [];
      this.emit("headers", extra, req);
      const headers = new Headers();
      for (const item of extra) {
        const at = item.indexOf(":");
        if (at < 1) continue;
        const name = item.slice(0, at);
        if (/^(set-cookie|vary|access-control-[a-z-]+)$/i.test(name)) {
          headers.append(name, item.slice(at + 1).trim());
        }
      }
      const pair = connection[kPair]();
      socket = new PairSocket(pair[1], connection, this.maxPayload);
      this.active.add(socket);
      socket.once("close", () => this.active.delete(socket));
      connection.once("destroy", () => socket.close());
      accept(socket);
      connection[kAccept](connection[kReply](pair[0], headers));
    } catch {
      socket?.close(1011, "Upgrade failed");
      connection.destroy(500);
    }
  }
  close() {
    for (const socket of this.active) socket.close(1001, "Server restarting");
  }
}

const defaults = {
  pair: () => new WebSocketPair(),
  reply: (webSocket, headers) => new Response(null, { status: 101, webSocket, headers }),
};
// Bind transport to the same io.engine as the HTTP route. A separate Engine.IO
// instance cannot upgrade an existing polling session.
export async function routeSocket(request, io, http, options = {}) {
  const failure = checkTransport(request, options.allowedOrigins);
  if (failure) return reject(failure);
  if (!request.headers.has("upgrade")) return http(request);
  const url = new URL(request.url);
  const headers = Object.fromEntries(request.headers);
  const connection = new EventEmitter();
  connection.remoteAddress = headers["cf-connecting-ip"] || "0.0.0.0";
  connection.encrypted = url.protocol === "https:";
  connection.writable = false; // workerd, no socket TCP sobre el que volcar un error HTTP
  connection[kPair] = options.pair ?? defaults.pair;
  connection[kReply] = options.reply ?? defaults.reply;
  const req = Object.assign(new EventEmitter(), {
    url: url.pathname + url.search, method: "GET", headers, httpVersion: "1.1",
    connection, socket: connection, secure: connection.encrypted,
  });
  return new Promise(resolve => {
    const timer = setTimeout(() => connection.destroy(504), options.timeout ?? 5000);
    connection[kAccept] = response => {
      clearTimeout(timer);
      resolve(response);
    };
    connection.destroy = (status = 400) => {
      if (connection.destroyed) return;
      connection.destroyed = true;
      connection.emit("destroy");
      connection[kAccept](reject(status));
    };
    try { io.engine.handleUpgrade(req, connection, Buffer.alloc(0)); }
    catch { connection.destroy(500); }
  });
}
