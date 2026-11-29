/**
 * Ghosty — Voice Commands API
 *
 * POST /api/ghosty/voice — Receives transcribed voice commands from the admin panel
 * and processes them through Ghosty Brain.
 */

import { Router } from "express";
import { requireAuth, requireRole } from "../auth.js";
import { processAdminCommand } from "./brain.js";
import db from "../../db/database.js";
import logger from "../config/logger.js";

const router = Router();

router.post("/", requireAuth, requireRole("admin"), async (req, res) => {
  const command = (req.body?.command || "").trim();

  if (!command || command.length < 2) {
    return res.status(400).json({ error: "Comando vacío o muy corto" });
  }

  if (command.length > 500) {
    return res.status(400).json({ error: "Comando demasiado largo" });
  }

  logger.info("Ghosty voice command received", {
    admin: req.user.name,
    length: command.length,
  });

  const normalized=command.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase();
  if (/\b(crea|crear|nuevo|registrar|registra|prepara)\b/.test(normalized) && /\b(pedido|domicilio)\b/.test(normalized)) {
    return res.json({action:"draft_order",reply:"Revisa los datos del borrador antes de crear el pedido.",text:command});
  }
  if (/\b(cuantos|conteo|resumen|pendientes|entregados)\b/.test(normalized)) {
    const day=new Date(Date.now()-5*3600000).toISOString().slice(0,10);
    const start=day+" 05:00:00",end=new Date(Date.parse(day+"T05:00:00Z")+86400000).toISOString().slice(0,19).replace("T"," ");
    const stats=await db.get(`SELECT COUNT(*) AS total,
      COALESCE(SUM(CASE WHEN status='pending' THEN 1 ELSE 0 END),0) AS pending,
      COALESCE(SUM(CASE WHEN status='delivered' THEN 1 ELSE 0 END),0) AS delivered
      FROM orders WHERE created_at>=? AND created_at<?`,[start,end]);
    return res.json({action:null,reply:`Pedidos creados hoy: ${stats.total}. Pendientes: ${stats.pending}. Entregados: ${stats.delivered}.`});
  }
  const result=await processAdminCommand(command);
  if(result.action==="create_order") return res.json({action:"draft_order",text:command,orderData:result.orderData,
    reply:"Revisa los datos del borrador antes de crear el pedido."});
  res.json({
    reply: result.reply,
    action: result.action || null,
    orderData: result.orderData || null,
  });
});

export default router;
