// Configuração web do Firebase. Ela é pública por natureza (identifica o projeto, não dá acesso):
// quem protege os dados são as regras em firebase/firestore.rules, que só liberam a sua conta.
// Enquanto `apiKey` estiver vazio, o app roda em "modo demonstração", com os dados só neste navegador.
export const firebaseConfig = {
  apiKey: "AIzaSyAFAw8zdxMIsWP7QbSzN3SaiWP_jVOzNPI",
  authDomain: "grana-bdd9a.firebaseapp.com",
  projectId: "grana-bdd9a",
  storageBucket: "grana-bdd9a.firebasestorage.app",
  messagingSenderId: "824246667972",
  appId: "1:824246667972:web:6ac80c1ebe64ef02b45791",
};

/** Chave pública VAPID do Cloud Messaging (Configurações do projeto > Cloud Messaging > Web Push). */
export const vapidKey = "BKd9TgaWN1qLqNY1KHEf2eLKY7SuZl1aIbeIblvu4QfiZhZEYQcxt6CaoOlM0UDEzFN4ZLolXztCNKSjaEbGw2k";

export const hasFirebase = () => !!firebaseConfig.apiKey;
