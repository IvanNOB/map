// Dependencias de servidor de disco o de Firebase que no se pueden usar en el LAB.
export default function unavailable() { throw Error("Servicio externo deshabilitado en LAB"); }
export const initializeApp = unavailable, getFirestore = unavailable, cert = unavailable;
export const applicationDefault = unavailable, getApps = unavailable, getApp = unavailable;
