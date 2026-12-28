// Porta de entrada do app de ESTOQUE (Pizzaria Matuta) para o Financeiro.
// O app de estoque é outro app, com outro banco (Firebase). Quando a loja confere uma entrega com nota e boleto,
// ele chama esta função com o token de login do Firebase de quem conferiu. A função confere o token e grava a
// conta a pagar na coleção "comprovantes" (a mesma das despesas), com os PDFs no espaço "arquivos".
// Publicar com "Verify JWT" DESLIGADO (o token que chega é do Firebase, não do Supabase): ele é conferido aqui.
import { createClient } from "jsr:@supabase/supabase-js@2";
import { createRemoteJWKSet, jwtVerify } from "https://esm.sh/jose@5.9.6";

const PROJETO_FIREBASE = "progra-de-etiquetas";
const JWKS = createRemoteJWKSet(new URL("https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com"));
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-firebase-token", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const resp = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "content-type": "application/json" } });
const CAT_PADRAO = "Insumos e mercadorias › Mercadorias e insumos";
const CNPJ_PADRAO: [RegExp, string][] = [[/boa viagem|pizzaria matuta$|^matuta$/, "26135660000173"], [/casa forte|zona norte/, "26135660000416"], [/caxanga/, "26135660000335"], [/piedade/, "26135660000254"], [/olinda/, "26135660000505"]];
const semAc = (x: unknown) => String(x || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
const dig = (x: unknown) => String(x || "").replace(/\D/g, "");
const kFav = (x: unknown) => semAc(x).replace(/\W/g, "");

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return resp({ error: "Use POST." }, 405);
  try {
    // 1) quem chamou: token do Firebase do app de estoque
    const tok = req.headers.get("x-firebase-token") || "";
    if (!tok) return resp({ error: "Sem login do app de estoque." }, 401);
    let quem: Record<string, unknown>;
    try {
      const { payload } = await jwtVerify(tok, JWKS, { issuer: "https://securetoken.google.com/" + PROJETO_FIREBASE, audience: PROJETO_FIREBASE });
      quem = payload as Record<string, unknown>;
    } catch (_e) { return resp({ error: "Login do app de estoque inválido ou vencido." }, 401); }

    const svc = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
    const corpo = await req.json();
    const p = corpo.pedido || {};
    const pid = String(p.id || "").replace(/[^\w-]/g, "").slice(0, 80);
    if (!pid) return resp({ error: "Pedido sem identificação." }, 400);
    const id = "est-" + pid;
    const { data: atual } = await svc.from("docs").select("dados").eq("colecao", "comprovantes").eq("id", id).maybeSingle();
    const velho = (atual && atual.dados) || null;
    const agora = new Date().toLocaleString("pt-BR", { timeZone: "America/Recife" });

    // 2) conferência desfeita na loja
    if (corpo.acao === "desfazer") {
      if (!velho) return resp({ ok: true, nada: true });
      if (velho.situacao === "apagar" && !velho.revisado) { await svc.from("docs").delete().eq("colecao", "comprovantes").eq("id", id); return resp({ ok: true, removida: true }); }
      const d = { ...velho, estoqueDesfeito: { em: agora, por: String(corpo.por || quem.email || "") } };
      await svc.from("docs").upsert({ colecao: "comprovantes", id, dados: d, atualizado: new Date().toISOString() });
      return resp({ ok: true, marcada: true });
    }

    // 3) arquivos (boleto e nota) para o espaço privado "arquivos"
    const subir = async (a: { nome?: string; tipo?: string; base64?: string } | null) => {
      if (!a || !a.base64) return null;
      const bin = Uint8Array.from(atob(a.base64), (c) => c.charCodeAt(0));
      if (bin.length > 15 * 1024 * 1024) throw new Error("Arquivo grande demais.");
      const d = new Date(), pasta = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0");
      const nome = String(a.nome || "arquivo").normalize("NFD").replace(/[^\w.\-]+/g, "_").slice(-80);
      const caminho = `${pasta}/${crypto.randomUUID()}-${nome}`;
      const { error } = await svc.storage.from("arquivos").upload(caminho, bin, { contentType: a.tipo || "application/octet-stream" });
      if (error) throw error;
      return { id: "sb:" + caminho, nome: a.nome || nome };
    };
    const bol = await subir(corpo.boleto && corpo.boleto.arquivo);
    const nfa = await subir(corpo.nf && corpo.nf.arquivo);

    // 4) loja (centro de custo) pelo CNPJ da loja que recebeu
    const lerCad = async (k: string) => { const { data } = await svc.from("docs").select("dados").eq("colecao", "cadastros").eq("id", k).maybeSingle(); return (data && data.dados) || {}; };
    let centros: string[] = (await lerCad("centros")).lista || [];
    if (!centros.length) {
      const { data } = await svc.from("docs").select("dados").eq("colecao", "entradas").limit(2000);
      const m: Record<string, string> = {}; (data || []).forEach((r: { dados: Record<string, string> }) => { const e = r.dados; if (e.tipo === "venda" && e.loja) m[e.loja] = e.lojaNome || ("Loja " + e.loja); });
      centros = Object.values(m);
    }
    const lojaCnpj: Record<string, string> = (await lerCad("lojas")).cnpj || {};
    const cnpjDe = (n: string) => lojaCnpj[n] !== undefined ? dig(lojaCnpj[n]) : ((CNPJ_PADRAO.find(([r]) => r.test(semAc(n))) || [null, ""])[1] as string);
    const cnpjLoja = dig(p.lojaCnpj);
    const cc = (cnpjLoja && centros.find((n) => cnpjDe(n) === cnpjLoja)) || centros.find((n) => semAc(n).includes(semAc(p.loja))) || "";

    // 5) memória por fornecedor (mesma regra do app: última despesa revisada do mesmo CNPJ ou nome)
    const favDoc = dig(corpo.nf && corpo.nf.cnpj).slice(0, 14), fav = String(p.fornecedor || "").slice(0, 120);
    let memo: Record<string, unknown> | null = null;
    {
      let q = svc.from("docs").select("dados").eq("colecao", "comprovantes").neq("id", id).limit(200);
      q = favDoc ? q.eq("dados->>favDoc", favDoc) : q.ilike("dados->>fav", fav || "-");
      const { data } = await q;
      const L = (data || []).map((r: { dados: Record<string, unknown> }) => r.dados).filter((c) => (c.revisado || !c.auto) && (favDoc || kFav(c.fav) === kFav(fav)));
      L.sort((a, b) => String(b.editado || b.criado || "").localeCompare(String(a.editado || a.criado || "")));
      memo = L[0] || null;
    }

    // 6) monta a despesa (conta a pagar) como o app financeiro grava
    const b = corpo.boleto || {}, nf = corpo.nf || {}, sem = !!b.semBoleto;
    const valor = Math.round((Number(b.valor) || Number(corpo.valorNota) || Number(p.valor) || 0) * 100) / 100;
    const hoje = new Date().toLocaleDateString("sv-SE", { timeZone: "America/Recife" });
    // forma de pagamento dita na conferência: boleto, cartão, pix ou dinheiro (com a data)
    const pg = (p.pagamento && typeof p.pagamento === "object") ? p.pagamento : {}, fp = String(pg.forma || "");
    const FORMA: Record<string, string> = { boleto: "boleto", cartao: "cartao", pix: "pix", dinheiro: "outro" };
    const dataPg = /^\d{4}-\d{2}-\d{2}$/.test(String(pg.vencimento || "")) ? String(pg.vencimento) : "";
    const venc = /^\d{4}-\d{2}-\d{2}$/.test(String(b.vencimento || "")) ? b.vencimento : (dataPg || (sem ? "" : hoje));
    const forma = FORMA[fp] || (sem ? "outro" : "boleto");
    const pago = fp && fp !== "boleto" ? (fp === "dinheiro" || (fp === "pix" && (!venc || venc <= hoje))) : sem;
    const emisNf = /^\d{4}-\d{2}-\d{2}$/.test(String(nf.emissao || "")) ? String(nf.emissao) : "";
    const NOMEPG: Record<string, string> = { cartao: "Cartão", pix: "Pix", dinheiro: "Dinheiro" };
    const comp = String((venc || hoje)).slice(0, 7);
    const desc = ("Pedido nº " + (p.numero || "") + " · " + (p.resumo || fav)).slice(0, 160);
    const nfStatus = nf.semNota ? "sem" : (nf.numero || nfa ? "com" : "pendente");
    const base: Record<string, unknown> = {
      forma, situacao: pago ? "pago" : "apagar", data: pago ? (venc && venc <= hoje ? venc : hoje) : "", emissao: emisNf, venc, valor, fav, favDoc,
      desc, tipo: (memo && memo.tipo) || "Despesa", cat: (memo && memo.cat) || CAT_PADRAO, comp, cc: cc || (memo && memo.cc) || "", rateio: cc ? null : ((memo && memo.rateio) || null),
      pessoal: false, conta: pago ? "outra" : "itau", contaP: "", origem: "", origObs: "",
      obs: ["Recebido por " + (p.recebidoPor || quem.email || "") + (p.recebidoEm ? " em " + new Date(p.recebidoEm).toLocaleString("pt-BR", { timeZone: "America/Recife" }) : ""), p.entrada ? "Entrada no estoque: " + p.entrada : "", NOMEPG[fp] ? "Pagamento na loja: " + NOMEPG[fp] + (fp === "cartao" ? " · vence " + venc.split("-").reverse().join("/") : "") + (pago ? ": confira a conta que pagou." : "") : (sem ? "Pago na hora na loja (sem boleto): confira a conta que pagou." : "")].filter(Boolean).join(" · ").slice(0, 500),
      arq: bol ? bol.id : "", arqNome: bol ? bol.nome : "", arqTipo: bol ? "Boleto" : "", linha: String(b.linha || "").slice(0, 60),
      nfStatus, nfTipo: nfStatus === "com" ? "NF-e" : "", nfNum: String(nf.numero || ""), nfData: emisNf, nfValor: Number(corpo.valorNota) || 0, nfChave: dig(nf.chave).slice(0, 44), nfMotivo: nf.semNota ? "Fornecedor não emitiu" : "",
      nfArq: nfa ? nfa.id : "", nfArqNome: nfa ? nfa.nome : "",
      auto: true, revisado: false, dup: false, memo: !!memo, criado: agora,
      estoque: { pedidoId: pid, numero: String(p.numero || ""), loja: String(p.loja || ""), recebidoPor: String(p.recebidoPor || ""), recebidoEm: String(p.recebidoEm || ""), enviadoPor: String(quem.email || ""), em: agora },
    };
    let d: Record<string, unknown>;
    if (velho && (velho.revisado || velho.situacao === "pago")) {
      // já revisada ou paga no financeiro: não mexe no que você ajustou, só completa arquivos e nota
      d = { ...velho, estoque: base.estoque, estoqueDesfeito: null };
      if (bol) { d.arq = bol.id; d.arqNome = bol.nome; d.arqTipo = "Boleto"; }
      if (nfa) { d.nfArq = nfa.id; d.nfArqNome = nfa.nome; }
      if (!velho.nfNum && base.nfNum) { d.nfNum = base.nfNum; d.nfChave = base.nfChave; d.nfStatus = "com"; }
    } else {
      d = { ...base };
      if (velho) { if (!bol) { d.arq = velho.arq || ""; d.arqNome = velho.arqNome || ""; d.arqTipo = velho.arqTipo || ""; } if (!nfa) { d.nfArq = velho.nfArq || ""; d.nfArqNome = velho.nfArqNome || ""; } d.criado = velho.criado || agora; }
    }
    const { error } = await svc.from("docs").upsert({ colecao: "comprovantes", id, dados: JSON.parse(JSON.stringify(d)), atualizado: new Date().toISOString() });
    if (error) throw error;
    return resp({ ok: true, id, cc: d.cc, cat: d.cat });
  } catch (e) {
    return resp({ error: String((e as Error)?.message || e) }, 500);
  }
});
