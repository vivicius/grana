import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { firebaseConfig } from "./src/data/firebase-config.ts";

// Só na versão publicada: diz ao navegador de onde o site pode carregar código e com quem pode falar.
// Se algum dia entrar um script estranho na página, o navegador recusa. (No modo de testes o Vite
// precisa de scripts próprios, por isso fica de fora.)
function csp(): Plugin {
  const auth = firebaseConfig.authDomain ? `https://${firebaseConfig.authDomain}` : "";
  const policy = [
    "default-src 'self'",
    "script-src 'self' https://apis.google.com", // login do Google (janela de login)
    "connect-src 'self' https://*.googleapis.com https://api.binance.com wss://stream.binance.com:9443 https://api.alternative.me", // preço ao vivo do Bitcoin (src/data/live.ts)
    `frame-src ${auth} https://accounts.google.com`,
    "img-src 'self' data: blob: https://*.googleusercontent.com",
    "style-src 'self' 'unsafe-inline'",
    "font-src 'self' data:",
    "worker-src 'self'",
    "manifest-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'none'",
    "upgrade-insecure-requests",
  ].join("; ");
  return {
    name: "grana-csp",
    apply: "build",
    transformIndexHtml: () => [{ tag: "meta", attrs: { "http-equiv": "Content-Security-Policy", content: policy }, injectTo: "head-prepend" }],
  };
}

// base "/grana/": o endereço no GitHub Pages é https://vivicius.github.io/grana/
// GRANA_BASE=/ monta para o endereço próprio (https://grana-bdd9a.web.app), que fica na raiz.
const BASE = globalThis.process?.env?.GRANA_BASE || "/grana/";
export default defineConfig(({ command, isPreview }) => ({
  base: command === "build" || isPreview ? BASE : "/",
  plugins: [react(), csp()],
  server: { host: true, port: 5173 },
  build: { chunkSizeWarningLimit: 900 },
}));
