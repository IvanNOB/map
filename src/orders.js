import { Router } from "express";
import { crearAyudas } from "./orders/ayudas.js";
import { registrarConsultas } from "./orders/consultas.js";
import { registrarCrear } from "./orders/crear.js";
import { registrarAsignar } from "./orders/asignar.js";
import { registrarEstado } from "./orders/estado.js";

/**
 * Orders router factory.
 * Receives the Socket.IO `io` instance so it can emit real-time events.
 */
export default function createOrdersRouter(io) {
  const router = Router();
  const ayudas = crearAyudas(io);

  // El orden importa: /stats va antes de /:id.
  registrarConsultas(router, io, ayudas);
  registrarCrear(router, io, ayudas);
  registrarAsignar(router, io, ayudas);
  registrarEstado(router, io, ayudas);

  return router;
}
