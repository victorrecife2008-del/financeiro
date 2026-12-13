import { createClient } from "jsr:@supabase/supabase-js@2";
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const MODELOS: Record<string, { model: string; max_tokens: number }> = { quick: { model: "claude-haiku-5-5", max_tokens: 8000 }, default: { model: "claude-sonnet-5-5", max_tokens: 16000 } };
const resp = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "content-type": "application/json" } });
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const sb = createClient(Deno.env.get("SUPABASE_URL")!, (req.headers.get("apikey") ?? Deno.env.get("SUPABASE_ANON_KEY") ?? ""), { global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } } });
    const { data: u } = await sb.auth.getUser();
    if (!u || !u.user) return resp({ error: "Entre com sua conta." }, 401);
    const { data: ok } = await sb.rpc("liberado");
    if (!ok) return resp({ error: "Seu e-mail não tem acesso." }, 403);
    const corpo = await req.json();
    const prompt = corpo.prompt;
    const images = Array.isArray(corpo.images) ? corpo.images : [];
    if (typeof prompt !== "string" || !prompt || prompt.length > 300000) return resp({ error: "Pedido inválido." }, 400);
    if (images.length > 4 || images.some((i: unknown) => typeof i !== "string" || (i as string).length > 8000000)) return resp({ error: "Imagens inválidas." }, 400);
    const cfg = MODELOS[corpo.tier] ?? MODELOS.default;
    const content = [...images.map((data: string) => ({ type: "image", source: { type: "base64", media_type: "image/jpeg", data } })), { type: "text", text: prompt + "\n\nResponda somente com o JSON pedido, sem texto antes ou depois." }];
    const r = await fetch("https://api.anthropic.com/v1/messages", { method: "POST", headers: { "x-api-key": Deno.env.get("ANTHROPIC_API_KEY") ?? "", "anthropic-version": "2023-06-01", "content-type": "application/json" }, body: JSON.stringify({ model: cfg.model, max_tokens: cfg.max_tokens, messages: [{ role: "user", content }] }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) {
      if (r.status === 429 || r.status === 529) return resp({ error: "Muitas leituras seguidas. Tente daqui a pouco." }, 429);
      return resp({ error: (j.error && j.error.message) || "Falha na leitura automática." }, 502);
    }
    const text = (j.content ?? []).filter((c: { type: string }) => c.type === "text").map((c: { text: string }) => c.text).join("");
    return resp({ text, truncated: j.stop_reason === "max_tokens" });
  } catch (e) {
    return resp({ error: String(e) }, 500);
  }
});
