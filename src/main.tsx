import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource/archivo-black/400.css";
import "@fontsource-variable/inter";
import "./ui/theme.css";
import App from "./App.tsx";
import { ErrorBoundary } from "./ui/ErrorBoundary.tsx";

// tema salvo antes de desenhar (evita piscar branco no modo escuro)
const t = localStorage.getItem("grana2:theme") ?? "auto";
document.documentElement.dataset.theme = t === "auto" ? (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light") : t;

// Dentro de uma moldura de outro site (golpe de clique escondido): não desenha nada.
if (window.top !== window.self) {
  document.body.textContent = "O Grana só abre no próprio endereço.";
} else {
  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      <ErrorBoundary><App /></ErrorBoundary>
    </StrictMode>,
  );
}

if ("serviceWorker" in navigator && import.meta.env.PROD) {
  navigator.serviceWorker.register(import.meta.env.BASE_URL + "sw.js").catch(() => { /* navegador sem suporte: o app segue funcionando, só sem modo offline */ });
}
