import { COLLECTION, INTERVAL_MS } from "./ajustes.js";
import { estado, stats } from "./estado.js";
import logger from "../../src/config/logger.js";

// ─── Credenciales y conexión con Firestore ───────────────────────────────────

function readCredentials() {
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  if (raw && raw.trim()) {
    const text = raw.trim().startsWith("{")
      ? raw.trim()
      : Buffer.from(raw.trim(), "base64").toString("utf8");
    try {
      return { kind: "cert", value: JSON.parse(text) };
    } catch (err) {
      logger.error("FIREBASE_SERVICE_ACCOUNT_JSON no es un JSON válido", { error: err.message });
      return null;
    }
  }

  const projectId = process.env.FIREBASE_PROJECT_ID;
  const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
  let privateKey = process.env.FIREBASE_PRIVATE_KEY;
  if (projectId && clientEmail && privateKey) {
    // Los paneles de hosting no admiten saltos de línea reales: se guardan como "\n".
    privateKey = privateKey.replace(/\\n/g, "\n");
    return { kind: "cert", value: { projectId, clientEmail, privateKey } };
  }

  if (process.env.GOOGLE_APPLICATION_CREDENTIALS) {
    return { kind: "adc", value: process.env.GOOGLE_APPLICATION_CREDENTIALS };
  }
  return null;
}

/** Carga firebase-admin dinámicamente para que la app arranque aunque falte. */
async function loadFirestore() {
  const appModule = await import("firebase-admin/app");
  const firestoreModule = await import("firebase-admin/firestore");

  const initializeApp = appModule.initializeApp || appModule.default?.initializeApp;
  const getApps = appModule.getApps || appModule.default?.getApps;
  const cert = appModule.cert || appModule.default?.cert;
  const applicationDefault = appModule.applicationDefault || appModule.default?.applicationDefault;
  const getFirestore = firestoreModule.getFirestore || firestoreModule.default?.getFirestore;

  if (!initializeApp || !getFirestore) throw new Error("firebase-admin no expone initializeApp/getFirestore");

  const apps = typeof getApps === "function" ? getApps() : [];
  let app = apps[0];
  if (!app) {
    const credentials = readCredentials();
    if (credentials.kind === "cert" && typeof cert === "function") {
      app = initializeApp({ credential: cert(credentials.value) });
    } else if (credentials.kind === "adc" && typeof applicationDefault === "function") {
      app = initializeApp({ credential: applicationDefault() });
    } else {
      app = initializeApp();
    }
  }

  const store = getFirestore(app);
  try {
    store.settings({ ignoreUndefinedProperties: true });
  } catch (_) {
    /* settings() solo se puede llamar antes del primer uso */
  }
  return store;
}

/**
 * Prepara la conexión con Firestore. Nunca lanza: si falla, las copias quedan
 * desactivadas y el servidor sigue funcionando con la base local/Postgres.
 * @returns {Promise<boolean>}
 */
export async function initBackup() {
  if (estado.initTried) return estado.enabled;
  estado.initTried = true;

  const flag = String(process.env.FIRESTORE_BACKUP_ENABLED ?? "").toLowerCase();
  if (["0", "false", "no", "off"].includes(flag)) {
    logger.info("Copias en Firestore desactivadas (FIRESTORE_BACKUP_ENABLED)");
    return false;
  }
  if (!readCredentials()) {
    logger.info("Sin credenciales de Firebase: las copias en Firestore están desactivadas");
    return false;
  }

  try {
    estado.firestore = await loadFirestore();
    estado.enabled = true;
    stats.enabled = true;
    logger.info("Copias en Firestore activadas", {
      collection: COLLECTION,
      everyMinutes: INTERVAL_MS / 60_000,
      backend: stats.backend,
    });
  } catch (err) {
    estado.enabled = false;
    stats.last_error = err.message;
    logger.error("No se pudo inicializar Firestore", { error: err.message });
  }
  return estado.enabled;
}

export function metaRef() {
  return estado.firestore.collection(COLLECTION).doc("meta");
}

export function chunkRef(generation, index) {
  return estado.firestore
    .collection(COLLECTION)
    .doc(`chunk_${generation}_${String(index).padStart(5, "0")}`);
}
