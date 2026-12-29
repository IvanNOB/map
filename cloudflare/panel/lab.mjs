// Verificación local de los dos transportes, sin base de datos, tokens de
// producción, pedidos ni canales salientes. Nunca se publica esta entrada.
import { DurableObject } from "cloudflare:workers";
import { createHub, forwardToPanel } from "./hub.mjs";

function inLab(request) {
  return ["127.0.0.1", "localhost", "[::1]"].includes(new URL(request.url).hostname);
}
export default {
  fetch(request, env) {
    if (!inLab(request)) return new Response(null, { status: 404 });
    return forwardToPanel(request, env);
  }
};
export class LabPanel extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.handle = createHub((req, res) => {
      if (req.url !== "/health") res.writeHead(404).end();
      else res.end("PANEL_LAB");
    }, io => {
      io.use((socket, next) => {
        const role = socket.handshake.auth?.role;
        if (!["admin", "driver", "restaurant"].includes(role)) return next(new Error("denied"));
        socket.data.role = role;
        next();
      });
      io.on("connection", socket => {
        socket.join(socket.data.role);
        socket.on("point", (location, ack) => {
          if (socket.data.role !== "driver") return ack(false);
          io.to("admin").emit("point", location);
          ack(true);
        });
        socket.on("echo", (data, ack) => ack(data));
      });
    }, { socketOptions: { pingInterval: 750, pingTimeout: 2500 } });
  }
  fetch(request) { return this.handle(request); }
}
