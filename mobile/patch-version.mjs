// Pone en android/app/build.gradle la versión de public/apk/version.json.
// Sin esto Capacitor deja versionCode 1 en todas las APK y Android no
// distingue una actualización de la anterior.
import { readFileSync, writeFileSync, existsSync } from "fs";

const gradle = process.argv[2] || "android/app/build.gradle";
const datos = process.argv[3] || "../public/apk/version.json";

if (!existsSync(gradle)) {
  console.error("No se encontro " + gradle);
  process.exit(1);
}

const { version, versionCode } = JSON.parse(readFileSync(datos, "utf8"));
if (!/^\d+\.\d+\.\d+$/.test(version || "")) {
  console.error("version debe ser como 1.2.0 y llego: " + version);
  process.exit(1);
}
if (!Number.isInteger(versionCode) || versionCode < 1) {
  console.error("versionCode debe ser un entero mayor que 0 y llego: " + versionCode);
  process.exit(1);
}

let texto = readFileSync(gradle, "utf8");
const antes = texto;
texto = texto.replace(/versionCode\s+\d+/, "versionCode " + versionCode);
texto = texto.replace(/versionName\s+"[^"]*"/, 'versionName "' + version + '"');

if (!/versionCode\s+\d+/.test(antes) || !/versionName\s+"/.test(antes)) {
  console.error("No se encontraron versionCode y versionName en " + gradle);
  process.exit(1);
}

writeFileSync(gradle, texto);
console.log("Version " + version + " (codigo " + versionCode + ")");
