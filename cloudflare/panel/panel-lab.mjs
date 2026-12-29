// El panel de integración usa exclusivamente el PostgreSQL desechable del runner.
import { DurableObject } from "cloudflare:workers";
import { forwardToPanel } from "./hub.mjs";

function local(request) {
  return new URL(request.url).hostname === "127.0.0.1";
}
export default {
  async fetch(request, env) {
    if (!local(request)) return new Response(null,{status:404});
    const url=new URL(request.url);
    if(url.pathname==="/health") return new Response("PANEL_LAB");
    if(!url.pathname.startsWith("/api/") && url.pathname!=="/socket.io/") {
      return env.ASSETS.fetch(request);
    }
    return forwardToPanel(request,env);
  }
};
export class PanelTest extends DurableObject {
  async fetch(request) {
    if (!local(request) || process.env.GHOST_MANUAL_ONLY !== "1" ||
        !/^postgres:\/\/ghost_test:test_local_only@127\.0\.0\.1:5432\/ghost_ops_ci$/.test(process.env.DATABASE_URL) ||
        !process.env.JWT_SECRET || process.env.JWT_SECRET.length<32) {
      return new Response(null,{status:503});
    }
    this.mount ??= import("./.build/mount.mjs").then(module => module.mount());
    return (await this.mount)(request);
  }
}
