import { spawn } from "node:child_process";
import { createInterface } from "node:readline";

// Run in the offline namespace, via Docker stdio. Only three fixed loopback
// services can be addressed. Never pass tokens or request bodies as arguments.
const relay = String.raw`
const lines = require("node:readline").createInterface({input:process.stdin});
const ports = {auth:9999,rest:3000,storage:5000};
lines.on("line",async line=>{
  const {id,route,path,method,headers,body} = JSON.parse(line);
  try {
    const url = "http://127.0.0.1:"+ports[route]+path;
    const r=await fetch(url,{method,headers,body,redirect:"error",signal:AbortSignal.timeout(10000)});
    const result={id,status:r.status,headers:[...r.headers],body:await r.text()};
    process.stdout.write(JSON.stringify(result)+"\n");
  } catch {process.stdout.write(JSON.stringify({id})+"\n");}
});
`;

export function openTransport(daemon: string[], env: NodeJS.ProcessEnv, storage: string, origin: string) {
  const worker = spawn("docker", [...daemon, "exec", "-i", storage, "node", "-e", relay], {
    env,
    shell: false,
    windowsHide: true,
    stdio: ["pipe", "pipe", "ignore"],
  });
  const original = globalThis.fetch;
  const pending = new Map<number, (value?: Response) => void>();
  let next = 0,
    closed = false;
  function stop() {
    closed = true;
    for (const settle of pending.values()) settle();
    pending.clear();
  }
  worker.on("error", stop);
  worker.on("close", stop);
  worker.stdin.on("error", stop);
  createInterface({ input: worker.stdout }).on("line", (line) => {
    try {
      const { id, status, headers, body } = JSON.parse(line);
      pending.get(id)?.(status ? new Response(body || null, { headers, status }) : undefined);
    } catch {
      stop();
    }
  });
  globalThis.fetch = async (input, init) => {
    const request = new Request(input, init);
    const url = new URL(request.url);
    const parsed = /^\/(auth|rest|storage)\/v1(\/.*)$/.exec(url.pathname);
    if (closed || url.origin !== origin || !parsed) throw Error("Offline request denied");
    const id = next++;
    const body = request.body ? await request.text() : undefined;
    const json = JSON.stringify({
      id,
      route: parsed[1],
      path: parsed[2] + url.search,
      method: request.method,
      headers: Object.fromEntries(request.headers),
      body,
    });
    return new Promise<Response>((resolve, reject) => {
      const timeout = setTimeout(() => pending.get(id)?.(), 15000);
      pending.set(id, (result) => {
        clearTimeout(timeout);
        pending.delete(id);
        if (result) resolve(result);
        else reject(Error("Offline service unavailable"));
      });
      worker.stdin.write(json + "\n");
    });
  };
  return {
    close() {
      globalThis.fetch = original;
      stop();
      worker.stdin.end();
    },
  };
}
