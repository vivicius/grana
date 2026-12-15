// Sobe o site em modo de desenvolvimento: http://127.0.0.1:5173
// (--configLoader native evita um laço de reinício do Vite no Windows)
const web = new Deno.Command(Deno.execPath(), {
  args: ["run", "-A", "npm:vite", "--host", "127.0.0.1", "--port", "5173", "--strictPort", "--configLoader", "native"],
}).spawn();
Deno.addSignalListener("SIGINT", () => { try { web.kill(); } catch { /* já parou */ } Deno.exit(0); });
await web.status;
