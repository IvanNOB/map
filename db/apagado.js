// ─── Apagado ordenado ────────────────────────────────────────────────────────
// Los módulos que necesitan hacer algo antes de que el proceso muera (por
// ejemplo guardar una copia de seguridad en la nube) se registran aquí.
// Sin esto, el handler de SIGTERM de SQLite saldría antes de tiempo y la copia
// final nunca se completaría.
const shutdownHooks = [];
let shutdownRegistered = false;
let shuttingDown = false;
let cerrarBase = async () => {};

/** Registra una tarea a ejecutar antes de apagar el servidor. */
export function onShutdown(hook) {
  if (typeof hook === "function") shutdownHooks.push(hook);
}

/** Ejecuta los hooks, cierra la base y termina el proceso. */
export async function shutdown(reason = "SIGTERM") {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`[db] ${reason}: guardando lo pendiente...`);

  // Red de seguridad: nunca quedarse colgado más de 25 s (Render corta a los 30 s).
  const hardExit = setTimeout(() => process.exit(0), 25000);
  if (hardExit.unref) hardExit.unref();

  for (const hook of shutdownHooks) {
    try {
      await hook(reason);
    } catch (err) {
      console.error(`[db] Error en el apagado (${reason}):`, err.message);
    }
  }

  try {
    await cerrarBase();
  } catch (_) {
    /* la conexión ya estaba cerrada */
  }
  process.exit(0);
}

/** Escucha las señales de apagado. `cerrar` es lo que cierra la base. */
export function registerShutdownHandlers(cerrar) {
  cerrarBase = cerrar;
  if (shutdownRegistered) return;
  shutdownRegistered = true;
  process.on("SIGTERM", () => { shutdown("SIGTERM"); });
  process.on("SIGINT", () => { shutdown("SIGINT"); });
}
