// Função "claude": recebe o texto (e fotos) de um documento, pergunta à API do Claude
// e devolve a resposta. A chave da API fica guardada como segredo no Firebase,
// nunca no navegador.
const { onCall, HttpsError } = require("firebase-functions/v2/https");
const { defineSecret } = require("firebase-functions/params");
const admin = require("firebase-admin");

admin.initializeApp();
const ANTHROPIC_API_KEY = defineSecret("ANTHROPIC_API_KEY");

// Modelos usados (troque aqui se quiser outro).
const MODELOS = {
  quick: { model: "claude-haiku-5-5", max_tokens: 8000 },    // comprovantes simples
  default: { model: "claude-sonnet-5-5", max_tokens: 16000 } // extratos, fotos, notas
};

exports.claude = onCall(
  { secrets: [ANTHROPIC_API_KEY], region: "southamerica-east1", timeoutSeconds: 300, memory: "512MiB", maxInstances: 5 },
  async (req) => {
    const t = req.auth && req.auth.token;
    if (!t || !t.email || t.email_verified !== true) throw new HttpsError("unauthenticated", "Entre com sua conta.");
    const acesso = await admin.firestore().doc("config/acesso").get();
    if (!(acesso.get("emails") || []).includes(t.email)) throw new HttpsError("permission-denied", "Seu e-mail não tem acesso.");

    const { prompt, images = [], tier = "default" } = req.data || {};
    if (typeof prompt !== "string" || !prompt || prompt.length > 300000) throw new HttpsError("invalid-argument", "Pedido inválido.");
    if (!Array.isArray(images) || images.length > 4 || images.some(i => typeof i !== "string" || i.length > 8000000)) throw new HttpsError("invalid-argument", "Imagens inválidas.");

    const content = [
      ...images.map(data => ({ type: "image", source: { type: "base64", media_type: "image/jpeg", data } })),
      { type: "text", text: prompt + "\n\nResponda somente com o JSON pedido, sem texto antes ou depois." }
    ];
    const cfg = MODELOS[tier] || MODELOS.default;

    const r = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "x-api-key": ANTHROPIC_API_KEY.value(), "anthropic-version": "2023-06-01", "content-type": "application/json" },
      body: JSON.stringify({ model: cfg.model, max_tokens: cfg.max_tokens, messages: [{ role: "user", content }] })
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) {
      console.error("Erro da API do Claude", r.status, j && j.error);
      if (r.status === 429 || r.status === 529) throw new HttpsError("resource-exhausted", "Muitas leituras seguidas. Tente daqui a pouco.");
      throw new HttpsError("internal", (j.error && j.error.message) || "Falha na leitura automática.");
    }
    const text = (j.content || []).filter(c => c.type === "text").map(c => c.text).join("");
    return { text, truncated: j.stop_reason === "max_tokens" };
  }
);
