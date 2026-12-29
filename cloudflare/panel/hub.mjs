import { createServer } from "node:http";
import { httpServerHandler } from "cloudflare:node";
import { Server } from "socket.io";
import { PairEngine, routeSocket } from "./socket-pair.mjs";

// Las rutas /api y /socket.io comparten un proceso dentro del mismo objeto.
// El identificador nunca procede del cliente, ni del token de un repartidor.
export function forwardToPanel(request, env) {
  return env.PANEL.get(env.PANEL.idFromName("flota")).fetch(request);
}

export function createHub(listener, bind, options = {}) {
  const http = createServer(listener);
  const io = new Server(http, {
    ...options.socketOptions,
    wsEngine: PairEngine, serveClient: false, allowEIO3: false,
    transports: ["polling", "websocket"],
    perMessageDeflate: false,
  });
  bind(io);
  const handler = httpServerHandler(http);
  const handle = req => handler.fetch(req);
  return async request => {
    const path = new URL(request.url).pathname;
    if (path === "/socket.io/") return routeSocket(request, io, handle, options);
    if (request.headers.has("upgrade")) return new Response(null, { status: 404 });
    return handle(request);
  };
}
