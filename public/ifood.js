/* Importa as planilhas do iFood para a Conferência de caixa:
   - iFood Pago "Relatório de transações" (resumo por unidade: crédito, débito, pix, voucher, taxa, líquido)
   - Portal do Parceiro "relatório de pedidos" (pedido a pedido: online, pago na entrega, incentivos, comissões, líquido)
   Aceita uma planilha por loja ou todas juntas. Cada loja do iFood (Pizzaria Matuta, Cidade da Pizza...) é ligada a uma unidade
   uma vez só; a ligação fica salva em cadastros/vinculos. */
(() => {
const F = window.__fin, { esc, brl, dBR, toast } = F;
const $i = s => document.querySelector(s);
const r2 = n => Math.round((+n || 0) * 100) / 100;
const sem = s => String(s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
const num = v => typeof v === "number" ? v : (() => { let s = String(v ?? "").replace(/\s|R\$/g, ""); if (!s) return 0; if (s.includes(",")) s = s.replace(/\./g, "").replace(",", "."); const n = parseFloat(s); return isFinite(n) ? n : 0; })();
const isoBR = s => { const m = String(s || "").match(/(\d{2})\/(\d{2})\/(\d{4})/); return m ? `${m[3]}-${m[2]}-${m[1]}` : ""; };

function lerPago(linhas) {
  const out = []; let cur = null, col = -1;
  for (const l of linhas) {
    if (!l) continue;
    const txt = l.find(v => typeof v === "string" && /relat[oó]rio de transa/i.test(v));
    if (txt) {
      const nome = (txt.match(/transa[cç][oõ]es\s*-\s*([^\n]+)/i) || [])[1] || "";
      const p = txt.match(/(\d{2}\/\d{2}\/\d{4})\s*a\s*(\d{2}\/\d{2}\/\d{4})/);
      const cnpj = ((txt.match(/CNPJ:\s*([\d./-]+)/i) || [])[1] || "").replace(/\D/g, "");
      cur = { fonte: "pago", chave: "pago:" + sem(nome.trim()), nome: nome.trim(), cnpj, de: p ? isoBR(p[1]) : "", ate: p ? isoBR(p[2]) : "", cred: 0, deb: 0, pix: 0, vale: 0, outro: 0, bruto: 0, taxa: 0, liq: 0, qtd: 0 };
      out.push(cur); col = -1; continue;
    }
    if (!cur) continue;
    const i = l.findIndex(v => typeof v === "string" && /^(cr[eé]dito|d[eé]bito|pix|voucher|vale)/i.test(v.trim()));
    if (i >= 0) {
      const m = sem(l[i]), bruto = num(l[i + 3]);
      const k = /^cred/.test(m) ? "cred" : /^deb/.test(m) ? "deb" : /^pix/.test(m) ? "pix" : /^(voucher|vale)/.test(m) ? "vale" : "outro";
      cur[k] += bruto; cur.bruto += bruto; cur.taxa += num(l[i + 5]); cur.liq += num(l[i + 9]); cur.qtd += num(l[i + 2]);
    }
  }
  return out.map(o => { for (const k of ["cred", "deb", "pix", "vale", "outro", "bruto", "taxa", "liq"]) o[k] = r2(o[k]); return o; });
}

// aba "Transações" do relatório do iFood Pago: uma linha por passada na maquininha
function lerTransacoes(linhas) {
  const hi = linhas.findIndex(l => l && l.some(v => /^data da venda$/i.test(String(v || "").trim())) && l.some(v => /valor bruto/i.test(String(v || ""))));
  if (hi < 0) return [];
  const h = linhas[hi].map(v => sem(v)), c = n => h.findIndex(x => x.startsWith(sem(n)));
  const C = { data: c("data da venda"), hora: c("hora da venda"), canal: c("canal de captura"), met: c("metodo de pagamento"), band: c("bandeira"), bruto: c("valor bruto"), cnpj: c("cnpj"), id: c("id da transacao") };
  const out = [];
  for (const l of linhas.slice(hi + 1)) {
    if (!l || !l[C.data]) continue;
    const data = isoBR(l[C.data]); if (!data) continue;
    const m = sem(l[C.met]);
    out.push({ data, hora: String(l[C.hora] || "").slice(0, 5), f: /pix/.test(m) ? "pix" : /deb/.test(m) ? "deb" : /vou|vale|refei|alime/.test(m) ? "vale" : /cred/.test(m) ? "cred" : "sem",
      band: String(l[C.band] ?? "").slice(0, 30), v: r2(num(l[C.bruto])), canal: String(l[C.canal] ?? "").slice(0, 30), cnpj: String(l[C.cnpj] ?? "").replace(/\D/g, ""), id: String(l[C.id] ?? "").slice(0, 40) });
  }
  return out;
}

function lerPedidos(linhas) {
  const hi = linhas.findIndex(l => l && l.some(v => /ID COMPLETO DO PEDIDO/i.test(String(v || ""))));
  if (hi < 0) return [];
  const h = linhas[hi].map(v => sem(v)), c = n => h.findIndex(x => x.startsWith(sem(n)));
  const C = { loja: c("nome da loja"), id: c("id da loja"), data: c("data e hora"), st: c("status final"), itens: c("valor dos itens"), tot: c("total pago pelo cliente"), ent: c("taxa de entrega paga"), incIf: c("incentivo promocional do ifood"), incLj: c("incentivo promocional da loja"), incRd: c("incentivo promocional da rede"), serv: c("taxa de servico"), com: c("taxas e comissoes"), liq: c("valor liquido"), fp: c("forma de pagamento"), tipoEnt: c("tipo de entrega"), prod: c("produto logistico"), curto: c("id curto"), full: c("id completo") };
  const g = {};
  for (const l of linhas.slice(hi + 1)) {
    if (!l || !l.length) continue;
    const concl = C.st < 0 || /conclu/i.test(String(l[C.st] || ""));
    const m = String(l[C.data] || "").match(/(\d{2})\/(\d{2})\/(\d{4})\s+(\d{1,2})/);
    if (!m) continue;
    let d = new Date(Date.UTC(+m[3], +m[2] - 1, +m[1]));
    if (+m[4] < 5) d = new Date(d.getTime() - 864e5); // madrugada conta no turno do dia anterior, como na Saipos
    const data = d.toISOString().slice(0, 10);
    const id = String(l[C.id] ?? "").trim(), nome = String(l[C.loja] ?? "").trim();
    const k = id + "|" + data;
    const o = g[k] || (g[k] = { fonte: "ifood", chave: "ifood:" + (id || sem(nome)), nome, idLoja: id, data, n: 0, tot: 0, onl: 0, incIf: 0, incLj: 0, itens: 0, ent: 0, serv: 0, com: 0, liq: 0, entCred: 0, entDeb: 0, entVale: 0, entPix: 0, entDin: 0, entOut: 0 });
    const tot = num(l[C.tot]), fp0 = sem(l[C.fp]);
    // entrega feita pelo iFood (sob demanda, flex, parceira): mesmo "pago na entrega", quem recebe é o entregador do iFood → entra como Pago Online
    const prod0 = sem(l[C.prod]) + " " + sem(l[C.tipoEnt]), retira0 = /retir|takeout|balcao/.test(prod0);
    const entIf = !retira0 && !/self/.test(prod0) && /demanda|flex|ifood|marketplace|full|on$/.test(prod0);
    const fp = entIf && /entrega/.test(fp0) ? "pgto via app (motoboy do ifood) " + fp0.replace(/entrega/g, "") : fp0;
    (o.lista || (o.lista = [])).push({ id: String(l[C.curto] ?? "").trim(), uid: C.full >= 0 ? String(l[C.full] ?? "").trim().slice(0, 40) : "", hora: String(l[C.data] || "").slice(11, 16), tot: r2(tot), it: r2(num(l[C.itens])), iif: r2(num(l[C.incIf])), sv: r2(num(l[C.serv])),
      pag: !/entrega/.test(fp) ? (entIf && /entrega/.test(fp0) ? "motoboy" : "app") : "loja", fp: String(l[C.fp] ?? "").trim().slice(0, 80), pl: String(l[C.prod] ?? "").trim().slice(0, 40), ok: concl });
    if (!concl) { o.cancN = (o.cancN || 0) + 1; o.cancV = (o.cancV || 0) + (num(l[C.itens]) || tot); o.cancLiq = (o.cancLiq || 0) + num(l[C.liq]); continue; }
    if (!/entrega/.test(fp)) { o.nApp = (o.nApp || 0) + 1; o.liqApp = (o.liqApp || 0) + num(l[C.liq]); } else { o.nEnt = (o.nEnt || 0) + 1; o.liqEnt = (o.liqEnt || 0) + num(l[C.liq]); }
    o.n++; o.tot += tot; o.incIf += num(l[C.incIf]); o.incLj += num(l[C.incLj]) + (C.incRd >= 0 ? num(l[C.incRd]) : 0);
    // conferência de taxa de entrega e cupom do iFood, pedido a pedido
    {
      const app = !/entrega/.test(fp), ent = num(l[C.ent]), iif = num(l[C.incIf]), liq = num(l[C.liq]), cm = Math.abs(num(l[C.com])), sv = num(l[C.serv]);
      const prod = sem(l[C.prod]) + " " + sem(l[C.tipoEnt]), retira = /retir|takeout|balcao/.test(prod);
      const viaIfood = !retira && !/self/.test(prod) && /demanda|flex|ifood|marketplace|full|on$/.test(prod);
      const esperado = (app ? tot : 0) + iif - cm - sv, dif = r2(esperado - liq);
      const cf = o.cf || (o.cf = { nProp: 0, entProp: 0, nIf: 0, entIf: 0, custoIf: 0, nRet: 0, nCup: 0, cupIf: 0, cupOk: 0, cupLj: 0, nOk: 0, div: [] });
      cf.cupLj += num(l[C.incLj]) + (C.incRd >= 0 ? num(l[C.incRd]) : 0);
      if (iif) { cf.nCup++; cf.cupIf += iif; }
      if (retira) cf.nRet++;
      else if (viaIfood) { cf.nIf++; cf.entIf += ent; cf.custoIf += Math.max(0, dif); if (iif) cf.cupOk += iif; }
      else {
        cf.nProp++; cf.entProp += ent;
        if (Math.abs(dif) <= 0.2) { cf.nOk++; if (iif) cf.cupOk += iif; }
        else if (cf.div.length < 40) cf.div.push({ p: String(l[C.curto] ?? "").trim(), h: String(l[C.data] || "").slice(11, 16), app, ent, iif, esp: r2(esperado), liq: r2(liq), dif });
      }
    }
    o.itens += num(l[C.itens]); o.ent += num(l[C.ent]); o.serv += num(l[C.serv]); o.com += num(l[C.com]); o.liq += num(l[C.liq]);
    if (entIf && /entrega/.test(fp0)) { o.entIfN = (o.entIfN || 0) + 1; o.entIfV = (o.entIfV || 0) + tot; }
    if (!/entrega/.test(fp)) o.onl += tot; // pago pelo iFood (app, vales, carteiras e entregador do iFood); "Pgto na Entrega" com entregador da loja fica com a loja
    else if (/credito/.test(fp)) o.entCred += tot;
    else if (/debito/.test(fp)) o.entDeb += tot;
    else if (/vale|refeic|alimenta/.test(fp)) o.entVale += tot;
    else if (/pix/.test(fp)) o.entPix += tot;
    else if (/dinheiro/.test(fp)) o.entDin += tot;
    else o.entOut += tot;
  }
  return Object.values(g).filter(o => o.n || o.cancN).map(o => { for (const k in o) if (typeof o[k] === "number" && k !== "n") o[k] = r2(o[k]); if (o.cf) for (const k in o.cf) if (typeof o.cf[k] === "number") o.cf[k] = r2(o.cf[k]); return o; });
}

/* ---------- ligação loja do iFood → unidade ---------- */
function palpite(nome, lojas) {
  const n = sem(nome).replace(/pizzaria matuta|cidade das? pizzas?|[-–]/g, " ").trim();
  if (!n) { const semBairro = lojas.find(([, ln]) => !/ - /.test(ln) && /matuta|pizza/i.test(ln)); return semBairro ? semBairro[0] : ""; }
  const hit = lojas.find(([, ln]) => { const x = sem(ln); return x && (n.includes(x) || x.includes(n)); });
  return hit ? hit[0] : "";
}

let fontes = [], dados = { pago: [], ifood: [] }, alvoCx = null;
/* ---------- repasse semanal (toda quarta; feriado → próximo dia útil) ---------- */
const isoD = d => d.toISOString().slice(0, 10);
const addD = (iso, n) => { const d = new Date(iso + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return isoD(d); };
function pascoa(y) { const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451), mes = Math.floor((h + l - 7 * m + 114) / 31), dia = ((h + l - 7 * m + 114) % 31) + 1; return `${y}-${String(mes).padStart(2, "0")}-${String(dia).padStart(2, "0")}`; }
function feriados(y) { const P = pascoa(y); return new Set([`${y}-01-01`, addD(P, -48), addD(P, -47), addD(P, -2), `${y}-04-21`, `${y}-05-01`, addD(P, 60), `${y}-09-07`, `${y}-10-12`, `${y}-11-02`, `${y}-11-15`, `${y}-11-20`, `${y}-12-25`]); }
const diaUtil = iso => { let d = iso; for (let i = 0; i < 10; i++) { const wd = new Date(d + "T12:00:00Z").getUTCDay(); if (wd !== 0 && wd !== 6 && !feriados(+d.slice(0, 4)).has(d)) return d; d = addD(d, 1); } return d; };
// Semana de vendas de segunda a domingo, cortada na virada do mês (como no Portal do Parceiro).
// Plano de repasse MENSAL (o de vocês): paga na quarta-feira 3 semanas e meia depois do domingo da semana
// (ex.: 07 a 13/12 → 06/01; 01 a 06/12 → 30/12). No plano semanal seria a quarta seguinte (domingo + 3).
const PRAZO_REPASSE = 24;
const semanaDe = iso => {
  const wd = new Date(iso + "T12:00:00Z").getUTCDay(), seg = addD(iso, -((wd + 6) % 7)), dom = addD(seg, 6);
  const m = iso.slice(0, 7), ini = seg.slice(0, 7) === m ? seg : m + "-01", fimMes = addD(addD(m + "-01", 32).slice(0, 7) + "-01", -1), fim = dom.slice(0, 7) === m ? dom : fimMes;
  return { ini, fim, quarta: addD(dom, PRAZO_REPASSE) };
};
async function lancarRepasses(mapa, lojas) {
  const g = {};
  for (const q of dados.ifood) {
    const w = semanaDe(q.data), cod = q.idLoja || sem(q.nome).replace(/\s+/g, "-");
    const k = cod + "|" + w.ini;
    const o = g[k] || (g[k] = { cod, nome: q.nome, unid: mapa[q.chave] || "", ...w, dias: {} });
    // na planilha: valor líquido = total pago + incentivo do iFood − taxas e comissões − taxa de serviço
    o.dias[q.data] = { n: q.n, tot: q.tot, onl: q.onl, liq: q.liq, com: r2(Math.abs(q.com)), serv: q.serv, incIf: q.incIf, promoLoja: q.incLj, itens: q.itens, ent: q.ent,
      cf: q.cf || null, nApp: q.nApp || 0, nEnt: q.nEnt || 0, liqApp: r2(q.liqApp || 0), liqEnt: r2(q.liqEnt || 0), cancN: q.cancN || 0, cancV: r2(q.cancV || 0), cancLiq: r2(q.cancLiq || 0) };
  }
  let n = 0, pulados = 0;
  for (const o of Object.values(g)) {
    const id = "ifood-rep-" + o.cod + "-" + o.ini, old = (F.ent || {})[id];
    if (old && old.rec && old.rec !== "receber") { pulados++; continue; }
    const dias = { ...(old?.dias || {}), ...o.dias }, S = k => r2(Object.values(dias).reduce((a, d) => a + (+d[k] || 0), 0));
    const liqPed = S("liq"), comissao = S("com"), taxas = S("serv"), promoLoja = S("promoLoja"), incIf = S("incIf");
    const desc = r2((+old?.anuncios || 0) + (+old?.entregaSD || 0) + (+old?.mensal || 0) + (+old?.ajustes || 0)), liquido = r2(liqPed - desc);
    const nd = Object.keys(dias).length;
    await F.db.doc("entradas/" + id).set({
      ...(old || {}), tipo: "ifood", rec: "receber", data: diaUtil(o.quarta), quartaBase: o.quarta, ini: o.ini, fim: o.fim, conta: "ifood",
      bruto: r2(liqPed + comissao + taxas), comissao, taxas, promo: 0, promoLoja, incIf, liqPed, liquido, pedidos: Object.values(dias).reduce((a, d) => a + (+d.n || 0), 0),
      loja: o.unid, lojaNome: (lojas.find(x => x[0] === o.unid) || [, ""])[1], nomeIfood: o.nome, idLojaIfood: o.cod, dias, diasNaPlanilha: nd,
      origem: "planilha de pedidos", diasPeriodo: Math.round((new Date(o.fim) - new Date(o.ini)) / 864e5) + 1, obs: "", atualizado: new Date().toLocaleString("pt-BR")
    });
    n++;
  }
  return { n, pulados };
}

async function abrir(files, alvo) {
  dados = { pago: [], ifood: [] }; alvoCx = alvo || null;
  try {
    for (const f of files) {
      const abas = await window.__saipos.lerXlsx(await f.arrayBuffer(), true), linhas = abas[0] || [];
      const p = lerPago(linhas), q = lerPedidos(linhas), tr = abas.flatMap(a => lerTransacoes(a));
      if (tr.length) for (const x of p) x.trans = tr.filter(t => !x.cnpj || !t.cnpj || t.cnpj === x.cnpj);
      if (!p.length && !q.length) throw new Error(`"${f.name}" não parece o relatório do iFood Pago nem o relatório de pedidos do iFood.`);
      dados.pago.push(...p); dados.ifood.push(...q);
    }
  } catch (e) { toast("Não foi possível ler: " + (e.message || e), true); return; }
  if (alvo) {
    // importação de um caixa só: fica só o dia e a loja escolhidos
    const diasArq = [...new Set([...dados.ifood.map(x => x.data), ...dados.pago.filter(x => x.de).map(x => x.de === x.ate ? x.de : dBR(x.de) + " a " + dBR(x.ate))])];
    dados.ifood = dados.ifood.filter(x => x.data === alvo.dia);
    dados.pago = dados.pago.filter(x => x.de === alvo.dia && x.ate === alvo.dia);
    dados.pago.forEach(x => { if (x.trans) x.trans = x.trans.filter(t => t.data === alvo.dia); });
    if (!dados.ifood.length && !dados.pago.length) { toast(`As planilhas não têm o dia ${dBR(alvo.dia)} (têm: ${diasArq.map(d => /-/.test(d) && d.length === 10 ? dBR(d) : d).join(", ") || "nenhum dia"}). Exporte o relatório do iFood só desse dia.`, true); return; }
  }
  const lojas = F.lojasVendas(), v = F.vinc || {};
  const vistos = new Map();
  for (const x of [...dados.pago, ...dados.ifood]) if (!vistos.has(x.chave)) vistos.set(x.chave, x);
  fontes = [...vistos.values()].map(x => ({ chave: x.chave, fonte: x.fonte, nome: x.nome || "(sem nome)", id: x.idLoja || "", unid: alvo ? alvo.loja : (v[x.chave] ?? palpite(x.nome, lojas)) }));
  const opt = sel => `<option value="">— ignorar —</option>` + lojas.map(([id, n]) => `<option value="${esc(id)}"${id === sel ? " selected" : ""}>${esc(n)}</option>`).join("");
  $i("#ifMap").innerHTML = fontes.map((s, i) => `<tr><td>${s.fonte === "pago" ? "iFood Pago" : "Pedidos iFood"}</td><td><b>${esc(s.nome)}</b>${s.id ? `<div class="sub">ID ${esc(s.id)}</div>` : ""}</td><td><select data-ifm="${i}">${opt(s.unid)}</select></td></tr>`).join("");
  const dias = [...new Set([...dados.ifood.map(x => x.data), ...dados.pago.filter(x => x.de && x.de === x.ate).map(x => x.de)])].sort();
  const longos = dados.pago.filter(x => x.de && x.de !== x.ate);
  $i("#ifInfo").innerHTML = `<p>${dados.pago.length ? `iFood Pago: ${dados.pago.length} unidade(s). ` : ""}${dados.ifood.length ? `Pedidos iFood: ${dados.ifood.reduce((a, x) => a + x.n, 0)} pedido(s) concluído(s). ` : ""}${dias.length ? "Dia(s): <b>" + dias.map(dBR).join(", ") + "</b>." : ""}</p>`
    + (longos.length ? `<p class="small erro">O relatório do iFood Pago é de ${dBR(longos[0].de)} a ${dBR(longos[0].ate)}: para o caixa do dia, exporte com o período de um dia só. Esse período não entra no caixa.</p>` : "");
  if (alvo) {
    const outra = fontes.filter(f => v[f.chave] && v[f.chave] !== alvo.loja).map(f => `${esc(f.nome)} costuma ir para ${esc((lojas.find(x => x[0] === v[f.chave]) || [, "outra loja"])[1])}`);
    $i("#ifInfo").insertAdjacentHTML("afterbegin", `<p class="ifAlvo"><b>Caixa de ${esc(alvo.nome || "loja")} · ${dBR(alvo.dia)}</b><br><span class="small mut">Só os pedidos e as transações desse dia entram, e só nesse caixa.</span></p>` + (outra.length ? `<p class="small erro">Atenção: ${outra.join("; ")}. Confira se a planilha é mesmo desta loja.</p>` : ""));
  }
  $i("#ifErro").textContent = ""; $i("#dlgIf").showModal();
}

async function aplicar() {
  document.querySelectorAll("[data-ifm]").forEach(s => fontes[+s.dataset.ifm].unid = s.value);
  const mapa = Object.fromEntries(fontes.map(s => [s.chave, s.unid]));
  const subst = $i("#ifSubst").checked;
  const g = {};
  const alvo = (unid, data) => { const k = unid + "|" + data; return g[k] || (g[k] = { unid, data, pago: null, ped: null }); };
  const somar = (a, b) => { if (!a) return { ...b }; const o = { ...a }; for (const k in b) if (typeof b[k] === "number") o[k] = r2((+o[k] || 0) + b[k]); return o; };
  for (const p of dados.pago) { const u = mapa[p.chave]; if (!u || !p.de || p.de !== p.ate) continue; const t = alvo(u, p.de); t.pago = somar(t.pago, p); t.pagoLojas = [...(t.pagoLojas || []), p.nome]; t.trans = [...(t.trans || []), ...(p.trans || [])]; }
  for (const q of dados.ifood) { const u = mapa[q.chave]; if (!u) continue; const t = alvo(u, q.data); t.ped = somar(t.ped, q); t.pedLojas = [...new Set([...(t.pedLojas || []), q.nome])]; t.lista = [...(t.lista || []), ...(q.lista || []).map(x => ({ ...x, loja: q.nome }))]; }
  const itens = Object.values(g);
  if (!itens.length) { $i("#ifErro").textContent = "Nada para aplicar: ligue as lojas às unidades (e use relatórios de um dia)."; return; }
  const btn = $i("#ifOk"); btn.disabled = true; btn.textContent = "Aplicando…";
  const agora = new Date().toLocaleString("pt-BR"), lojas = F.lojasVendas();
  let feitos = 0, travados = [];
  try {
    for (const t of itens) {
      const id = "caixa-" + t.unid + "-" + t.data, old = F.fech[id] || {};
      if (old.status === "aprovado" || old.status === "fechado") { travados.push(dBR(t.data)); continue; }
      const doc = { ...old, data: t.data, loja: t.unid, lojaNome: (lojas.find(x => x[0] === t.unid) || [, ""])[1], status: old.status || "rascunho", ifood: { ...(old.ifood || {}), quando: agora } };
      const por = (k, v) => { if (v == null) return; if (subst || doc[k] == null || doc[k] === "") doc[k] = r2(v); };
      if (t.pago) { doc.ifood.pago = { ...t.pago, lojas: t.pagoLojas, trans: t.trans || [] }; por("cred", t.pago.cred); por("deb", t.pago.deb); por("pix", t.pago.pix); por("vale", t.pago.vale); }
      if (t.ped) {
        const ped = { ...t.ped, lojas: t.pedLojas, lista: t.lista || [] };
        const minH = h => { const m = String(h || "").match(/(\d{1,2}):(\d{2})/); if (!m) return null; let x = +m[1] * 60 + +m[2]; if (x < 300) x += 1440; return x; };
        // 3) entrega do iFood (sob demanda, sob demanda ON, flex) paga na entrega = Online; exceto frota garantida:
        //    nela o pagamento passa na maquininha da loja → se o valor aparece nas transações do iFood Pago, fica com a loja
        const trans = (t.pago && t.trans && t.trans.length ? t.trans : (old.ifood && old.ifood.pago && old.ifood.pago.trans) || []).map(x => ({ ...x, m: minH(x.hora), usado: false }));
        const fg = [];
        for (const o of ped.lista.filter(x => x.ok && x.pag === "motoboy")) {
          const mo = minH(o.hora), c = trans.filter(x => !x.usado && Math.abs(x.v - o.tot) <= 0.02 && (mo == null || x.m == null || (x.m >= mo - 10 && x.m <= mo + 180))).sort((a, b) => Math.abs((a.m ?? 0) - (mo ?? 0)) - Math.abs((b.m ?? 0) - (mo ?? 0)))[0];
          if (c) { c.usado = true; o.pag = "loja"; o.fg = true; fg.push(o); }
        }
        if (fg.length) { ped.onl = r2(ped.onl - fg.reduce((a, o) => a + o.tot, 0)); ped.frotaGarantida = { n: fg.length, v: r2(fg.reduce((a, o) => a + o.tot, 0)) }; }
        // 5) cancelado no iFood mas ativo na Saipos: soma normalmente (Online + voucher do parceiro)
        const cI = ped.lista.filter(x => !x.ok);
        if (cI.length) {
          try {
            const S = ((await window.__fn("saipos", { acao: "pedidos", de: t.data, ate: t.data, loja: t.unid })).pedidos || []).filter(x => x.canal === "ifood");
            const dg = v => String(v || "").replace(/\D/g, ""), hS = q => { const z = String(q || ""); if (/[zZ]|[+-]\d{2}:?\d{2}$/.test(z)) { const d = new Date(z); if (!isNaN(d)) return d.toLocaleTimeString("pt-BR", { timeZone: "America/Recife", hour: "2-digit", minute: "2-digit" }); } const m = z.match(/[T ](\d{2}:\d{2})/); return m ? m[1] : ""; };
            const somados = [];
            for (const o of cI) {
              const a = r2((o.tot || 0) + (o.iif || 0)), mo = minH(o.hora);
              const sp = (o.uid && S.find(x => String(x.cod).toLowerCase() === String(o.uid).toLowerCase())) || (dg(o.id) && S.find(x => dg(x.cod) && dg(x.cod).length <= 8 && dg(x.cod).endsWith(dg(o.id)))) || S.filter(x => Math.abs((minH(hS(x.quando)) ?? 0) - (mo ?? 0)) <= 3 && (!a || Math.abs(x.total - a) <= 0.05))[0];
              if (sp && !sp.canc) { o.somado = true; somados.push(o); }
            }
            if (somados.length) { ped.onl = r2(ped.onl + somados.reduce((a, o) => a + (o.tot || 0), 0)); ped.incIf = r2(ped.incIf + somados.reduce((a, o) => a + (o.iif || 0), 0)); ped.cancSomados = { n: somados.length, v: r2(somados.reduce((a, o) => a + (o.tot || 0), 0)) }; }
            ped.cancConferido = true;
          } catch (e) { ped.cancErro = String(e.message || e).slice(0, 120); }
        }
        doc.ifood.pedidos = ped; por("onl", ped.onl); por("vpar", ped.incIf);
      }
      await F.db.doc("fechamentos/" + id).set(doc); feitos++;
    }
    let rep = null;
    if ($i("#ifRep")?.checked && dados.ifood.length) { try { rep = await lancarRepasses(mapa, lojas); } catch (e) { rep = { erro: e.message || String(e) }; } }
    try { const novos = alvoCx ? Object.fromEntries(Object.entries(mapa).filter(([k]) => !(F.vinc || {})[k])) : mapa; await F.db.doc("cadastros/vinculos").set({ mapa: { ...(F.vinc || {}), ...novos }, atualizado: agora }); } catch (e) { /* só administrador salva a ligação */ }
    $i("#dlgIf").close();
    toast(`iFood aplicado em ${feitos} caixa(s)${travados.length ? `; ${travados.length} já conferido(s)/fechado(s) não foram alterados` : ""}.` + (rep ? rep.erro ? ` Repasses não lançados: ${rep.erro}` : ` ${rep.n} repasse(s) a receber lançado(s) em Repasses iFood${rep.pulados ? ` (${rep.pulados} já recebido(s) mantido(s))` : ""}.` : ""));
    const t0 = itens[0]; F.setFc(t0.unid, t0.data);
  } catch (e) { $i("#ifErro").textContent = "Não foi possível aplicar: " + (e.message || e); }
  finally { btn.disabled = false; btn.textContent = "Aplicar no caixa"; }
}

$i("#ifArq").addEventListener("change", e => { const fs = [...e.target.files]; e.target.value = ""; if (fs.length) abrir(fs); });
$i("#ifArqCx")?.addEventListener("change", e => { const fs = [...e.target.files]; e.target.value = ""; const a = window.__ifAlvo; window.__ifAlvo = null; if (fs.length) abrir(fs, a); });
$i("#ifOk").addEventListener("click", aplicar);
$i("#ifCancelar").addEventListener("click", () => $i("#dlgIf").close());
window.__ifood = { lerPago, lerPedidos, palpite, diaUtil, semanaDe, feriados };
})();
