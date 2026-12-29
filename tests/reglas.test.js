import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { revisar } from "../scripts/verificar.mjs";
import { construir, aviso } from "../scripts/construir.mjs";

const raiz = new URL("..", import.meta.url).pathname;

test("las reglas de CLAUDE.md se cumplen", () => {
  assert.deepEqual(revisar(), []);
});

test("cada archivo generado es el aviso más sus partes en orden", () => {
  const salidas = construir();
  assert.ok(salidas.length >= 14);
  for (const s of salidas) {
    if (s.ruta.endsWith(".html")) {
      assert.match(s.texto, /^<!DOCTYPE html>/i);
      assert.ok(s.texto.endsWith("</html>\n" + aviso("html")));
    } else {
      assert.match(s.texto, /^\/\* Generado por scripts\/construir\.mjs/);
    }
    assert.equal(readFileSync(s.ruta, "utf8"), s.texto);
  }
});

test("la APK toma la version de version.json y rechaza una version mal escrita", () => {
  const dir = mkdtempSync(join(tmpdir(), "version-"));
  const gradle = join(dir, "build.gradle");
  writeFileSync(gradle, 'defaultConfig {\n  versionCode 1\n  versionName "1.0"\n}\n');
  writeFileSync(join(dir, "ok.json"), JSON.stringify({ version: "1.2.0", versionCode: 4 }));
  execFileSync(process.execPath, ["mobile/patch-version.mjs", gradle, join(dir, "ok.json")], { cwd: raiz });
  assert.match(readFileSync(gradle, "utf8"), /versionCode 4\n\s*versionName "1\.2\.0"/);

  writeFileSync(join(dir, "mal.json"), JSON.stringify({ version: "1.2", versionCode: 5 }));
  const r = spawnSync(process.execPath, ["mobile/patch-version.mjs", gradle, join(dir, "mal.json")], { cwd: raiz });
  assert.equal(r.status, 1);
  assert.match(readFileSync(gradle, "utf8"), /versionCode 4/);
});

test("las rutas de pedidos quedan en el mismo orden: /stats antes de /:id", async () => {
  process.env.NODE_ENV ??= "test";
  const { default: crear } = await import("../src/orders.js");
  const router = crear({ to: () => ({ emit() {} }) });
  const rutas = router.stack.map((c) => Object.keys(c.route.methods)[0] + " " + c.route.path);
  assert.deepEqual(rutas, [
    "get /", "get /stats", "get /:id/route", "post /:id/proof", "get /:id/proof", "get /:id",
    "post /", "put /:id", "post /:id/assign", "post /:id/accept", "post /:id/auto-assign",
    "post /:id/status", "post /auto-clean", "post /clear-selected", "post /clear", "delete /:id",
  ]);
});
