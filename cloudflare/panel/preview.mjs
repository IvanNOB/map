// Entrada del ensayo en Internet. Solo recibe llamadas internas desde Pages.
// Las credenciales y la base de pruebas deben ser exclusivas de este ensayo.
import { DurableObject } from "cloudflare:workers";
const denied=()=>new Response(null,{status:503,headers:{"Cache-Control":"no-store"}});
export default {fetch:denied};
export class PreviewPanel extends DurableObject {
  async fetch(request) {
    const u=new URL(request.url);
    if(u.origin!==this.env.PANEL_ORIGIN || u.protocol!=="https:" || !u.hostname.endsWith(".pages.dev"))
      return denied();
    if (this.env.GHOST_MANUAL_ONLY!=="1" || this.env.GHOST_EDGE!=="1" ||
        !this.env.JWT_SECRET || this.env.JWT_SECRET.length<32 ||
        !this.env.DATABASE_URL || this.env.GHOST_WEBHOOK_SECRET ||
        this.env.TWILIO_ACCOUNT_SID || this.env.META_WHATSAPP_TOKEN ||
        this.env.FIREBASE_SERVICE_ACCOUNT_JSON || this.env.OPENAI_API_KEY) return denied();
    const db=new URL(this.env.DATABASE_URL);
    if (db.protocol!=="postgresql:" || !db.hostname.endsWith(".neon.tech") ||
        db.pathname!=="/ghost_panel_qa" || db.username!=="ghost_panel_qa" ||
        db.search!=="?sslmode=verify-full") return denied();
    // En el ensayo externo solo se validan lectura, sesiones y negociación.
    // No se habilitan controladores de mensajes, GPS ni órdenes sobre esta base.
    if (u.pathname!=="/api/health" && u.pathname!=="/socket.io/") return denied();
    if (u.pathname==="/api/health" && request.method!=="GET") return denied();
    if (u.searchParams.has("order_code") || request.headers.has("cookie") || request.headers.has("authorization"))
      return denied();
    this.instance ??= import("./.build/mount.mjs").then(m=>m.mount({probeOnly:true}));
    return (await this.instance)(request);
  }
}
