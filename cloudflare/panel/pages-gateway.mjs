// Entrada de Pages. Solo las solicitudes dinámicas llegan al objeto de flota.
// PANEL es un binding, nunca una URL que apunte al PC.
const deny=status=>new Response(null,{status,headers:{"Cache-Control":"private, no-store"}});
export default {
  async fetch(request,env) {
    const url=new URL(request.url);
    if (!(url.pathname.startsWith("/api/") || url.pathname==="/socket.io/")) {
      if (request.headers.has("upgrade")) return deny(404);
      return env.ASSETS.fetch(request);
    }
    if (!env.PANEL || !env.PANEL_ORIGIN) return deny(503);
    if (url.origin!==env.PANEL_ORIGIN) return deny(403);
    const origin=request.headers.get("origin");
    if (origin!==null && origin!==url.origin) return deny(403);
    if (request.headers.has("upgrade") && url.pathname!=="/socket.io/") return deny(404);
    const headers=new Headers(request.headers);
    headers.delete("forwarded");
    headers.delete("x-forwarded-host");
    headers.delete("x-real-ip");
    headers.set("x-forwarded-for", request.headers.get("cf-connecting-ip") || "0.0.0.0");
    headers.set("x-forwarded-proto", url.protocol.slice(0,-1));
    const target=env.PANEL.get(env.PANEL.idFromName("flota"));
    try {
      return await target.fetch(new Request(request,{headers,redirect:"manual"}));
    } catch { return deny(503); }
  }
};
