// Notificações no celular (Firebase Cloud Messaging, Web Push). Quem envia é o robô do GitHub.
import { firebase } from "./firestore.ts";
import { vapidKey } from "./firebase-config.ts";

export async function enablePush(): Promise<string> {
  const { getMessaging, getToken, isSupported } = await import("firebase/messaging");
  if (!(await isSupported())) throw new Error("Este navegador não aceita notificações. No Android, use o Chrome.");
  if (!vapidKey) throw new Error("Falta a chave VAPID em firebase-config.ts.");
  const perm = await Notification.requestPermission();
  if (perm !== "granted") throw new Error("Você não liberou as notificações. Dá para liberar nas configurações do site no Chrome.");
  const reg = await navigator.serviceWorker.register(import.meta.env.BASE_URL + "sw.js");
  await navigator.serviceWorker.ready;
  return getToken(getMessaging(firebase().app), { vapidKey, serviceWorkerRegistration: reg });
}
