import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { once } from "node:events";
import { resolve } from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import assert from "node:assert/strict";

const probe=createServer();
probe.listen(8793,"127.0.0.1");
await once(probe,"listening");
await new Promise(done=>probe.close(done));
const env = { CI:"true", WRANGLER_SEND_METRICS:"false" };
for (const k of ["PATH","Path","HOME","TMPDIR","TEMP","TMP","SystemRoot","USERPROFILE","APPDATA","LOCALAPPDATA"])
  if (process.env[k]) env[k]=process.env[k];
const panel=process.argv[2]==="panel";
const args = ["dev","--local","--ip","127.0.0.1","--port","8793",
  "--config",panel?"cloudflare/panel/.build/wrangler.ci.jsonc":"cloudflare/panel/wrangler.lab.jsonc"];
const worker = spawn(process.execPath,[resolve("node_modules/wrangler/bin/wrangler.js"),...args],
  {stdio:"inherit",env,detached:process.platform!=="win32"});
const exit = once(worker,"exit");
try {
  let healthy=false;
  for (let i=0;i<120;i++) {
    if (worker.exitCode !== null) break;
    const body = await fetch("http://127.0.0.1:8793/health",{signal:AbortSignal.timeout(2000)})
      .then(r=>r.text(),()=>"");
    if (body==="PANEL_LAB") { healthy=true; break; }
    if (body) throw Error("workerd no inició el LAB");
    await pause(250);
  }
  assert.ok(healthy,"motor de Cloudflare local no disponible");
  const test=spawn(process.execPath,panel?["cloudflare/panel/.build/operations.mjs"]:["--test","cloudflare/panel/workerd.test.mjs"],{stdio:"inherit",env});
  assert.equal((await once(test,"exit"))[0],0);
} finally {
  if(worker.exitCode===null) {
    if(process.platform==="win32") {
      const killer=spawn("taskkill",["/T","/F","/PID",String(worker.pid)]);
      await once(killer,"exit");
    } else process.kill(-worker.pid,"SIGTERM");
  }
  await Promise.race([exit,pause(3000)]);
  if(worker.exitCode===null && worker.signalCode===null && process.platform!=="win32") process.kill(-worker.pid,"SIGKILL");
}
