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

function lerPedidos(linhas) {
  const hi = linhas.findIndex(l => l && l.some(v => /ID COMPLETO DO PEDIDO/i.test(String(v || ""))));
  if (hi < 0) return [];
  const h = linhas[hi].map(v => sem(v)), c = n => h.findIndex(x => x.startsWith(sem(n)));
  const C = { loja: c("nome da loja"), id: c("id da loja"), data: c("data e hora"), st: c("status final"), itens: c("valor dos itens"), tot: c("total pago pelo cliente"), ent: c("taxa de entrega paga"), incIf: c("incentivo promocional do ifood"), incLj: c("incentivo promocional da loja"), incRd: c("incentivo promocional da rede"), serv: c("taxa de servico"), com: c("taxas e comissoes"), liq: c("valor liquido"), fp: c("forma de pagamento") };
  const g = {};
  for (const l of linhas.slice(hi + 1)) {
    if (!l || !l.length) continue;
    if (C.st >= 0 && !/conclu/i.test(String(l[C.st] || ""))) continue;
    const m = String(l[C.data] || "").match(/(\d{2})\/(\d{2})\/(\d{4})\s+(\d{1,2})/);
    if (!m) continue;
    let d = new Date(Date.UTC(+m[3], +m[2] - 1, +m[1]));
    if (+m[4] < 5) d = new Date(d.getTime() - 864e5); // madrugada conta no turno do dia anterior, como na Saipos
    const data = d.toISOString().slice(0, 10);
    const id = String(l[C.id] ?? "").trim(), nome = String(l[C.loja] ?? "").trim();
    const k = id + "|" + data;
    const o = g[k] || (g[k] = { fonte: "ifood", chave: "ifood:" + (id || sem(nome)), nome, idLoja: id, data, n: 0, tot: 0, onl: 0, incIf: 0, incLj: 0, itens: 0, ent: 0, serv: 0, com: 0, liq: 0, entCred: 0, entDeb: 0, entVale: 0, entPix: 0, entDin: 0, entOut: 0 });
    const tot = num(l[C.tot]), fp = sem(l[C.fp]);
    o.n++; o.tot += tot; o.incIf += num(l[C.incIf]); o.incLj += num(l[C.incLj]) + (C.incRd >= 0 ? num(l[C.incRd]) : 0);
    o.itens += num(l[C.itens]); o.ent += num(l[C.ent]); o.serv += num(l[C.serv]); o.com += num(l[C.com]); o.liq += num(l[C.liq]);
    if (/via app/.test(fp)) o.onl += tot;
    else if (/credito/.test(fp)) o.entCred += tot;
    else if (/debito/.test(fp)) o.entDeb += tot;
    else if (/vale|refeic|alimenta/.test(fp)) o.entVale += tot;
    else if (/pix/.test(fp)) o.entPix += tot;
    else if (/dinheiro/.test(fp)) o.entDin += tot;
    else o.entOut += tot;
  }
  return Object.values(g).map(o => { for (const k in o) if (typeof o[k] === "number" && k !== "n") o[k] = r2(o[k]); return o; });
}

/* ---------- ligação loja do iFood → unidade ---------- */
function palpite(nome, lojas) {
  const n = sem(nome).replace(/pizzaria matuta|cidade das? pizzas?|[-–]/g, " ").trim();
  if (!n) { const semBairro = lojas.find(([, ln]) => !/ - /.test(ln) && /matuta|pizza/i.test(ln)); return semBairro ? semBairro[0] : ""; }
  const hit = lojas.find(([, ln]) => { const x = sem(ln); return x && (n.includes(x) || x.includes(n)); });
  return hit ? hit[0] : "";
}

let fontes = [], dados = { pago: [], ifood: [] };
async function abrir(files) {
  dados = { pago: [], ifood: [] };
  try {
    for (const f of files) {
      const linhas = await window.__saipos.lerXlsx(await f.arrayBuffer());
      const p = lerPago(linhas), q = lerPedidos(linhas);
      if (!p.length && !q.length) throw new Error(`"${f.name}" não parece o relatório do iFood Pago nem o relatório de pedidos do iFood.`);
      dados.pago.push(...p); dados.ifood.push(...q);
    }
  } catch (e) { toast("Não foi possível ler: " + (e.message || e), true); return; }
  const lojas = F.lojasVendas(), v = F.vinc || {};
  const vistos = new Map();
  for (const x of [...dados.pago, ...dados.ifood]) if (!vistos.has(x.chave)) vistos.set(x.chave, x);
  fontes = [...vistos.values()].map(x => ({ chave: x.chave, fonte: x.fonte, nome: x.nome || "(sem nome)", id: x.idLoja || "", unid: (v[x.chave] ?? palpite(x.nome, lojas)) }));
  const opt = sel => `<option value="">— ignorar —</option>` + lojas.map(([id, n]) => `<option value="${esc(id)}"${id === sel ? " selected" : ""}>${esc(n)}</option>`).join("");
  $i("#ifMap").innerHTML = fontes.map((s, i) => `<tr><td>${s.fonte === "pago" ? "iFood Pago" : "Pedidos iFood"}</td><td><b>${esc(s.nome)}</b>${s.id ? `<div class="sub">ID ${esc(s.id)}</div>` : ""}</td><td><select data-ifm="${i}">${opt(s.unid)}</select></td></tr>`).join("");
  const dias = [...new Set([...dados.ifood.map(x => x.data), ...dados.pago.filter(x => x.de && x.de === x.ate).map(x => x.de)])].sort();
  const longos = dados.pago.filter(x => x.de && x.de !== x.ate);
  $i("#ifInfo").innerHTML = `<p>${dados.pago.length ? `iFood Pago: ${dados.pago.length} unidade(s). ` : ""}${dados.ifood.length ? `Pedidos iFood: ${dados.ifood.reduce((a, x) => a + x.n, 0)} pedido(s) concluído(s). ` : ""}${dias.length ? "Dia(s): <b>" + dias.map(dBR).join(", ") + "</b>." : ""}</p>`
    + (longos.length ? `<p class="small erro">O relatório do iFood Pago é de ${dBR(longos[0].de)} a ${dBR(longos[0].ate)}: para o caixa do dia, exporte com o período de um dia só. Esse período não entra no caixa.</p>` : "");
  $i("#ifErro").textContent = ""; $i("#dlgIf").showModal();
}

async function aplicar() {
  document.querySelectorAll("[data-ifm]").forEach(s => fontes[+s.dataset.ifm].unid = s.value);
  const mapa = Object.fromEntries(fontes.map(s => [s.chave, s.unid]));
  const subst = $i("#ifSubst").checked;
  const g = {};
  const alvo = (unid, data) => { const k = unid + "|" + data; return g[k] || (g[k] = { unid, data, pago: null, ped: null }); };
  const somar = (a, b) => { if (!a) return { ...b }; const o = { ...a }; for (const k in b) if (typeof b[k] === "number") o[k] = r2((+o[k] || 0) + b[k]); return o; };
  for (const p of dados.pago) { const u = mapa[p.chave]; if (!u || !p.de || p.de !== p.ate) continue; const t = alvo(u, p.de); t.pago = somar(t.pago, p); t.pagoLojas = [...(t.pagoLojas || []), p.nome]; }
  for (const q of dados.ifood) { const u = mapa[q.chave]; if (!u) continue; const t = alvo(u, q.data); t.ped = somar(t.ped, q); t.pedLojas = [...new Set([...(t.pedLojas || []), q.nome])]; }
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
      if (t.pago) { doc.ifood.pago = { ...t.pago, lojas: t.pagoLojas }; por("cred", t.pago.cred); por("deb", t.pago.deb); por("pix", t.pago.pix); por("vale", t.pago.vale); }
      if (t.ped) { doc.ifood.pedidos = { ...t.ped, lojas: t.pedLojas }; por("onl", t.ped.onl); por("vpar", t.ped.incIf); }
      await F.db.doc("fechamentos/" + id).set(doc); feitos++;
    }
    try { await F.db.doc("cadastros/vinculos").set({ mapa: { ...(F.vinc || {}), ...mapa }, atualizado: agora }); } catch (e) { /* só administrador salva a ligação */ }
    $i("#dlgIf").close();
    toast(`iFood aplicado em ${feitos} caixa(s)${travados.length ? `; ${travados.length} já conferido(s)/fechado(s) não foram alterados` : ""}.`);
    const t0 = itens[0]; F.setFc(t0.unid, t0.data);
  } catch (e) { $i("#ifErro").textContent = "Não foi possível aplicar: " + (e.message || e); }
  finally { btn.disabled = false; btn.textContent = "Aplicar no caixa"; }
}

$i("#ifArq").addEventListener("change", e => { const fs = [...e.target.files]; e.target.value = ""; if (fs.length) abrir(fs); });
$i("#ifOk").addEventListener("click", aplicar);
$i("#ifCancelar").addEventListener("click", () => $i("#dlgIf").close());
window.__ifood = { lerPago, lerPedidos, palpite };
})();
