// Avisos no celular (Web Push) para administradores: boletos vencendo, caixas para conferir e despesas para revisar.
// Publicar com "Verify JWT" DESLIGADO: o agendamento diário chama sem login. As outras ações conferem o login aqui dentro.
import { createClient } from "jsr:@supabase/supabase-js@2";
import { gerarVapid, enviarPush } from "./webpush.ts";

const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const resp = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "content-type": "application/json" } });
// identificação do remetente exigida pelos serviços de push (endereço do app; pode trocar pelo segredo VAPID_CONTATO)
const CONTATO = Deno.env.get("VAPID_CONTATO") || "https://financeiro-three-opal.vercel.app";
const brl = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const hojeRecife = () => new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10);
const mais = (iso: string, n: number) => { const d = new Date(iso + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const url = Deno.env.get("SUPABASE_URL")!;
    const db = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
    const corpo = await req.json().catch(() => ({}));
    const acao = String(corpo.acao || "");

    // chaves VAPID: criadas pelo próprio servidor na primeira vez e guardadas em config (ninguém precisa copiar chave)
    const { data: cfgV } = await db.from("config").select("valor").eq("chave", "vapid").maybeSingle();
    let vapid = cfgV ? JSON.parse(cfgV.valor) : null;
    if (!vapid) { vapid = await gerarVapid(); await db.from("config").upsert({ chave: "vapid", valor: JSON.stringify(vapid), atualizado: new Date().toISOString() }); }
    if (acao === "chave") return resp({ publica: vapid.publica });

    const admins = async () => {
      const { data: a } = await db.from("acesso").select("email").in("papel", ["admin", "admin_geral"]);
      return (a || []).map((x: any) => String(x.email).toLowerCase());
    };
    const mandar = async (emails: string[], msg: Record<string, unknown>) => {
      if (!emails.length) return 0;
      const { data: subs } = await db.from("push_inscricoes").select("*").in("email", emails);
      let ok = 0;
      for (const s of subs || []) {
        try {
          const st = await enviarPush(s, msg, vapid, CONTATO);
          if (st === 404 || st === 410) await db.from("push_inscricoes").delete().eq("endpoint", s.endpoint);
          else if (st < 300) ok++;
        } catch (e) { console.error("push", e); }
      }
      return ok;
    };
    const umaVez = async (chave: string) => { const { error } = await db.from("avisos_enviados").insert({ chave }); return !error; };

    // ---------- resumo diário (agendado: 8h de Recife) ----------
    if (acao === "diario") {
      const hoje = hojeRecife(), amanha = mais(hoje, 1);
      if (!(await umaVez("diario-" + hoje))) return resp({ ok: true, ja: true });
      const { data: cs } = await db.from("docs").select("dados").eq("colecao", "comprovantes");
      const L = (cs || []).map((x: any) => x.dados || {}).filter((c: any) => !c.pessoal);
      const ab = L.filter((c: any) => c.situacao === "apagar" && c.venc);
      const venc = ab.filter((c: any) => c.venc < hoje), hj = ab.filter((c: any) => c.venc === hoje), am = ab.filter((c: any) => c.venc === amanha);
      const rev = L.filter((c: any) => c.auto && !c.revisado);
      const soma = (a: any[]) => a.reduce((s, c) => s + (+c.valor || 0), 0);
      const partes: string[] = [];
      if (venc.length) partes.push(`${venc.length} boleto(s) vencido(s) · ${brl(soma(venc))}`);
      if (hj.length) partes.push(`${hj.length} vence(m) hoje · ${brl(soma(hj))}`);
      if (am.length) partes.push(`${am.length} vence(m) amanhã · ${brl(soma(am))}`);
      if (rev.length) partes.push(`${rev.length} despesa(s) para revisar`);
      if (!partes.length) return resp({ ok: true, nada: true });
      const n = await mandar(await admins(), { titulo: venc.length || hj.length ? "Contas a pagar" : "Financeiro", corpo: partes.join("\n"), url: "./#lancamentos", tag: "diario" });
      return resp({ ok: true, enviados: n });
    }

    // ---------- daqui para baixo: precisa estar logado ----------
    const quem = createClient(url, req.headers.get("apikey") ?? Deno.env.get("SUPABASE_ANON_KEY") ?? "", { global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } } });
    const { data: u } = await quem.auth.getUser();
    if (!u || !u.user) return resp({ error: "Entre com sua conta." }, 401);
    const eu0 = String(u.user.email || "").toLowerCase();
    const { data: eu } = await db.from("acesso").select("papel,nome").eq("email", eu0).maybeSingle();
    if (!eu) return resp({ error: "Sem acesso." }, 403);
    const ehAdmin = eu.papel === "admin" || eu.papel === "admin_geral";

    if (acao === "inscrever") {
      if (!ehAdmin) return resp({ error: "Os avisos no celular são só para administradores." }, 403);
      const s = corpo.inscricao || {};
      if (!/^https:\/\//.test(String(s.endpoint || "")) || !s.keys?.p256dh || !s.keys?.auth) return resp({ error: "Inscrição inválida." }, 400);
      const { error } = await db.from("push_inscricoes").upsert({ endpoint: s.endpoint, email: eu0, p256dh: s.keys.p256dh, auth: s.keys.auth, ua: String(corpo.ua || "").slice(0, 200), criado: new Date().toISOString() });
      if (error) throw error;
      return resp({ ok: true });
    }
    if (acao === "remover") {
      await db.from("push_inscricoes").delete().eq("endpoint", String(corpo.endpoint || "")).eq("email", eu0);
      return resp({ ok: true });
    }
    if (acao === "teste") {
      const n = await mandar([eu0], { titulo: "Avisos ligados ✓", corpo: "Você vai receber aqui os boletos vencendo, caixas para conferir e despesas para revisar.", url: "./#painel", tag: "teste" });
      return resp({ ok: true, enviados: n });
    }
    // caixa enviado para conferência (chamado pelo app de quem fez o fechamento)
    if (acao === "caixa") {
      const loja = String(corpo.loja || "").slice(0, 60), dia = String(corpo.dia || "").slice(0, 10);
      if (!(await umaVez(`caixa-${loja}-${dia}-${Date.now() / 600000 | 0}`))) return resp({ ok: true, ja: true });
      const d = /^\d{4}-\d{2}-\d{2}$/.test(dia) ? dia.slice(8) + "/" + dia.slice(5, 7) : dia;
      const n = await mandar((await admins()).filter(e => e !== eu0), { titulo: "Caixa para conferir", corpo: `${loja || "Caixa"} · ${d}, enviado por ${eu.nome || "um responsável"}.`, url: "./#fechamento", tag: "caixa-" + loja + "-" + dia });
      return resp({ ok: true, enviados: n });
    }
    return resp({ error: "Ação inválida." }, 400);
  } catch (e) {
    return resp({ error: String((e as Error)?.message || e) }, 500);
  }
});
