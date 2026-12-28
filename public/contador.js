/* Pacote para a contabilidade: um .zip do mês (ou período) com despesas, resumo por loja e categoria,
   vendas por dia e loja, DRE por loja e os documentos numa pasta por loja. Só lê; não muda nada. */
(function () {
  const F = () => window.__fin;
  const csv = (L) => "\ufeff" + L.map((l) => l.map((x) => `"${String(x ?? "").replace(/"/g, '""')}"`).join(";")).join("\r\n");
  const vr = (n) => (Math.round((+n || 0) * 100) / 100).toFixed(2).replace(".", ",");
  const lim = (s) => String(s || "").replace(/[\\/:*?"<>|#&']/g, " ").replace(/\s+/g, " ").trim().slice(0, 50);
  const dBR = (s) => (/^\d{4}-\d{2}-\d{2}/.test(s || "") ? s.slice(0, 10).split("-").reverse().join("/") : "");
  const nomeMes = (m) => { const [y, mm] = m.split("-").map(Number); const s = new Date(y, mm - 1, 1).toLocaleDateString("pt-BR", { month: "long", year: "numeric" }); return s[0].toUpperCase() + s.slice(1); };
  const RAT = "Rateio entre lojas";

  async function pacote(btn) {
    const f = F(); if (!f || !window.__zip) return;
    const m = f.ym, rotulo = nomeMes(m) + (f.lojaG ? " - " + lim(f.lojaG) : "");
    const D = f.porLojaG(f.todos().filter((c) => f.compDe(c) === m && !c.estoqueDesfeito)).sort((a, b) => f.dataRef(a).localeCompare(f.dataRef(b)));
    const V = f.entTodas().filter((e) => e.tipo === "venda" && (e.data || "").slice(0, 7) === m && f.entDaLojaG(e)).sort((a, b) => (a.data + (a.lojaNome || "")).localeCompare(b.data + (b.lojaNome || "")));
    if (!D.length && !V.length) { f.toast("Nada lançado em " + nomeMes(m) + ".", true); return; }
    const txt = btn.textContent; btn.disabled = true;
    try {
      const arq = [], rot = (c) => (c.cc === RAT && Array.isArray(c.rateio) ? c.rateio.map((x) => `${x.cc} ${x.pct}%`).join(" + ") : c.cc || "Sem loja");
      arq.push({ nome: "01 despesas.csv", dados: csv([["Data", "Competência", "Vencimento", "Fornecedor", "CNPJ/CPF", "Descrição", "Tipo", "Categoria", "Loja", "Forma", "Conta", "Situação", "Valor", "Nota fiscal", "Chave da nota"]].concat(D.map((c) => [dBR(f.dataRef(c)), f.compDe(c), dBR(c.venc), c.fav || "", c.favDoc || "", c.desc || "", c.tipo || "", f.catNova(c.cat) || "", rot(c), c.forma || "", f.contaNome(c.conta || ""), c.situacao === "apagar" ? "A pagar" : "Pago", vr(c.valor), c.nfNum || (c.nfStatus === "com" ? "sim" : ""), c.nfChave || ""]))) });
      const res = {};
      D.forEach((c) => f.partesCc(c).forEach(([k, v]) => { const key = k + "|" + (f.catNova(c.cat) || "Sem categoria"); res[key] = (res[key] || 0) + v; }));
      arq.push({ nome: "02 resumo por loja e categoria.csv", dados: csv([["Loja", "Grupo", "Categoria", "Valor"]].concat(Object.entries(res).sort().map(([k, v]) => { const [l, c] = k.split("|"); return [l, c.split(" › ")[0], c, vr(v)]; }))) });
      arq.push({ nome: "03 vendas por dia e loja.csv", dados: csv([["Data", "Loja", "Canal", "Pedidos", "Dinheiro", "Pix", "Débito", "Crédito", "Vale", "Online (app)", "Total"]].concat(V.map((e) => [dBR(e.data), e.lojaNome || e.loja, e.canal || "", e.pedidos || "", vr(e.din), vr(e.pix), vr(e.deb), vr(e.cred), vr(e.vale), vr((+e.onl || 0) + (+e.vpar || 0)), vr(f.valE(e))]))) });
      const L = f.lojasVendas().filter(([, n]) => !f.lojaG || f.mesmaLoja(n, f.lojaG));
      const ds = L.map(([, n]) => f.dreDe(m, n)).concat(f.lojaG ? [] : [f.dreDe(m, "")]);
      const lin = [["Linha", ...L.map(([, n]) => n), ...(f.lojaG ? [] : ["Todas"])]];
      [["Receita bruta", "bruta"], ["(-) Impostos e taxas", "ded"], ["Receita líquida", "liq"], ["(-) Insumos (CMV)", "cmv"], ["Lucro bruto", "lb"], ["(-) Despesas operacionais", "op"], ["Resultado operacional", "res"], ["Fora do resultado (investimentos etc.)", "fora"]].forEach(([r, k]) => lin.push([r, ...ds.map((d) => vr(d[k]))]));
      arq.push({ nome: "04 DRE por loja.csv", dados: csv(lin) });
      const docs = D.flatMap((c) => f.docsDe(c).map((d) => ({ c, d }))), usados = new Set(), falhas = [];
      for (let i = 0; i < docs.length; i++) {
        const { c, d } = docs[i]; btn.textContent = `Baixando ${i + 1} de ${docs.length}…`;
        try {
          const blob = await window.__baixar(String(d.id));
          const ext = (String(d.nome).match(/\.[a-z0-9]{2,4}$/i) || [blob.type === "application/pdf" ? ".pdf" : /image\//.test(blob.type) ? "." + blob.type.split("/")[1] : ""])[0].toLowerCase();
          const pasta = lim(c.cc || "Sem loja");
          let nome = `documentos/${pasta}/${f.dataRef(c) || "sem data"} ${lim(c.fav || c.desc)} - ${lim(d.tipo)}${d.pag ? " pag " + d.pag : ""}`, n = nome, k = 2;
          while (usados.has(n.toLowerCase())) n = nome + " (" + k++ + ")";
          usados.add(n.toLowerCase()); arq.push({ nome: n + ext, dados: blob });
        } catch (e) { falhas.push(`${c.fav || c.desc} (${d.tipo})`); }
      }
      if (falhas.length) arq.push({ nome: "documentos/não baixados.txt", dados: falhas.join("\r\n") });
      const zip = await window.__zip(arq), a = document.createElement("a");
      a.href = URL.createObjectURL(zip); a.download = `Contabilidade ${rotulo}.zip`; document.body.appendChild(a); a.click();
      setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 4000);
      f.toast(`Pacote da contabilidade pronto: ${D.length} despesa(s), ${docs.length - falhas.length} documento(s)${falhas.length ? `, ${falhas.length} não baixaram` : ""}.`);
    } catch (e) { F().toast("Não consegui montar o pacote: " + (e.message || e), true); }
    btn.disabled = false; btn.textContent = txt;
  }
  document.addEventListener("click", (e) => { const b = e.target.closest("[data-contab]"); if (b) pacote(b); });
})();
