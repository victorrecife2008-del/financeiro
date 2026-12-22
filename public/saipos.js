/* Importação de vendas da Saipos: planilha "Vendas por período" (.xlsx/.csv) ou o PDF desse relatório.
   Agrupa por dia e canal (salão, delivery próprio, iFood) e por forma de pagamento.
   Cada dia+canal vira uma venda com id fixo (saipos-AAAA-MM-DD-canal): importar de novo substitui, não duplica. */
(() => {
const F = window.__fin, { esc, brl, dBR, toast, paginas, setMes } = F;
const $s = s => document.querySelector(s);
const r2 = n => Math.round((+n || 0) * 100) / 100;
const semAcento = s => String(s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();

/* ---------- leitor de .xlsx sem biblioteca externa ---------- */
async function inflar(bytes) {
  const ds = new DecompressionStream("deflate-raw");
  const out = new Blob([bytes]).stream().pipeThrough(ds);
  return new Uint8Array(await new Response(out).arrayBuffer());
}
async function unzip(buf) {
  const u = new Uint8Array(buf), dv = new DataView(buf), arq = {};
  let e = u.length - 22;
  while (e >= 0 && dv.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new Error("arquivo .xlsx inválido");
  let p = dv.getUint32(e + 16, true);
  const n = dv.getUint16(e + 10, true), td = new TextDecoder();
  for (let i = 0; i < n; i++) {
    const met = dv.getUint16(p + 10, true), tam = dv.getUint32(p + 20, true);
    const ln = dv.getUint16(p + 28, true), lx = dv.getUint16(p + 30, true), lc = dv.getUint16(p + 32, true);
    const off = dv.getUint32(p + 42, true), nome = td.decode(u.subarray(p + 46, p + 46 + ln));
    arq[nome] = { met, tam, off };
    p += 46 + ln + lx + lc;
  }
  const ler = async nome => {
    const a = arq[nome]; if (!a) return null;
    const ini = a.off + 30 + dv.getUint16(a.off + 26, true) + dv.getUint16(a.off + 28, true);
    const dados = u.subarray(ini, ini + a.tam);
    return td.decode(a.met === 8 ? await inflar(dados) : dados);
  };
  return { nomes: Object.keys(arq), ler };
}
const colIdx = ref => { let n = 0; for (const c of ref.replace(/\d+/g, "")) n = n * 26 + (c.charCodeAt(0) - 64); return n - 1; };
async function lerXlsx(buf, todas) {
  const z = await unzip(buf), xml = s => new DOMParser().parseFromString(s, "application/xml");
  const ss = [];
  const tss = await z.ler("xl/sharedStrings.xml");
  if (tss) for (const si of xml(tss).getElementsByTagName("si")) ss.push([...si.getElementsByTagName("t")].map(t => t.textContent).join(""));
  const nome = z.nomes.find(n => n === "xl/worksheets/sheet1.xml") || z.nomes.find(n => /^xl\/worksheets\/[^/]+\.xml$/.test(n));
  if (!nome) throw new Error("planilha vazia");
  if (todas) { // todas as abas, cada uma com as suas linhas
    const abas = z.nomes.filter(n => /^xl\/worksheets\/sheet\d+\.xml$/.test(n)).sort((a, b) => +a.match(/(\d+)\.xml$/)[1] - +b.match(/(\d+)\.xml$/)[1]);
    const out = []; for (const n of abas) out.push(await lerAba(n)); return out;
  }
  return lerAba(nome);
  async function lerAba(nome) {
  const linhas = [];
  for (const row of xml(await z.ler(nome)).getElementsByTagName("row")) {
    const l = [];
    for (const c of row.getElementsByTagName("c")) {
      const t = c.getAttribute("t"), v = c.getElementsByTagName("v")[0];
      let val = t === "inlineStr" ? [...c.getElementsByTagName("t")].map(x => x.textContent).join("") : v ? v.textContent : "";
      if (t === "s") val = ss[+val] ?? "";
      else if (t !== "str" && t !== "inlineStr" && val !== "" && !isNaN(val)) val = +val;
      l[colIdx(c.getAttribute("r") || "A")] = val;
    }
    linhas.push(l);
  }
  return linhas;
  }
}
function lerCsv(txt) {
  const sep = (txt.split("\n")[0].match(/;/g) || []).length > (txt.split("\n")[0].match(/,/g) || []).length ? ";" : ",";
  const out = []; let l = [], c = "", q = false;
  for (let i = 0; i < txt.length; i++) {
    const ch = txt[i];
    if (q) { if (ch === '"') { if (txt[i + 1] === '"') { c += '"'; i++; } else q = false; } else c += ch; }
    else if (ch === '"') q = true;
    else if (ch === sep) { l.push(c); c = ""; }
    else if (ch === "\n" || ch === "\r") { if (ch === "\r" && txt[i + 1] === "\n") i++; l.push(c); out.push(l); l = []; c = ""; }
    else c += ch;
  }
  if (c || l.length) { l.push(c); out.push(l); }
  return out.map(l => l.map(v => { const s = v.trim(); return /^-?\d+(,\d+)?$/.test(s) ? +s.replace(",", ".") : s; }));
}

/* ---------- regras ---------- */
const numBR = v => typeof v === "number" ? v : (() => { let s = String(v ?? "").replace(/\s|R\$/g, ""); if (!s) return 0; if (s.includes(",")) s = s.replace(/\./g, "").replace(",", "."); const n = parseFloat(s); return isFinite(n) ? n : 0; })();
function dataISO(v) {
  if (typeof v === "number" && v > 20000) { const d = new Date(Math.round((v - 25569) * 864e5)); return d.toISOString().slice(0, 10); }
  const m = String(v ?? "").match(/(\d{2})\/(\d{2})\/(\d{4})/); if (m) return `${m[3]}-${m[2]}-${m[1]}`;
  const m2 = String(v ?? "").match(/(\d{4})-(\d{2})-(\d{2})/); return m2 ? m2[0] : "";
}
function formaDe(pag) {
  const partes = String(pag ?? "").split(",").map(semAcento).filter(p => p && !/voucher|desconto|nao cadastrado/.test(p));
  const p = partes[0] || "";
  if (/online/.test(p)) return "onl";
  if (/dinheiro/.test(p)) return "din";
  if (/pix/.test(p)) return "pix";
  if (/debito/.test(p)) return "deb";
  if (/vale|voucher|refeic|alimenta|ticket|sodexo|alelo|\bvr\b/.test(p)) return "vale";
  if (/credito|cartao/.test(p)) return "cred";
  return "";
}
function canalDe(tipo, canal) {
  const c = semAcento(canal), t = semAcento(tipo);
  if (/ifood/.test(c)) return "ifood";
  if (!c && (t === "m" || t === "f" || t === "b" || /mesa|salao|ficha|balcao/.test(t))) return "salao";
  return "delivery";
}
const novoG = (data, canal) => ({ data, canal, din: 0, cred: 0, deb: 0, vale: 0, pix: 0, onl: 0, sem: 0, n: 0 });
const totG = g => g.din + g.cred + g.deb + g.vale + g.pix + g.onl + g.sem;
function agruparPlanilha(linhas) {
  let hi = linhas.findIndex(l => l && l.some(v => semAcento(v) === "data da venda"));
  if (hi < 0) throw new Error('não achei a coluna "Data da venda". Exporte o relatório "Vendas por período" da Saipos.');
  const h = linhas[hi].map(semAcento), col = n => h.indexOf(n);
  const iTipo = col("tipo do pedido"), iCanal = col("canal de venda"), iData = col("data da venda"), iPag = col("pagamento"), iCanc = col("esta cancelado"), iTot = col("total");
  if (iTot < 0) throw new Error('não achei a coluna "Total".');
  const g = {}; let ped = 0, canc = 0, tot = 0;
  for (const l of linhas.slice(hi + 1)) {
    if (!l || !l.length) continue;
    const data = dataISO(l[iData]); if (!data) continue;
    if (iCanc >= 0 && semAcento(l[iCanc]).startsWith("s")) { canc++; continue; }
    const v = r2(numBR(l[iTot])); ped++; tot += v;
    const canal = canalDe(iTipo >= 0 ? l[iTipo] : "", iCanal >= 0 ? l[iCanal] : "");
    const k = data + "|" + canal, o = g[k] || (g[k] = novoG(data, canal));
    o[formaDe(iPag >= 0 ? l[iPag] : "") || "sem"] += v; o.n++;
  }
  if (!ped) throw new Error("nenhuma venda encontrada na planilha.");
  return { tipo: "planilha", grupos: Object.values(g), ped, canc, tot: r2(tot) };
}
function agruparPdf(txt) {
  const t = txt.replace(/\s+/g, " ");
  if (!/vendas por per[ií]odo|total dos pedidos/i.test(t)) throw new Error('esse PDF não parece o relatório "Vendas por período" da Saipos.');
  const valor = re => { const m = t.match(re); return m ? numBR(m[1]) : 0; };
  const total = valor(/Total dos pedidos[^R]{0,40}R\$\s*([\d.]+,\d{2})/i);
  if (!total) throw new Error('não achei o "Total dos pedidos" no PDF.');
  const pos = Math.max(0, t.search(/Data inicial/i));
  const datas = [...t.slice(pos).matchAll(/(\d{2}\/\d{2}\/\d{4})/g)].map(m => dataISO(m[1]));
  const ini = datas[0] || "", fim = datas[1] || ini;
  const ped = +((t.match(/Qtde total de pedidos\D{0,10}(\d+)/i) || [])[1] || 0);
  const canc = +((t.match(/Qtde de pedidos cancelados\D{0,10}(\d+)/i) || [])[1] || 0);
  const canais = {}, trecho = t.slice(t.search(/\bCANAL\b/));
  for (const m of trecho.matchAll(/([A-Za-zÀ-ú][A-Za-zÀ-ú.()\/-]*(?: [A-Za-zÀ-ú.()\/-]+){0,4})\s+(\d+)\s+R\$\s*([\d.]+,\d{2})/g)) {
    const nome = m[1].replace(/\b(CANAL|QTDE|VALOR)\b/gi, "").trim(); if (!nome) continue;
    canais[nome] = numBR(m[3]);
  }
  const vIf = r2(Object.entries(canais).filter(([k]) => /ifood/i.test(k)).reduce((s, [, v]) => s + v, 0));
  const vDel = r2(Object.entries(canais).filter(([k]) => !/ifood/i.test(k)).reduce((s, [, v]) => s + v, 0));
  const vSal = r2(total - vIf - vDel);
  const data = fim || ini || "";
  const grupos = [];
  if (vSal > 0) grupos.push({ ...novoG(data, "salao"), sem: vSal });
  if (vDel > 0) grupos.push({ ...novoG(data, "delivery"), sem: vDel });
  if (vIf > 0) grupos.push({ ...novoG(data, "ifood"), onl: vIf });
  return { tipo: "pdf", grupos, ped, canc, tot: r2(total), ini, fim, canais };
}

/* ---------- tela de prévia ---------- */
const NOMES = { salao: "Salão", delivery: "Delivery próprio", ifood: "iFood" };
const FORMAS_V = [["cred", "Crédito"], ["deb", "Débito"], ["vale", "Voucher"], ["din", "Dinheiro"], ["pix", "PIX"], ["onl", "Online"]];
let atual = null, arquivo = null;
function montar() {
  const r = atual, sem = r.grupos.reduce((s, g) => s + g.sem, 0);
  const manuais = r.grupos.filter(g => Object.values(F.ent).some(e => e.tipo === "venda" && e.data === g.data && (e.canal || "salao") === g.canal && e.origem !== "saipos"));
  const jaImp = r.grupos.filter(g => F.ent["saipos-" + g.data + "-" + g.canal]);
  $s("#impInfo").innerHTML = (r.tipo === "pdf"
    ? `<p>Resumo do PDF${r.ini ? ` de <b>${esc(dBR(r.ini))}</b>${r.fim && r.fim !== r.ini ? ` a <b>${esc(dBR(r.fim))}</b>` : ""}` : ""}: ${r.ped ? r.ped + " pedidos válidos, " : ""}total <b>${brl(r.tot)}</b>${r.canc ? ` (${r.canc} cancelado(s) fora)` : ""}.</p>
       <p class="small mut">O PDF não separa por dia nem por forma de pagamento. Escolha a forma de cada canal abaixo. Para ter o detalhe por dia e por forma, prefira a planilha (botão EXPORTAR).</p>
       ${r.ini && r.fim && r.ini !== r.fim ? `<p class="small erro">O período tem mais de um dia: tudo será lançado em uma data só. Ajuste a data abaixo ou exporte um dia por vez.</p>` : ""}
       <div class="f"><label for="impData">Data do lançamento</label><input type="date" id="impData" value="${esc(r.grupos[0]?.data || "")}"></div>`
    : `<p>${r.ped} pedidos válidos · total <b>${brl(r.tot)}</b>${r.canc ? ` · ${r.canc} cancelado(s) ficaram de fora` : ""}.</p>
       ${sem ? `<div class="f"><label for="impSem">${brl(sem)} em pedidos sem forma de pagamento na Saipos. Lançar como</label><select id="impSem">${FORMAS_V.map(([k, n]) => `<option value="${k}">${n}</option>`).join("")}</select></div>` : ""}`)
    + (jaImp.length ? `<p class="small mut">${jaImp.length} dia(s)/canal(is) já tinham sido importados: serão substituídos, sem duplicar.</p>` : "")
    + (manuais.length ? `<p class="small erro">Atenção: já existe venda lançada à mão em ${[...new Set(manuais.map(g => dBR(g.data) + " (" + NOMES[g.canal] + ")"))].join(", ")}. Exclua a manual depois de importar para não contar duas vezes.</p>` : "");
  const linha = (g, i) => r.tipo === "pdf"
    ? `<tr><td>${esc(NOMES[g.canal])}</td><td class="num">${brl(g.sem + g.onl)}</td><td>${g.canal === "ifood" ? `<select data-fi="${i}"><option value="onl">Pago no app do iFood</option><option value="cred">Crédito na entrega</option><option value="deb">Débito na entrega</option><option value="pix">PIX na entrega</option><option value="din">Dinheiro</option></select>` : `<select data-fi="${i}">${FORMAS_V.map(([k, n]) => `<option value="${k}">${n}</option>`).join("")}</select>`}</td></tr>`
    : `<tr><td>${esc(dBR(g.data))}</td><td>${esc(NOMES[g.canal])}<div class="sub">${g.n} pedido(s)</div></td><td class="num">${g.din ? brl(g.din) : "—"}</td><td class="num">${g.cred ? brl(g.cred) : "—"}</td><td class="num">${g.deb ? brl(g.deb) : "—"}</td><td class="num">${g.vale ? brl(g.vale) : "—"}</td><td class="num">${g.pix ? brl(g.pix) : "—"}</td><td class="num">${g.onl ? brl(g.onl) : "—"}</td><td class="num">${g.sem ? brl(g.sem) : "—"}</td><td class="num"><b>${brl(totG(g))}</b></td></tr>`;
  r.grupos.sort((a, b) => a.data.localeCompare(b.data) || "salao delivery ifood".indexOf(a.canal) - "salao delivery ifood".indexOf(b.canal));
  $s("#impTab").innerHTML = r.tipo === "pdf"
    ? `<thead><tr><th>Canal</th><th class="num">Valor</th><th>Forma de pagamento</th></tr></thead><tbody>${r.grupos.map(linha).join("")}</tbody>`
    : `<thead><tr><th>Data</th><th>Canal</th><th class="num">Dinheiro</th><th class="num">Crédito</th><th class="num">Débito</th><th class="num">Voucher</th><th class="num">PIX</th><th class="num">Online</th><th class="num">Sem forma</th><th class="num">Total</th></tr></thead><tbody>${r.grupos.map(linha).join("")}</tbody>`;
  $s("#impOk").textContent = `Importar ${r.grupos.length} lançamento(s)`;
  $s("#impErro").textContent = "";
}
async function abrir(file) {
  if (F.precisaDb()) return;
  arquivo = file;
  try {
    toast("Lendo " + file.name + "…", true);
    const buf = await file.arrayBuffer();
    const head = new Uint8Array(buf.slice(0, 5));
    if (head[0] === 0x25 && head[1] === 0x50) { const { out } = await paginas(file, 10); atual = agruparPdf(out.join("\n")); }
    else if (head[0] === 0x50 && head[1] === 0x4b) atual = agruparPlanilha(await lerXlsx(buf));
    else atual = agruparPlanilha(lerCsv(new TextDecoder().decode(buf)));
    toast("");
    montar(); $s("#dlgImp").showModal();
  } catch (e) { toast("Não foi possível importar: " + (e && e.message || e)); }
}
async function importar() {
  const r = atual, btn = $s("#impOk");
  if (r.tipo === "pdf") {
    const d = $s("#impData").value; if (!d) { $s("#impErro").textContent = "Informe a data."; return; }
    document.querySelectorAll("[data-fi]").forEach(s => { const g = r.grupos[+s.dataset.fi], v = r2(g.sem + g.onl); Object.assign(g, { din: 0, cred: 0, deb: 0, vale: 0, pix: 0, onl: 0, sem: 0, data: d }); g[s.value] = v; });
  } else {
    const fs = $s("#impSem") ? $s("#impSem").value : "cred";
    r.grupos.forEach(g => { if (g.sem) { g[fs] = r2(g[fs] + g.sem); g.semOrig = r2(g.sem); g.sem = 0; } });
  }
  btn.disabled = true; btn.textContent = "Importando…";
  try {
    let arq = "", arqNome = "";
    if (arquivo && F.assets) { try { const up = await F.assets.upload(arquivo); arq = up.id; arqNome = arquivo.name; } catch (e) { } }
    const agora = new Date().toLocaleString("pt-BR");
    for (const g of r.grupos) {
      const id = "saipos-" + g.data + "-" + g.canal, old = F.ent[id] || {};
      const obs = r.tipo === "pdf" ? `Importado da Saipos (PDF${r.ini ? " " + dBR(r.ini) + (r.fim && r.fim !== r.ini ? " a " + dBR(r.fim) : "") : ""})`
        : `Importado da Saipos: ${g.n} pedido(s)${g.semOrig ? `; ${brl(g.semOrig)} sem forma de pagamento na Saipos` : ""}`;
      await F.db.doc("entradas/" + id).set({ tipo: "venda", data: g.data, canal: g.canal, din: r2(g.din), cred: r2(g.cred), deb: r2(g.deb), vale: r2(g.vale), cart: r2(g.cred + g.deb + g.vale), pix: r2(g.pix), onl: r2(g.onl), obs, origem: "saipos", pedidos: g.n || 0, arq: arq || old.arq || "", arqNome: arqNome || old.arqNome || "", criado: old.criado || agora });
    }
    $s("#dlgImp").close();
    toast(`${r.grupos.length} venda(s) importada(s) da Saipos.`);
    const m = r.grupos[0]?.data?.slice(0, 7); if (m && m !== F.ym) setMes(m);
  } catch (e) { $s("#impErro").textContent = "Não foi possível importar: " + (e && e.message || e); }
  finally { btn.disabled = false; btn.textContent = `Importar ${r.grupos.length} lançamento(s)`; }
}
$s("#impArq").addEventListener("change", e => { const f = e.target.files[0]; e.target.value = ""; if (f) abrir(f); });
$s("#impOk").addEventListener("click", importar);
$s("#impCancelar").addEventListener("click", () => $s("#dlgImp").close());
window.__saipos = { agruparPlanilha, agruparPdf, lerXlsx };
})();
