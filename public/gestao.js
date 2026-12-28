/* Gestão: vencimentos, CMV por loja, preço dos insumos, fluxo de caixa 30 dias, taxas, pacote do contador e metas.
   Só lê os dados do app (despesas, vendas, repasses). Grava apenas os ajustes desta tela em cadastros/gestao. */
(function () {
  const F = () => window.__fin;
  const $ = (s) => document.querySelector(s);
  const ABAS = [["venc", "Vencimentos"], ["cmv", "CMV"], ["precos", "Preço dos insumos"], ["fluxo", "Fluxo de caixa"], ["taxas", "Taxas"], ["contador", "Contador"], ["metas", "Metas"]];
  let aba = "venc";
  try { aba = localStorage.getItem("fin_gsAba") || "venc"; } catch (e) {}
  if (!ABAS.some((a) => a[0] === aba)) aba = "venc";
  let fluxoVendas = true;

  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const brl = (n) => (Number(n) || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
  const pct = (n) => (isFinite(n) ? (n * 100).toLocaleString("pt-BR", { maximumFractionDigits: 1 }) + "%" : "—");
  const r0 = (n) => (Math.round(Number(n) || 0)).toLocaleString("pt-BR"); // valor sem centavos, para tabelas no celular
  const num = (n, d = 2) => (Number(n) || 0).toLocaleString("pt-BR", { maximumFractionDigits: d });
  const ymd = (d) => d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  const hoje = () => ymd(new Date());
  const addDias = (iso, n) => { const d = new Date(iso + "T12:00:00"); d.setDate(d.getDate() + n); return ymd(d); };
  const dBR = (s) => (/^\d{4}-\d{2}-\d{2}/.test(s || "") ? s.slice(0, 10).split("-").reverse().join("/") : "");
  const dCurto = (s) => { const d = new Date(s + "T12:00:00"); return d.toLocaleDateString("pt-BR", { weekday: "short", day: "2-digit", month: "2-digit" }).replace(".", ""); };
  const semAc = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
  const nomeMes = (m) => { const [y, mm] = m.split("-").map(Number); const s = new Date(y, mm - 1, 1).toLocaleDateString("pt-BR", { month: "long", year: "numeric" }); return s[0].toUpperCase() + s.slice(1); };
  const mesAnt = (m, n = 1) => { const [y, mm] = m.split("-").map(Number); const d = new Date(y, mm - 1 - n, 1); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0"); };
  const diasNoMes = (m) => { const [y, mm] = m.split("-").map(Number); return new Date(y, mm, 0).getDate(); };
  const cfg = () => window.__gestaoCfg || {};
  async function salvarCfg(mud) {
    const novo = Object.assign({}, cfg(), mud, { atualizado: new Date().toLocaleString("pt-BR") });
    window.__gestaoCfg = novo;
    try { await F().db.doc("cadastros/gestao").set(novo); F().toast("Salvo."); } catch (e) { F().toast("Não consegui salvar: " + (e.message || e), true); }
    render();
  }

  // lojas (com venda na Saipos), respeitando o seletor de loja do topo
  function lojas() {
    const f = F(), L = f.lojasVendas();
    const g = f.lojaG;
    return g ? L.filter(([, n]) => f.mesmaLoja(n, g)) : L;
  }
  const kpi = (rot, val, sub, cls) => `<div class="card kpi ${cls || ""}"><span>${esc(rot)}</span><b>${val}</b>${sub ? `<small>${sub}</small>` : ""}</div>`;
  const card = (tit, corpo, extra) => `<div class="card gs-card"><div class="ph"><h2>${esc(tit)}</h2>${extra || ""}</div>${corpo}</div>`;
  const vazio = (t) => `<div class="vazio">${t}</div>`;

  // ---------- 1. Vencimentos ----------
  function abertos() {
    const f = F();
    return f.porLojaG(f.todos().filter((c) => c.situacao === "apagar" && c.venc && !c.estoqueDesfeito));
  }
  function rVenc() {
    const f = F(), h = hoje(), am = addDias(h, 1), s7 = addDias(h, 7), s30 = addDias(h, 30);
    const L = abertos().sort((a, b) => a.venc.localeCompare(b.venc) || (+b.valor || 0) - (+a.valor || 0));
    const soma = (l) => l.reduce((a, c) => a + (+c.valor || 0), 0);
    const ven = L.filter((c) => c.venc < h), hj = L.filter((c) => c.venc === h), amn = L.filter((c) => c.venc === am);
    const sete = L.filter((c) => c.venc >= h && c.venc <= s7), trinta = L.filter((c) => c.venc >= h && c.venc <= s30);
    let out = `<div class="kpis">` +
      kpi("Vencidos", brl(soma(ven)), `${ven.length} boleto(s)`, ven.length ? "bad" : "g") +
      kpi("Vencem hoje", brl(soma(hj)), `${hj.length} boleto(s)`, hj.length ? "w" : "") +
      kpi("Vencem amanhã", brl(soma(amn)), `${amn.length} boleto(s)`) +
      kpi("Próximos 7 dias", brl(soma(sete)), `${sete.length} boleto(s)`) +
      kpi("Próximos 30 dias", brl(soma(trinta)), `${trinta.length} boleto(s)`) + `</div>`;
    // por loja, próximos 7 dias + vencidos
    const porLoja = {};
    [...ven, ...sete].forEach((c) => f.partesCc(c).forEach(([k, v]) => { const o = porLoja[k] || (porLoja[k] = { v: 0, n: 0 }); o.v += v; o.n++; }));
    const pl = Object.entries(porLoja).sort((a, b) => b[1].v - a[1].v), mx = Math.max(1, ...pl.map(([, o]) => o.v));
    out += card("Por loja: vencidos e próximos 7 dias", pl.length ? `<div class="pb rows">${pl.map(([k, o]) => `<div><div class="gr">${esc(k)}<div class="bar"><i style="width:${(o.v / mx) * 100}%"></i></div></div><span class="small mut">${o.n}</span><span class="v">${brl(o.v)}</span></div>`).join("")}</div>` : vazio("Nada vencendo nos próximos 7 dias. 🎉"));
    // agenda por dia
    const dias = {};
    L.filter((c) => c.venc <= s30).forEach((c) => { const k = c.venc < h ? "vencido" : c.venc; (dias[k] = dias[k] || []).push(c); });
    const ks = Object.keys(dias).sort((a, b) => (a === "vencido" ? -1 : b === "vencido" ? 1 : a.localeCompare(b)));
    const linha = (c) => { const lj = f.partesCc(c).map(([k]) => k).join(" + "); return `<div class="gs-it"><div><b>${esc(c.fav || c.desc || "Sem fornecedor")}</b><div class="small mut">${esc(lj)}${c.venc < h ? ` · venceu ${dBR(c.venc)}` : ""}${c.forma ? " · " + esc(c.forma) : ""}</div></div><span class="v">${brl(c.valor)}</span></div>`; };
    out += card("Agenda de pagamentos (30 dias)", ks.length ? `<div class="pb">${ks.map((k) => `<div class="gs-dia ${k === "vencido" ? "bad" : k === h ? "w" : ""}"><span>${k === "vencido" ? "Vencidos" : k === h ? "Hoje · " + dCurto(k) : k === am ? "Amanhã · " + dCurto(k) : dCurto(k)}</span><b>${brl(soma(dias[k]))}</b></div>${dias[k].map(linha).join("")}`).join("")}</div>` : vazio("Nenhum boleto a pagar nos próximos 30 dias."), `<a class="small" href="#apagar">Abrir A pagar</a>`);
    out += `<div class="card pb gs-nota"><b>📲 Aviso no celular:</b> todo dia de manhã o app avisa os boletos vencidos, de hoje e de amanhã. Para receber neste aparelho: <button type="button" class="btn sm" data-gs="avisos">Ativar avisos</button></div>`;
    return out;
  }

  // ---------- 2. CMV ----------
  function vendasDe(lojaId, de, ate) {
    const f = F();
    return f.entTodas().filter((e) => e.tipo === "venda" && (!lojaId || e.loja === lojaId) && e.data >= de && e.data <= ate).reduce((a, e) => a + f.valE(e), 0);
  }
  function dataCompra(c) {
    const f = F();
    return (c.estoque && String(c.estoque.recebidoEm || "").slice(0, 10)) || c.nfData || c.emissao || f.dataCriado(c.criado) || c.data || c.venc || "";
  }
  function comprasInsumo(lojaNome, de, ate) {
    const f = F();
    let t = 0;
    f.todos().forEach((c) => {
      if (f.catGrupo(c.cat) !== "Insumos e mercadorias" || c.estoqueDesfeito) return;
      const d = dataCompra(c); if (!d || d < de || d > ate) return;
      f.partesCc(c).forEach(([k, v]) => { if (!lojaNome || f.mesmaLoja(k, lojaNome) || k === lojaNome) t += v; });
    });
    return t;
  }
  function rCmv() {
    const f = F(), m = f.ym, meta = +(cfg().metaCmv || 35);
    const L = lojas();
    // insumos pela data da compra (chegada da mercadoria / nota): o boleto do fornecedor pode ter competência no mês seguinte
    const ini = m + "-01", fim = m + "-" + diasNoMes(m);
    const lin = L.map(([id, n]) => ({ id, n, fat: vendasDe(id, ini, fim), cmv: comprasInsumo(n, ini, fim) }));
    const tot = { bruta: vendasDe(f.lojaG ? (L[0] || [""])[0] : "", ini, fim), cmv: comprasInsumo(f.lojaG ? (L[0] || [, ""])[1] : "", ini, fim) };
    const cor = (p) => (!isFinite(p) || !p ? "" : p * 100 > meta ? "bad" : p * 100 > meta - 3 ? "w" : "g");
    let out = `<div class="gs-meta"><label class="small" for="gsMetaCmv">Meta de CMV</label><input id="gsMetaCmv" type="number" min="1" max="100" step="0.5" value="${meta}" inputmode="decimal"><span class="small mut">% do faturamento</span></div>`;
    out += `<div class="kpis">` + kpi("Faturamento " + nomeMes(m), brl(tot.bruta)) + kpi("Compras de insumos", brl(tot.cmv), "pela data da compra") + kpi("CMV", pct(tot.bruta ? tot.cmv / tot.bruta : NaN), "meta " + num(meta, 1) + "%", cor(tot.bruta ? tot.cmv / tot.bruta : NaN)) + `</div>`;
    out += card("CMV por loja · " + nomeMes(m), `<div class="scroll"><table class="tb"><thead><tr><th>Loja</th><th class="num">Faturamento</th><th class="num">Insumos</th><th class="num">CMV</th></tr></thead><tbody>${lin.map((o) => { const p = o.fat ? o.cmv / o.fat : NaN; return `<tr><td>${esc(o.n)}</td><td class="num">${brl(o.fat)}</td><td class="num">${brl(o.cmv)}</td><td class="num"><span class="chip ${cor(p) === "bad" ? "bad" : cor(p) === "w" ? "w" : cor(p) === "g" ? "ok" : ""}">${pct(p)}</span></td></tr>`; }).join("")}</tbody></table></div>`, `<span class="small mut">compras de insumos no mês ÷ vendas</span>`);
    // semanas (compra pela data em que a mercadoria chegou)
    const fimRef = hoje() < m + "-01" ? m + "-" + diasNoMes(m) : hoje();
    const fimSem = (() => { const d = new Date(fimRef + "T12:00:00"); const dow = (d.getDay() + 6) % 7; d.setDate(d.getDate() + (6 - dow)); return ymd(d); })();
    const sems = []; for (let i = 7; i >= 0; i--) { const fim = addDias(fimSem, -7 * i); sems.push([addDias(fim, -6), fim]); }
    const cel = (v, c) => { const p = v ? c / v : NaN; return `<td class="num">${v || c ? `<span class="chip ${cor(p) === "bad" ? "bad" : cor(p) === "w" ? "w" : cor(p) === "g" ? "ok" : ""}">${pct(p)}</span><div class="small mut">${r0(c)}</div>` : `<span class="mut">—</span>`}</td>`; };
    out += card("Semana a semana", `<div class="scroll"><table class="tb gs-sem"><thead><tr><th>Semana</th>${L.map(([, n]) => `<th class="num">${esc(n)}</th>`).join("")}<th class="num">Todas</th></tr></thead><tbody>${sems.map(([de, ate]) => `<tr><td>${dBR(de).slice(0, 5)} a ${dBR(ate).slice(0, 5)}</td>${L.map(([id, n]) => cel(vendasDe(id, de, ate), comprasInsumo(n, de, ate))).join("")}${cel(vendasDe(f.lojaG ? (L[0] || [""])[0] : "", de, ate), comprasInsumo(f.lojaG ? (L[0] || [, ""])[1] : "", de, ate))}</tr>`).join("")}</tbody></table></div><p class="small mut pb" style="margin:0">Compras de insumos pela data em que a mercadoria chegou (app de estoque) ou pela data da nota, divididas pelas vendas da mesma semana. Semanas com compra grande sobem e as seguintes descem: olhe a média de várias semanas.</p>`);
    return out;
  }

  // ---------- 3. Preço dos insumos ----------
  function itensEntrada(obs) {
    const m = String(obs || "").match(/Entrada no estoque:\s*([^·]+)/i); if (!m) return [];
    return m[1].split(/,\s*(?=\+)/).map((s) => { const x = s.trim().match(/^\+?\s*([\d.,]+)\s*([a-zA-Zµ]+)?\s+(.+)$/); if (!x) return null; return { q: parseFloat(x[1].replace(/\./g, "").replace(",", ".")), un: (x[2] || "un").toLowerCase(), nome: x[3].trim() }; }).filter((x) => x && x.q > 0);
  }
  function compras() {
    const f = F(), ped = {};
    f.todos().forEach((c) => {
      if (!c.estoque || c.estoqueDesfeito) return;
      const k = c.estoque.pedidoId || c.id;
      const o = ped[k] || (ped[k] = { docs: [], fav: c.fav, cc: c.cc, data: dataCompra(c), numero: c.estoque.numero, nfValor: +c.nfValor || 0, itens: itensEntrada(c.obs) });
      o.docs.push(c); if (!o.itens.length) o.itens = itensEntrada(c.obs);
    });
    return Object.values(ped).map((o) => { o.valor = o.nfValor > 0 ? o.nfValor : o.docs.reduce((a, c) => a + (+c.valor || 0), 0); return o; });
  }
  function rPrecos() {
    const P = compras().filter((o) => !F().lojaG || F().mesmaLoja(o.cc, F().lojaG));
    const um = P.filter((o) => o.itens.length === 1), varios = P.filter((o) => o.itens.length > 1);
    const prod = {};
    um.forEach((o) => { const it = o.itens[0], k = semAc(it.nome) + "|" + it.un; (prod[k] = prod[k] || { nome: it.nome, un: it.un, L: [] }).L.push({ data: o.data, fav: o.fav, cc: o.cc, q: it.q, total: o.valor, pu: o.valor / it.q, numero: o.numero }); });
    const lista = Object.values(prod).map((p) => { p.L.sort((a, b) => a.data.localeCompare(b.data)); p.ult = p.L[p.L.length - 1]; p.ant = p.L[p.L.length - 2]; p.var = p.ant ? p.ult.pu / p.ant.pu - 1 : null; return p; }).sort((a, b) => a.nome.localeCompare(b.nome, "pt"));
    const alta = lista.filter((p) => p.var != null && p.var > 0.05);
    let out = `<div class="kpis">` + kpi("Insumos com preço", String(lista.length), "pedidos de 1 item do app de estoque") + kpi("Subiram mais de 5%", String(alta.length), alta.map((p) => p.nome).slice(0, 3).join(", "), alta.length ? "w" : "g") + kpi("Pedidos com vários itens", String(varios.length), "sem preço por item") + `</div>`;
    out += card("Último preço pago", lista.length ? `<div class="scroll"><table class="tb"><thead><tr><th>Insumo</th><th>Fornecedor</th><th>Data</th><th class="num">Qtd</th><th class="num">Preço</th><th class="num">Variação</th></tr></thead><tbody>${lista.map((p) => `<tr><td><b>${esc(p.nome)}</b>${p.L.length > 1 ? `<div class="small mut">${p.L.length} compras · menor ${brl(Math.min(...p.L.map((x) => x.pu)))}/${esc(p.un)}</div>` : ""}</td><td>${esc(p.ult.fav)}<div class="small mut">${esc(p.ult.cc || "")}</div></td><td>${dBR(p.ult.data)}</td><td class="num">${num(p.ult.q)} ${esc(p.un)}</td><td class="num"><b>${brl(p.ult.pu)}</b>/${esc(p.un)}</td><td class="num">${p.var == null ? `<span class="mut">1ª compra</span>` : `<span class="chip ${p.var > 0.05 ? "bad" : p.var < -0.02 ? "ok" : ""}">${p.var > 0 ? "▲" : p.var < 0 ? "▼" : ""} ${pct(Math.abs(p.var))}</span><div class="small mut">antes ${brl(p.ant.pu)} · ${esc(p.ant.fav)}</div>`}</td></tr>`).join("")}</tbody></table></div>` : vazio("Ainda não há pedidos com um item só vindos do app de estoque."));
    if (varios.length) out += card("Pedidos com vários itens", `<div class="pb">${varios.sort((a, b) => b.data.localeCompare(a.data)).map((o) => `<div class="gs-it"><div><b>${esc(o.fav)}</b> <span class="small mut">pedido ${esc(o.numero || "")} · ${dBR(o.data)} · ${esc(o.cc || "")}</span><div class="small">${o.itens.map((i) => `${num(i.q)} ${esc(i.un)} ${esc(i.nome)}`).join(" · ")}</div></div><span class="v">${brl(o.valor)}</span></div>`).join("")}</div><p class="small mut pb" style="margin:0">O app de estoque manda só o total desses pedidos. Para ver o preço de cada item aqui, ele precisa mandar o preço por item junto com o pedido.</p>`);
    return out;
  }

  // ---------- 4. Fluxo de caixa 30 dias ----------
  function rFluxo() {
    const f = F(), h = hoje(), c = cfg(), sal = c.saldo || {};
    const L = abertos();
    // vendas que entram na conta (sem iFood): média por dia da semana nas últimas 4 semanas
    const ini28 = addDias(h, -28), porDow = [0, 0, 0, 0, 0, 0, 0], nDow = [0, 0, 0, 0, 0, 0, 0], diasVistos = {};
    f.entTodas().filter((e) => e.tipo === "venda" && e.canal !== "ifood" && e.data >= ini28 && e.data < h && (!f.lojaG || e.loja === f.lojaGId())).forEach((e) => {
      const dow = new Date(e.data + "T12:00:00").getDay(); porDow[dow] += f.valE(e) - (+e.onl || 0) - (+e.vpar || 0); if (!diasVistos[e.data]) { diasVistos[e.data] = 1; nDow[dow]++; }
    });
    const media = porDow.map((v, i) => (nDow[i] ? v / nDow[i] : 0));
    const rep = f.entTodas().filter((e) => e.tipo === "ifood" && e.rec === "receber" && e.data && (!f.lojaG || e.loja === f.lojaGId()));
    let saldo = +sal.valor || 0, menor = Infinity, menorD = "", totE = 0, totS = 0, primeiroNeg = "";
    const linhas = [];
    for (let i = 0; i < 30; i++) {
      const d = addDias(h, i);
      const sai = L.filter((x) => (i === 0 ? x.venc <= d : x.venc === d)).reduce((a, x) => a + (+x.valor || 0), 0);
      const ifd = rep.filter((e) => (i === 0 ? e.data <= d : e.data === d)).reduce((a, e) => a + (+e.liquido || 0), 0);
      const vd = fluxoVendas ? media[new Date(d + "T12:00:00").getDay()] : 0;
      saldo += ifd + vd - sai; totE += ifd + vd; totS += sai;
      if (saldo < menor) { menor = saldo; menorD = d; }
      if (saldo < 0 && !primeiroNeg) primeiroNeg = d;
      linhas.push({ d, sai, ifd, vd, saldo });
    }
    let out = `<div class="gs-meta"><label class="small" for="gsSaldo">Saldo em conta hoje</label><input id="gsSaldo" type="number" step="0.01" inputmode="decimal" value="${sal.valor ?? ""}" placeholder="0,00"><button type="button" class="btn sm" data-gs="saldo">Salvar</button>${sal.data ? `<span class="small mut">informado em ${dBR(sal.data)}</span>` : ""}<label class="small gs-chk"><input type="checkbox" id="gsFxV" ${fluxoVendas ? "checked" : ""}> somar vendas do salão e delivery (média)</label></div>`;
    out += `<div class="kpis">` + kpi("Entra em 30 dias", brl(totE), fluxoVendas ? "repasses iFood + média de vendas" : "repasses iFood") + kpi("Sai em 30 dias", brl(totS), "boletos a pagar") + kpi("Menor saldo", brl(menor), menorD ? "em " + dBR(menorD) : "", menor < 0 ? "bad" : "g") + kpi("Saldo em 30 dias", brl(saldo), "", saldo < 0 ? "bad" : "") + `</div>`;
    if (primeiroNeg) out += `<div class="card pb gs-alerta">⚠️ O saldo fica negativo em <b>${dBR(primeiroNeg)}</b>. Veja se dá para antecipar recebíveis ou negociar algum boleto antes disso.</div>`;
    out += card("Dia a dia (R$)", `<div class="scroll"><table class="tb gs-fx"><thead><tr><th>Dia</th><th class="num">iFood</th><th class="num">Vendas</th><th class="num">Boletos</th><th class="num">Saldo</th></tr></thead><tbody>${linhas.map((x) => `<tr class="${x.saldo < 0 ? "gs-neg" : ""}"><td>${dCurto(x.d)}</td><td class="num">${x.ifd ? r0(x.ifd) : "—"}</td><td class="num">${x.vd ? r0(x.vd) : "—"}</td><td class="num">${x.sai ? "−" + r0(x.sai) : "—"}</td><td class="num"><b>${r0(x.saldo)}</b></td></tr>`).join("")}</tbody></table></div><p class="small mut pb" style="margin:0">Estimativa. Vendas: média de cada dia da semana nas últimas 4 semanas (dinheiro, pix e cartões; crédito pode cair depois). Hoje inclui os boletos já vencidos. Folha, aluguel e contas sem boleto lançado não entram.</p>`);
    return out;
  }

  // ---------- 5. Taxas ----------
  function rTaxas() {
    const f = F(), m = f.ym, L = lojas();
    const linha = (id, n) => {
      const d = f.dreDe(m, n, "comp"), G = (g, s) => (d.g[g] && d.g[g].s[s]) || 0;
      const tx = (d.g["Taxas de venda e financeiras"] && d.g["Taxas de venda e financeiras"].s) || {};
      let ifTx = 0, maq = 0, out = 0;
      Object.entries(tx).forEach(([k, v]) => { if (/ifood/i.test(k)) ifTx += v; else if (/maquin|cart|stone|cielo|pagbank|pagseguro|getnet|rede|sumup|mercado pago|antecip/i.test(k)) maq += v; else out += v; });
      const ifOutros = G("Marketing e vendas", "Anúncios iFood") + G("Entregas", "Entregas sob demanda iFood");
      const vendas = f.entTodas().filter((e) => e.tipo === "venda" && e.data && e.data.slice(0, 7) === m && (!id || e.loja === id));
      const cartoes = vendas.reduce((a, e) => a + f.cardE(e) + (+e.pix || 0), 0);
      return { n, bruta: d.bruta, ifood: d.rec.ifood, ifTx, ifOutros, cartoes, maq, out, tot: ifTx + ifOutros + maq + out };
    };
    const R = L.map(([id, n]) => linha(id, n)), T = linha(f.lojaG ? (L[0] || [""])[0] : "", f.lojaG ? (L[0] || [, ""])[1] : "");
    let out = `<div class="kpis">` + kpi("iFood: taxas e comissões", brl(T.ifTx), pct(T.ifood ? T.ifTx / T.ifood : NaN) + " das vendas iFood") + kpi("iFood: anúncios e entregas", brl(T.ifOutros), pct(T.ifood ? (T.ifTx + T.ifOutros) / T.ifood : NaN) + " custo total iFood") + kpi("Maquininhas", brl(T.maq), pct(T.cartoes ? T.maq / T.cartoes : NaN) + " das vendas em cartão/pix") + kpi("Todas as taxas", brl(T.tot), pct(T.bruta ? T.tot / T.bruta : NaN) + " do faturamento") + `</div>`;
    out += card("Por loja · " + nomeMes(m), `<div class="scroll"><table class="tb"><thead><tr><th>Loja</th><th class="num">Vendas iFood</th><th class="num">Custo iFood</th><th class="num">% iFood</th><th class="num">Cartão/pix</th><th class="num">Maquininha</th><th class="num">% maq.</th></tr></thead><tbody>${R.map((o) => `<tr><td>${esc(o.n)}</td><td class="num">${brl(o.ifood)}</td><td class="num">${brl(o.ifTx + o.ifOutros)}</td><td class="num"><b>${pct(o.ifood ? (o.ifTx + o.ifOutros) / o.ifood : NaN)}</b></td><td class="num">${brl(o.cartoes)}</td><td class="num">${brl(o.maq)}</td><td class="num"><b>${pct(o.cartoes ? o.maq / o.cartoes : NaN)}</b></td></tr>`).join("")}</tbody></table></div><p class="small mut pb" style="margin:0">iFood: comissões dos repasses importados + mensalidade, anúncios, entregas sob demanda e outros descontos. Maquininha: despesas lançadas em "Taxas de venda e financeiras" com nome de maquininha. Se a maquininha aparece 0%, as taxas dela ainda não estão lançadas (elas vêm descontadas no extrato).</p>`, `<a class="small" href="#ifood">Conferir repasses pedido a pedido</a>`);
    return out;
  }

  // ---------- 6. Pacote do contador ----------
  const csv = (L) => "\ufeff" + L.map((l) => l.map((x) => `"${String(x ?? "").replace(/"/g, '""')}"`).join(";")).join("\r\n");
  const vr = (n) => (Math.round((+n || 0) * 100) / 100).toFixed(2).replace(".", ",");
  const lim = (s) => String(s || "").replace(/[\\/:*?"<>|#&']/g, " ").replace(/\s+/g, " ").trim().slice(0, 50);
  function dadosContador(m) {
    const f = F();
    const D = f.porLojaG(f.todos().filter((c) => f.compDe(c) === m && !c.estoqueDesfeito)).sort((a, b) => f.dataRef(a).localeCompare(f.dataRef(b)));
    const V = f.entTodas().filter((e) => e.tipo === "venda" && (e.data || "").slice(0, 7) === m && f.entDaLojaG(e)).sort((a, b) => (a.data + a.lojaNome).localeCompare(b.data + b.lojaNome));
    return { D, V };
  }
  function rContador() {
    const f = F(), m = f.ym, { D, V } = dadosContador(m);
    const nDocs = D.reduce((a, c) => a + f.docsDe(c).length, 0);
    const semDoc = D.filter((c) => !f.docsDe(c).length);
    let out = `<div class="kpis">` + kpi("Despesas do mês", String(D.length), brl(D.reduce((a, c) => a + (+c.valor || 0), 0))) + kpi("Documentos", String(nDocs), "comprovantes, notas e boletos") + kpi("Sem documento", String(semDoc.length), semDoc.length ? "o contador pode pedir" : "tudo com documento", semDoc.length ? "w" : "g") + kpi("Dias de venda", String(new Set(V.map((e) => e.data)).size), V.length + " registro(s) de venda") + `</div>`;
    out += card("Pacote de " + nomeMes(m), `<div class="pb"><p style="margin-top:0">Um arquivo .zip com tudo do mês, separado por loja:</p><ul class="small"><li><b>01 despesas.csv</b> · data, competência, fornecedor, CNPJ, categoria, loja, forma, conta, situação, valor e nota</li><li><b>02 resumo por loja e categoria.csv</b></li><li><b>03 vendas por dia e loja.csv</b> · dinheiro, pix, débito, crédito e online</li><li><b>04 DRE por loja.csv</b></li><li><b>documentos/</b> · comprovantes, notas e boletos, numa pasta por loja</li></ul><button type="button" class="btn pri" data-gs="zip">Baixar pacote do mês (.zip)</button> <span class="small mut" id="gsZipSt"></span></div>`);
    if (semDoc.length) out += card("Despesas sem documento", `<div class="pb">${semDoc.slice(0, 40).map((c) => `<div class="gs-it"><div><b>${esc(c.fav || c.desc || "")}</b><div class="small mut">${dBR(f.dataRef(c))} · ${esc(c.cc || "")}</div></div><span class="v">${brl(c.valor)}</span></div>`).join("")}</div>`);
    return out;
  }
  async function baixarPacote(btn) {
    const f = F(), m = f.ym, { D, V } = dadosContador(m), st = $("#gsZipSt");
    btn.disabled = true;
    try {
      const arq = [], rot = (c) => (c.cc === "Rateio entre lojas" && Array.isArray(c.rateio) ? c.rateio.map((x) => `${x.cc} ${x.pct}%`).join(" + ") : c.cc || "Sem loja");
      arq.push({ nome: "01 despesas.csv", dados: csv([["Data", "Competência", "Vencimento", "Fornecedor", "CNPJ/CPF", "Descrição", "Tipo", "Categoria", "Loja", "Forma", "Conta", "Situação", "Valor", "NF"]].concat(D.map((c) => [dBR(f.dataRef(c)), f.compDe(c), dBR(c.venc), c.fav || "", c.favDoc || "", c.desc || "", c.tipo || "", f.catNova(c.cat) || "", rot(c), c.forma || "", f.contaNome(c.conta || ""), c.situacao === "apagar" ? "A pagar" : "Pago", vr(c.valor), c.nfNum || ""]))) });
      const res = {};
      D.forEach((c) => f.partesCc(c).forEach(([k, v]) => { const key = k + "|" + (f.catNova(c.cat) || "Sem categoria"); res[key] = (res[key] || 0) + v; }));
      arq.push({ nome: "02 resumo por loja e categoria.csv", dados: csv([["Loja", "Grupo", "Categoria", "Valor"]].concat(Object.entries(res).sort().map(([k, v]) => { const [l, c] = k.split("|"); return [l, c.split(" › ")[0], c, vr(v)]; }))) });
      arq.push({ nome: "03 vendas por dia e loja.csv", dados: csv([["Data", "Loja", "Canal", "Pedidos", "Dinheiro", "Pix", "Débito", "Crédito", "Vale", "Online (app)", "Total"]].concat(V.map((e) => [dBR(e.data), e.lojaNome || e.loja, e.canal || "", e.pedidos || "", vr(e.din), vr(e.pix), vr(e.deb), vr(e.cred), vr(e.vale), vr((+e.onl || 0) + (+e.vpar || 0)), vr(f.valE(e))]))) });
      const L = lojas(), lin = [["Linha", ...L.map(([, n]) => n), "Todas"]];
      const ds = L.map(([, n]) => f.dreDe(m, n, "comp")).concat([f.dreDe(m, "", "comp")]);
      [["Receita bruta", "bruta"], ["(-) Impostos e taxas", "ded"], ["Receita líquida", "liq"], ["(-) Insumos (CMV)", "cmv"], ["Lucro bruto", "lb"], ["(-) Despesas operacionais", "op"], ["Resultado operacional", "res"], ["Fora do resultado (investimentos etc.)", "fora"]].forEach(([r, k]) => lin.push([r, ...ds.map((d) => vr(d[k]))]));
      arq.push({ nome: "04 DRE por loja.csv", dados: csv(lin) });
      const docs = D.flatMap((c) => f.docsDe(c).map((d) => ({ c, d }))), usados = new Set(), falhas = [];
      for (let i = 0; i < docs.length; i++) {
        const { c, d } = docs[i]; if (st) st.textContent = `Baixando documento ${i + 1} de ${docs.length}…`;
        try {
          const blob = await window.__baixar(String(d.id).replace(/^sb:/, ""));
          const ext = (String(d.nome).match(/\.[a-z0-9]{2,4}$/i) || [blob.type === "application/pdf" ? ".pdf" : /image\//.test(blob.type) ? "." + blob.type.split("/")[1] : ""])[0].toLowerCase();
          const pasta = lim(c.cc === "Rateio entre lojas" ? "Rateio entre lojas" : c.cc || "Sem loja");
          let nome = `documentos/${pasta}/${f.dataRef(c) || "sem data"} ${lim(c.fav || c.desc)} - ${lim(d.tipo)}${d.pag ? " pag " + d.pag : ""}`, n = nome, k = 2;
          while (usados.has(n.toLowerCase())) n = nome + " (" + k++ + ")";
          usados.add(n.toLowerCase()); arq.push({ nome: n + ext, dados: blob });
        } catch (e) { falhas.push(`${c.fav || c.desc} (${d.tipo})`); }
      }
      if (falhas.length) arq.push({ nome: "documentos/não baixados.txt", dados: falhas.join("\r\n") });
      const zip = await window.__zip(arq), a = document.createElement("a");
      a.href = URL.createObjectURL(zip); a.download = `Contador ${nomeMes(m)}${f.lojaG ? " - " + lim(f.lojaG) : ""}.zip`; document.body.appendChild(a); a.click();
      setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 4000);
      if (st) st.textContent = `Pronto: ${arq.length} arquivo(s)${falhas.length ? ` · ${falhas.length} documento(s) não baixaram` : ""}.`;
    } catch (e) { F().toast("Não consegui montar o pacote: " + (e.message || e), true); if (st) st.textContent = ""; }
    btn.disabled = false;
  }

  // ---------- 7. Metas e ponto de equilíbrio ----------
  function rMetas() {
    const f = F(), m = f.ym, c = cfg(), metas = c.metas || {}, L = lojas(), h = hoje();
    const dm = diasNoMes(m), ultimoDia = (() => { const ds = f.entTodas().filter((e) => e.tipo === "venda" && (e.data || "").slice(0, 7) === m).map((e) => e.data).sort(); return ds[ds.length - 1] || ""; })();
    const decorridos = m < h.slice(0, 7) ? dm : ultimoDia ? +ultimoDia.slice(8, 10) : 0;
    const base = (() => { const a = mesAnt(m); return f.entTodas().some((e) => e.tipo === "venda" && (e.data || "").slice(0, 7) === a) ? a : m; })();
    const R = L.map(([id, n]) => {
      const vend = vendasDe(id, m + "-01", m + "-" + dm), proj = decorridos ? (vend / decorridos) * dm : 0, meta = +metas[id] || 0;
      const d = f.dreDe(base, n, "comp"), mc = d.bruta ? 1 - (d.ded + d.cmv) / d.bruta : NaN, fixos = d.op, pe = isFinite(mc) && mc > 0 ? fixos / mc : NaN;
      return { id, n, vend, proj, meta, mc, fixos, pe };
    });
    let out = `<p class="small mut" style="margin:0 0 8px">${nomeMes(m)} · ${decorridos} de ${dm} dias com venda${base !== m ? ` · ponto de equilíbrio pelos custos de ${nomeMes(base)}` : " · ponto de equilíbrio pelos custos lançados até agora"}</p>`;
    out += `<div class="gs-metas">${R.map((o) => {
      const pm = o.meta ? o.vend / o.meta : NaN, pp = o.meta ? o.proj / o.meta : NaN;
      return `<div class="card pb gs-mt"><div class="gs-mt-h"><b>${esc(o.n)}</b><span class="small mut">meta</span><input type="number" min="0" step="100" inputmode="decimal" data-gsmeta="${esc(o.id)}" value="${o.meta || ""}" placeholder="definir"></div>
        <div class="gs-mt-v"><div><span class="small mut">vendido</span><b>${brl(o.vend)}</b></div><div><span class="small mut">ritmo até o fim do mês</span><b class="${o.meta ? (pp >= 1 ? "ok" : "bad") : ""}">${brl(o.proj)}</b></div></div>
        ${o.meta ? `<div class="bar gs-bar"><i style="width:${Math.min(100, pm * 100)}%"></i><em style="left:${Math.min(100, (decorridos / dm) * 100)}%"></em></div><div class="small">${pct(pm)} da meta · ${pp >= 1 ? "no ritmo de bater ✓" : "faltam " + brl(o.meta - o.vend)}</div>` : `<div class="small mut">Defina a meta do mês para acompanhar.</div>`}
        <div class="gs-mt-pe small">Ponto de equilíbrio: <b>${isFinite(o.pe) ? brl(o.pe) : "—"}</b>${isFinite(o.mc) ? ` · margem de contribuição ${pct(o.mc)} · custos fixos ${brl(o.fixos)}` : ""}${isFinite(o.pe) ? (o.proj >= o.pe ? ` <span class="chip ok">acima</span>` : ` <span class="chip bad">abaixo</span>`) : ""}</div></div>`;
    }).join("")}</div>`;
    out += `<p class="small mut">Ponto de equilíbrio = custos fixos (despesas operacionais) ÷ margem de contribuição (o que sobra de cada R$ 1 vendido depois de impostos, taxas e insumos). O Administrativo entra só se estiver dividido entre as lojas na DRE.</p>`;
    return out;
  }

  function render() {
    const el = $("#gsCorpo"); if (!el || !F()) return;
    const ab = $("#gsAbas");
    if (ab && !ab.children.length) ab.innerHTML = ABAS.map(([k, t]) => `<button type="button" data-gsaba="${k}">${t}</button>`).join("");
    ab && ab.querySelectorAll("[data-gsaba]").forEach((b) => { b.classList.toggle("on", b.dataset.gsaba === aba); if (b.dataset.gsaba === aba && b.scrollIntoView && ab.scrollWidth > ab.clientWidth) ab.scrollLeft = Math.max(0, b.offsetLeft - 40); });
    const fn = { venc: rVenc, cmv: rCmv, precos: rPrecos, fluxo: rFluxo, taxas: rTaxas, contador: rContador, metas: rMetas }[aba];
    try { el.innerHTML = fn(); } catch (e) { console.error(e); el.innerHTML = vazio("Não consegui montar esta parte: " + esc(e.message || e)); }
  }
  document.addEventListener("click", (e) => {
    const a = e.target.closest("[data-gsaba]");
    if (a) { aba = a.dataset.gsaba; try { localStorage.setItem("fin_gsAba", aba); } catch (x) {} render(); return; }
    const b = e.target.closest("[data-gs]"); if (!b) return;
    const k = b.dataset.gs;
    if (k === "zip") baixarPacote(b);
    else if (k === "saldo") { const v = parseFloat(String($("#gsSaldo").value).replace(",", ".")); salvarCfg({ saldo: { valor: isFinite(v) ? v : 0, data: hoje() } }); }
    else if (k === "avisos") { location.hash = "#permissoes"; setTimeout(() => { const x = document.getElementById("pmAvisosOn"); if (x && !x.hidden) { x.scrollIntoView({ block: "center" }); x.focus(); } }, 400); }
  });
  document.addEventListener("change", (e) => {
    const t = e.target;
    if (t.id === "gsMetaCmv") { const v = parseFloat(t.value); if (v > 0 && v < 100) salvarCfg({ metaCmv: v }); }
    else if (t.id === "gsFxV") { fluxoVendas = t.checked; render(); }
    else if (t.dataset && t.dataset.gsmeta) { const v = parseFloat(t.value); const metas = Object.assign({}, cfg().metas || {}); if (v > 0) metas[t.dataset.gsmeta] = v; else delete metas[t.dataset.gsmeta]; salvarCfg({ metas }); }
  });
  window.Gestao = { render, _t: { itensEntrada } };
})();
