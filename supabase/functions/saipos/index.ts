// Sincroniza vendas da API de Dados da Saipos com a aba Vendas.
// O token fica só no segredo SAIPOS_TOKEN do Supabase (nunca vai para o app).
// Ações:
//   { acao: "sincronizar", de: "AAAA-MM-DD", ate: "AAAA-MM-DD" }  -> quem pode editar Vendas (ou o agendamento diário)
//   { acao: "diagnostico", de, ate }                              -> só administradores; mostra nomes de campos, sem dados de clientes
import { createClient } from "jsr:@supabase/supabase-js@2";

const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-agendamento", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const resp = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "content-type": "application/json" } });
const BASE = "https://data.saipos.io/v1";
const r2 = (n: number) => Math.round((+n || 0) * 100) / 100;
const sem = (s: unknown) => String(s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
const DIA = 864e5;
const iso = (d: Date) => d.toISOString().slice(0, 10);

// ---------- chamada à Saipos (descobre sozinha o formato do cabeçalho do token) ----------
let modoAuth = "", tokenCfg = "";
async function saipos(caminho: string, params: Record<string, string>) {
  const token = (tokenCfg || Deno.env.get("SAIPOS_TOKEN") || "").trim();
  if (!token) throw new Error("O token da Saipos ainda não foi cadastrado. Um administrador cola o token em Usuários › Integração Saipos.");
  const url = BASE + caminho + "?" + new URLSearchParams(params);
  const modos: [string, Record<string, string>][] = [
    ["bearer", { Authorization: "Bearer " + token.replace(/^Bearer\s+/i, "") }],
    ["raw", { Authorization: token }],
    ["token", { token }],
  ];
  const lista = modoAuth ? modos.filter(m => m[0] === modoAuth) : modos;
  let ultimo = "";
  for (const [nome, h] of lista) {
    for (let tent = 0; tent < 4; tent++) {
      const r = await fetch(url, { headers: { ...h, accept: "application/json" } });
      if (r.status === 429 || r.status >= 500) { await new Promise(ok => setTimeout(ok, 1500 * (tent + 1))); ultimo = `${r.status}`; continue; }
      if (r.status === 401 || r.status === 403) { ultimo = `${r.status} ${(await r.text()).slice(0, 200)}`; break; }
      const txt = await r.text();
      if (!r.ok) throw new Error(`Saipos respondeu ${r.status}: ${txt.slice(0, 300)}`);
      modoAuth = nome;
      const j = JSON.parse(txt);
      if (!j) return []; // a Saipos responde "null" quando não há nada no período
      return Array.isArray(j) ? j : (j.data || j.sales || j.result || j.items || []);
    }
  }
  throw new Error("A Saipos recusou o token (" + ultimo + "). Confira o token cadastrado.");
}

const fmt = (d: string, fim: boolean) => `${d} ${fim ? "23:59:59" : "00:00:00"}`;
async function buscarVendas(de: string, ate: string) {
  const todas: any[] = [];
  let ini = new Date(de + "T00:00:00Z");
  const fimT = new Date(ate + "T00:00:00Z");
  while (ini <= fimT) {
    const fimBloco = new Date(Math.min(fimT.getTime(), ini.getTime() + 13 * DIA)); // blocos de 14 dias (limite da API: 15)
    for (let off = 0; off < 200000; off += 1000) {
      const lote = await saipos("/search_sales", {
        p_date_column_filter: "shift_date", p_filter_date_start: fmt(iso(ini), false), p_filter_date_end: fmt(iso(fimBloco), true),
        p_limit: "1000", p_offset: String(off),
      });
      todas.push(...lote);
      if (lote.length < 1000) break;
    }
    ini = new Date(fimBloco.getTime() + DIA);
  }
  const vistos = new Set<string>();
  return todas.filter(v => { const k = String(v.id_sale ?? v.id ?? Math.random()); if (vistos.has(k)) return false; vistos.add(k); return true; });
}

// ---------- regras (as mesmas da importação por planilha) ----------
function forma(desc: unknown) {
  const p = sem(desc);
  if (!p || /voucher parceiro|desconto|nao cadastrado/.test(p)) return "";
  if (/online|pago no app|pagamento via app/.test(p)) return "onl";
  if (/dinheiro/.test(p)) return "din";
  if (/pix/.test(p)) return "pix";
  if (/debito/.test(p)) return "deb";
  if (/vale|voucher|refeic|alimenta|ticket|sodexo|alelo|\bvr\b/.test(p)) return "vale";
  if (/credito|cartao/.test(p)) return "cred";
  return "sem";
}
const ehDesconto = (desc: unknown) => /voucher parceiro|desconto/.test(sem(desc));
function textoParceiro(v: any) {
  const ps = v.partner_sale || {};
  return sem([ps.desc_partner_sale, ps.desc_partner, ps.partner_name, ps.desc_sale_channel, ps.cod_store && "", v.desc_sale, v.sale_channel, v.desc_sale_channel, v.origin].filter(Boolean).join(" "));
}
function canal(v: any) {
  const t = textoParceiro(v);
  if (/ifood/.test(t)) return "ifood";
  const pagIfood = (v.payments || []).some((p: any) => /ifood/.test(sem(p.desc_store_payment_type)));
  if (pagIfood) return "ifood";
  const tipo = +v.id_sale_type;
  const temParceiro = !!(v.partner_sale && (v.partner_sale.cod_sale1 || v.partner_sale.cod_store));
  if (tipo === 3 || tipo === 4) return "salao";
  if (tipo === 2 && !temParceiro && !t) return "salao";
  return "delivery";
}
// nomes fixos das unidades (como a rede chama cada loja)
const NOMES_FIXOS: Record<string, string> = { "65857": "Casa Forte", "65858": "Boa Viagem", "65860": "Caxangá", "65861": "Piedade", "91113": "Olinda" };
function nomesLojas(vendas: any[]) {
  const cont: Record<string, Record<string, number>> = {};
  for (const v of vendas) { const n = String(v.partner_sale?.desc_store_partner || "").trim(); if (!n) continue; const k = String(v.id_store); (cont[k] ||= {})[n] = (cont[k][n] || 0) + 1; }
  const out: Record<string, string> = {};
  for (const [k, ns] of Object.entries(cont)) {
    const lista = Object.entries(ns).sort((a, b) => b[1] - a[1]).map(x => x[0]);
    const comBairro = lista.find(n => / - /.test(n));
    out[k] = comBairro ? comBairro.split(" - ").slice(1).join(" - ").trim() : lista[0];
  }
  for (const [k, n] of Object.entries(NOMES_FIXOS)) out[k] = n;
  return out;
}
function agrupar(vendas: any[]) {
  const nomes = nomesLojas(vendas);
  const g: Record<string, any> = {}, cg: Record<string, any> = {};
  let ped = 0, canc = 0, tot = 0;
  for (const v of vendas) {
    if (String(v.canceled).toUpperCase() === "Y") {
      canc++;
      // guarda o pedido cancelado (aba Vendas › Cancelados)
      const dataC = String(v.shift_date || v.created_at || "").slice(0, 10);
      if (/^\d{4}-\d{2}-\d{2}$/.test(dataC)) {
        const loja = String(v.id_store || ""), k = loja + "|" + dataC;
        const o = cg[k] || (cg[k] = { loja, lojaNome: nomes[loja] || ("Loja " + loja), data: dataC, n: 0, total: 0, itens: [] as any[] });
        const valor = r2(+v.total_amount || 0); o.n++; o.total = r2(o.total + valor);
        let motivo = ""; for (const [kk, vv] of Object.entries(v)) if (/cancel/i.test(kk) && kk !== "canceled" && typeof vv === "string" && vv.trim() && !/^\d{4}-\d{2}-\d{2}/.test(vv)) { motivo = vv.trim(); break; }
        const quando = String(v.created_at || v.sale_date || "");
        if (o.itens.length < 300) o.itens.push({ id: String(v.id_sale ?? v.cod_sale ?? ""), hora: /T|\s/.test(quando) ? quando.replace("T", " ").slice(11, 16) : "", valor, canal: canal(v),
          parceiro: String(v.partner_sale?.desc_partner_sale || ""), cod: String(v.partner_sale?.cod_sale1 || ""), pag: (v.payments || []).map((p: any) => String(p.desc_store_payment_type || "")).filter(Boolean).join(", ").slice(0, 60), motivo: motivo.slice(0, 120) });
      }
      continue;
    }
    const data = String(v.shift_date || v.created_at || "").slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(data)) continue;
    const total = r2(+v.total_amount || 0);
    ped++; tot += total;
    const c = canal(v), loja = String(v.id_store || ""), k = loja + "|" + data + "|" + c;
    const o = g[k] || (g[k] = { loja, lojaNome: nomes[loja] || ("Loja " + loja), data, canal: c, din: 0, cred: 0, deb: 0, vale: 0, pix: 0, onl: 0, sem: 0, vpar: 0, n: 0 });
    o.n++;
    for (const p of (v.payments || [])) if (/voucher parceiro/.test(sem(p.desc_store_payment_type))) o.vpar += +p.payment_amount || 0;
    const pags = (v.payments || []).filter((p: any) => !ehDesconto(p.desc_store_payment_type)).map((p: any) => ({ f: forma(p.desc_store_payment_type) || "sem", v: +p.payment_amount || 0 }));
    const soma = pags.reduce((s: number, p: any) => s + p.v, 0);
    // o total da Saipos já inclui o voucher do parceiro (cupom pago pelo iFood) e outros descontos lançados como pagamento:
    // tira esses valores antes de repartir, senão o cupom entra duas vezes (no Pago Online e no Voucher Parceiro)
    const descs = (v.payments || []).filter((p: any) => ehDesconto(p.desc_store_payment_type)).reduce((s: number, p: any) => s + (+p.payment_amount || 0), 0);
    const base = Math.max(0, total - descs);
    if (soma <= 0) { o.sem += base; continue; }
    // reparte o restante entre as formas, na proporção do que foi pago em cada uma (troco e arredondamentos não distorcem)
    for (const p of pags) o[p.f] += base * p.v / soma;
  }
  return { grupos: Object.values(g).map((o: any) => { for (const f of ["din", "cred", "deb", "vale", "pix", "onl", "sem", "vpar"]) o[f] = r2(o[f]); return o; }), cancelados: Object.values(cg), ped, canc, tot: r2(tot) };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const url = Deno.env.get("SUPABASE_URL")!;
    const svc = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
    const corpo = await req.json().catch(() => ({}));
    const acao = String(corpo.acao || "sincronizar");

    // quem está pedindo
    let agendado = !!Deno.env.get("SAIPOS_AGENDAMENTO") && req.headers.get("x-agendamento") === Deno.env.get("SAIPOS_AGENDAMENTO");
    if (!agendado && req.headers.get("x-agendamento")) { // chave criada pelo próprio banco (saipos_diario.sql)
      const { data: ch } = await svc.from("config").select("valor").eq("chave", "agendamento").maybeSingle();
      agendado = !!ch?.valor && ch.valor.length >= 32 && req.headers.get("x-agendamento") === ch.valor;
    }
    if (agendado && acao !== "sincronizar" && acao !== "diagnostico") return resp({ error: "Ação não permitida no agendamento." }, 403);
    let quemEmail = "agendamento diário";
    if (!agendado) {
      const quem = createClient(url, req.headers.get("apikey") ?? "", { global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } } });
      const { data: u } = await quem.auth.getUser();
      if (!u || !u.user) return resp({ error: "Entre com sua conta." }, 401);
      quemEmail = u.user.email || "";
      const soAdmin = acao === "diagnostico" || acao === "token" || acao === "status" || acao === "lojas" || acao === "financeiro";
      let { data: ok } = soAdmin ? await quem.rpc("eh_admin") : await quem.rpc("pode", { col: "entradas", acao: "editar" });
      if (!ok && acao === "pedidos") ok = (await quem.rpc("eh_admin")).data || (await quem.rpc("pode", { col: "fechamentos", acao: "editar" })).data;
      if (!ok) return resp({ error: soAdmin ? "Só administradores." : "Você não tem permissão para editar Vendas." }, 403);
    }

    const { data: cfg } = await svc.from("config").select("valor,atualizado").eq("chave", "saipos_token").maybeSingle();
    tokenCfg = cfg?.valor || "";
    if (acao === "status") {
      const t = (tokenCfg || Deno.env.get("SAIPOS_TOKEN") || "").trim();
      const { data: lj } = await svc.from("config").select("valor").eq("chave", "saipos_lojas").maybeSingle();
      return resp({ configurado: !!t, final: t ? t.slice(-4) : "", atualizado: cfg?.atualizado || null, lojas: lj?.valor || "" });
    }
    if (acao === "token") {
      const t = String(corpo.token || "").trim().replace(/^Bearer\s+/i, "");
      if (t.length < 20) return resp({ error: "Token inválido: cole o token completo da API de Dados da Saipos." }, 400);
      tokenCfg = t; modoAuth = "";
      try { await saipos("/search_sales", { p_date_column_filter: "shift_date", p_filter_date_start: fmt(iso(new Date()), false), p_filter_date_end: fmt(iso(new Date()), true), p_limit: "1", p_offset: "0" }); }
      catch (e) { return resp({ error: "A Saipos não aceitou esse token: " + String((e as Error)?.message || e) }, 400); }
      const { error } = await svc.from("config").upsert({ chave: "saipos_token", valor: t, atualizado: new Date().toISOString() });
      if (error) throw error;
      return resp({ ok: true, final: t.slice(-4) });
    }
    const hoje = new Date(Date.now() - 3 * 36e5); // horário de Brasília
    let de = String(corpo.de || ""), ate = String(corpo.ate || "");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(ate)) ate = iso(hoje);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(de)) de = iso(new Date(hoje.getTime() - 3 * DIA)); // padrão: últimos 4 dias (refaz turnos recentes)
    if (de > ate) [de, ate] = [ate, de];
    // lançamentos do financeiro da Saipos (despesas/receitas): só lê, até 31 dias, em blocos de 14 dias
    if (acao === "financeiro") {
      if ((Date.parse(ate) - Date.parse(de)) / DIA > 31) return resp({ error: "No máximo 31 dias por vez." }, 400);
      const col = ["date", "payment_date", "created_at", "issuance_date"].includes(String(corpo.coluna)) ? String(corpo.coluna) : "date";
      const L: any[] = [];
      let ini = new Date(de + "T00:00:00Z"); const fimT = new Date(ate + "T00:00:00Z");
      while (ini <= fimT) {
        const fimB = new Date(Math.min(fimT.getTime(), ini.getTime() + 13 * DIA));
        for (let off = 0; off < 20000; off += 500) {
          const lote = await saipos("/search_financial_transactions", { p_date_column_filter: col, p_filter_date_start: fmt(iso(ini), false), p_filter_date_end: fmt(iso(fimB), true), p_limit: "500", p_offset: String(off) });
          L.push(...lote); if (lote.length < 500) break;
        }
        ini = new Date(fimB.getTime() + DIA);
      }
      const vistos = new Set();
      const itens = L.filter((x: any) => { const k = String(x.id_store_fin_transaction ?? JSON.stringify(x)); if (vistos.has(k)) return false; vistos.add(k); return true; });
      return resp({ de, ate, coluna: col, total: itens.length, itens });
    }
    if ((Date.parse(ate) - Date.parse(de)) / DIA > 6) return resp({ error: "Período muito longo para uma busca: no máximo 7 dias por vez." }, 400);

    const { data: lojasCfg } = await svc.from("config").select("valor").eq("chave", "saipos_lojas").maybeSingle();
    const lojas = String(lojasCfg?.valor || corpo.lojas || "").split(",").map(x => x.trim()).filter(Boolean);
    if (acao === "lojas") {
      const l = String(corpo.lista || "").split(",").map(x => x.trim()).filter(x => /^\d+$/.test(x));
      if (!l.length) return resp({ error: "Informe ao menos uma loja." }, 400);
      await svc.from("config").upsert({ chave: "saipos_lojas", valor: l.join(","), atualizado: new Date().toISOString() });
      return resp({ ok: true, lojas: l });
    }
    const todasVendas = await buscarVendas(de, ate);
    const vendas = acao === "diagnostico" || !lojas.length ? todasVendas : todasVendas.filter(v => lojas.includes(String(v.id_store)));

    if (acao === "pedidos") {
      // pedido a pedido de uma loja num dia (conferência de caixa): só números, forma de pagamento e código do parceiro, sem dados de clientes
      const lj = String(corpo.loja || "");
      const L = vendas.filter(v => String(v.id_store) === lj && String(v.shift_date || v.created_at || "").slice(0, 10) === de).map(v => ({
        n: v.sale_number ?? null, quando: String(v.created_at || v.sale_date || ""), total: r2(+v.total_amount || 0), canal: canal(v),
        parc: String(v.partner_sale?.desc_partner_sale || ""), cod: String(v.partner_sale?.cod_sale1 || ""), canc: String(v.canceled).toUpperCase() === "Y",
        pags: (v.payments || []).map((p: any) => [ehDesconto(p.desc_store_payment_type) ? "vpar" : (forma(p.desc_store_payment_type) || "sem"), String(p.desc_store_payment_type || ""), r2(+p.payment_amount || 0)]),
      }));
      return resp({ ok: true, dia: de, loja: lj, pedidos: L });
    }
    if (acao === "diagnostico") {
      const chaves = (o: any) => o && typeof o === "object" ? Object.keys(o) : [];
      const cont = (arr: string[]) => arr.reduce((m: Record<string, number>, k) => (m[k] = (m[k] || 0) + 1, m), {});
      const ex = vendas[0] || {};
      const r = agrupar(vendas);
      return resp({
        auth: modoAuth, vendas: vendas.length, de, ate,
        campos: chaves(ex), campos_partner_sale: chaves(ex.partner_sale), campos_pagamento: chaves((ex.payments || [])[0]),
        tipos_venda: cont(vendas.map(v => String(v.id_sale_type))),
        formas_pagamento: cont(vendas.flatMap(v => (v.payments || []).map((p: any) => String(p.desc_store_payment_type)))),
        parceiros: cont(vendas.map(v => { const ps = v.partner_sale || {}; return [ps.desc_partner, ps.partner_name, ps.desc_store_partner, v.desc_sale].filter(Boolean).join(" | ") || "(nenhum)"; })),
        canais: cont(vendas.filter(v => String(v.canceled).toUpperCase() !== "Y").map(canal)),
        desc_partner_sale: cont(vendas.map(v => String(v.partner_sale?.desc_partner_sale ?? "(nenhum)"))),
        lojas: Object.values(vendas.reduce((m: any, v: any) => { const k = String(v.id_store); const o = m[k] || (m[k] = { id_store: k, nomes: {}, pedidos: 0, total: 0 }); if (String(v.canceled).toUpperCase() !== "Y") { o.pedidos++; o.total = r2(o.total + (+v.total_amount || 0)); } const n = v.partner_sale?.desc_store_partner; if (n) o.nomes[n] = (o.nomes[n] || 0) + 1; return m; }, {})),
        // o que mais a API de dados oferece (lista de rotas, sem dados)
        endpoints: await (async () => {
          try {
            const token = (tokenCfg || Deno.env.get("SAIPOS_TOKEN") || "").trim().replace(/^Bearer\s+/i, "");
            const h: Record<string, string> = modoAuth === "raw" ? { Authorization: token } : modoAuth === "token" ? { token } : { Authorization: "Bearer " + token };
            // a API não tem índice: testa nomes prováveis de rotas e devolve só o status e os nomes dos campos (nenhum dado)
            // rotas a testar: as pedidas na chamada (só letras e _) ou nomes prováveis de despesas / contas a pagar
            const pedidas = Array.isArray(corpo.rotas) ? corpo.rotas.map(String).filter((x: string) => /^[a-z_]{3,60}$/.test(x)).slice(0, 40) : [];
            const nomes = pedidas.length ? pedidas : ["search_expenses", "search_expense", "search_store_expenses", "search_bills", "search_bills_to_pay", "search_accounts_payable", "search_payables", "search_financial_entries", "search_financial_movements", "search_financial_transactions", "search_financial_accounts", "search_financial", "search_entries", "search_suppliers", "search_purchases", "search_purchase_orders", "search_invoices", "search_stock_entries", "search_costs", "search_contas_pagar", "search_despesas", "search_lancamentos"];
            const q = new URLSearchParams({ p_date_column_filter: String(corpo.colunaData || "shift_date").replace(/[^a-z_]/g, "") || "shift_date", p_filter_date_start: fmt(de, false), p_filter_date_end: fmt(ate, true), p_limit: "2", p_offset: "0" });
            const out: Record<string, unknown> = {};
            for (const n of nomes) {
              const r = await fetch(BASE + "/" + n + "?" + q, { headers: { ...h, accept: "application/json" } });
              const t = await r.text(); let campos: unknown = null;
              try { const j = JSON.parse(t); const a0 = Array.isArray(j) ? j[0] : (j.data || [])[0]; campos = a0 && typeof a0 === "object" ? Object.keys(a0) : (r.ok ? "vazio" : String(j.message || j.hint || "").slice(0, 160)); } catch { campos = t.slice(0, 120); }
              out[n] = [r.status, campos];
            }
            return out;
          } catch (e) { return { erro: String((e as Error)?.message || e) }; }
        })(),
        // vendas com voucher do parceiro: como a Saipos monta o total (só números, sem dados de cliente)
        amostra_voucher: vendas.filter(v => String(v.canceled).toUpperCase() !== "Y" && (v.payments || []).some((p: any) => ehDesconto(p.desc_store_payment_type)) && (!corpo.loja || String(v.id_store) === String(corpo.loja))).slice(0, 8).map(v => ({
          loja: String(v.id_store), canal: canal(v),
          numeros: Object.fromEntries(Object.entries(v).filter(([k, x]) => typeof x === "number" && !/^id_|^cod|phone|cpf|document/i.test(k))),
          pagamentos: (v.payments || []).map((p: any) => [String(p.desc_store_payment_type), +p.payment_amount || 0]),
        })),
        totais: { pedidos: r.ped, cancelados: r.canc, total: r.tot, por_dia: r.grupos.reduce((m: any, g: any) => (m[g.data] = r2((m[g.data] || 0) + g.din + g.cred + g.deb + g.vale + g.pix + g.onl + g.sem), m), {}) },
      });
    }

    const r = agrupar(vendas);
    const agora = new Date().toISOString();
    const quando = new Date().toLocaleString("pt-BR", { timeZone: "America/Fortaleza" });
    const linhas = r.grupos.map((g: any) => {
      const vale = g.vale, cart = r2(g.cred + g.deb + g.vale + g.sem);
      return {
        colecao: "entradas", id: "saipos-" + g.loja + "-" + g.data + "-" + g.canal, atualizado: agora,
        dados: {
          tipo: "venda", data: g.data, canal: g.canal, loja: g.loja, lojaNome: g.lojaNome, din: g.din, cred: g.cred, deb: g.deb, vale, sem: g.sem, cart, pix: g.pix, onl: g.onl, vpar: g.vpar,
          obs: `Saipos (API): ${g.n} pedido(s)${g.sem ? `; ${String(g.sem.toFixed(2)).replace(".", ",")} em "Pagamento não cadastrado"` : ""}`,
          origem: "saipos", via: "api", pedidos: g.n, criado: quando, sincronizadoPor: quemEmail,
        },
      };
    });
    for (const c of r.cancelados) linhas.push({
      colecao: "entradas", id: "saipos-canc-" + c.loja + "-" + c.data, atualizado: agora,
      dados: { tipo: "cancelado", data: c.data, loja: c.loja, lojaNome: c.lojaNome, n: c.n, total: c.total, itens: c.itens, origem: "saipos", via: "api", criado: quando, sincronizadoPor: quemEmail },
    } as any);
    // dias/canais do período que ficaram sem vendas (ex.: tudo cancelado) somem
    const { data: antigos } = await svc.from("docs").select("id,dados").eq("colecao", "entradas").like("id", "saipos-%");
    const novos = new Set(linhas.map(l => l.id));
    const apagar = (antigos || []).filter((d: any) => d.dados?.data >= de && d.dados?.data <= ate && !novos.has(d.id)).map((d: any) => d.id);
    if (linhas.length) { const { error } = await svc.from("docs").upsert(linhas); if (error) throw error; }
    if (apagar.length) await svc.from("docs").delete().eq("colecao", "entradas").in("id", apagar);
    await svc.from("docs").upsert({ colecao: "entradas", id: "_saipos_status", atualizado: agora, dados: { tipo: "_status", quando, de: corpo.periodoDe || de, ate: corpo.periodoAte || ate, pedidos: (+corpo.acumPedidos || 0) + r.ped, cancelados: (+corpo.acumCanc || 0) + r.canc, total: r2((+corpo.acumTotal || 0) + r.tot), por: quemEmail } });
    return resp({ ok: true, de, ate, pedidos: r.ped, cancelados: r.canc, total: r.tot, lancamentos: linhas.length });
  } catch (e) {
    return resp({ error: String((e as Error)?.message || e) }, 500);
  }
});
