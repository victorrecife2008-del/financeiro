/* Gerador de PDF simples (sem biblioteca externa) para a ficha de conferência de caixa.
   window.__fichaPdf(ops) recebe uma lista de comandos e devolve um Blob application/pdf (A4, Helvetica, WinAnsi). */
(() => {
const W = 595.28, H = 841.89;
// caracteres fora do Latin-1 trocados por equivalentes
const limpa = s => String(s ?? "").replace(/[✓✔]/g, "OK").replace(/[✗✕]/g, "X").replace(/[–—]/g, "-").replace(/[“”]/g, '"').replace(/[‘’]/g, "'").replace(/›/g, ">").replace(/…/g, "...").replace(/[^\x00-\xFF]/g, "?");
const esc = s => limpa(s).replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)").replace(/[\r\n]+/g, " ");
// largura aproximada da Helvetica (em milésimos do corpo) para alinhar à direita e quebrar linhas
const LARG = (() => { const m = {}; const set = (cs, w) => { for (const c of cs) m[c] = w; };
  set(" !,./:;I[]ijlt|'", 278); set('"', 355); set("()-`r{}", 333); set("*", 389); set("^", 469); set("+<=>~", 584); set("#$0123456789?L_Tabcdeghknopquvxyz", 556); set("FJZ", 611); set("&ABEKPSVXY", 667); set("CDHNRUw", 722); set("GOQ", 778); set("M", 833); set("mW", 944); set("%", 889); set("@", 1015); set("s", 500); set("f", 278);
  return m; })();
const largura = (s, tam) => [...limpa(s)].reduce((a, c) => a + (LARG[c] ?? 556), 0) * tam / 1000;

function pdf(ops) {
  const pages = []; let cur = [];
  const novaPag = () => { if (cur.length) pages.push(cur.join("\n")); cur = []; };
  for (const o of ops) {
    if (o.t === "page") { novaPag(); continue; }
    if (o.t === "text") {
      const tam = o.size || 10, fonte = o.bold ? "F2" : "F1";
      let x = o.x; if (o.align === "right") x = o.x - largura(o.s, tam); else if (o.align === "center") x = o.x - largura(o.s, tam) / 2;
      const cor = o.color ? o.color.map(v => (v / 255).toFixed(3)).join(" ") + " rg " : "0 0 0 rg ";
      cur.push(`BT ${cor}/${fonte} ${tam} Tf ${x.toFixed(2)} ${(H - o.y).toFixed(2)} Td (${esc(o.s)}) Tj ET`);
    }
    if (o.t === "line") cur.push(`${(o.w || 0.6)} w ${(o.gray ?? 0.6).toFixed(2)} G ${o.x1.toFixed(2)} ${(H - o.y1).toFixed(2)} m ${o.x2.toFixed(2)} ${(H - o.y2).toFixed(2)} l S`);
    if (o.t === "rect") cur.push(`${(o.fill ?? 0.95).toFixed(3)} g ${o.x.toFixed(2)} ${(H - o.y - o.h).toFixed(2)} ${o.w.toFixed(2)} ${o.h.toFixed(2)} re f`);
  }
  novaPag();
  const objs = [];
  objs.push("<< /Type /Catalog /Pages 2 0 R >>");
  const kids = pages.map((_, i) => `${5 + i * 2} 0 R`).join(" ");
  objs.push(`<< /Type /Pages /Kids [${kids}] /Count ${pages.length} >>`);
  objs.push("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");
  objs.push("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>");
  pages.forEach((c, i) => {
    objs.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${6 + i * 2} 0 R >>`);
    objs.push({ stream: c });
  });
  const enc = s => { const b = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i) & 255; return b; };
  const partes = []; let pos = 0; const offs = [];
  const add = s => { const b = enc(s); partes.push(b); pos += b.length; };
  add("%PDF-1.4\n%\xE2\xE3\xCF\xD3\n");
  objs.forEach((o, i) => {
    offs.push(pos);
    if (typeof o === "string") add(`${i + 1} 0 obj\n${o}\nendobj\n`);
    else { const body = limpa(o.stream); add(`${i + 1} 0 obj\n<< /Length ${body.length} >>\nstream\n${body}\nendstream\nendobj\n`); }
  });
  const xref = pos;
  add(`xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + offs.map(o => String(o).padStart(10, "0") + " 00000 n \n").join(""));
  add(`trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`);
  return new Blob(partes, { type: "application/pdf" });
}

/* Monta a ficha a partir dos dados do fechamento. d = { titulo, loja, dia, situacao, linhas:[{n,esp,cx,sal,sub}], total:{esp,cx,sal},
   obsF, obsC, ifood:[texto...], quem:[texto...], anexos:[nome...], rodape } */
function ficha(d) {
  const ops = [], M = 40; let y = 50;
  const T = (s, x, o = {}) => ops.push({ t: "text", s, x, y, ...o });
  const quebra = (s, max, tam) => { const out = []; let l = ""; for (const w of limpa(s).split(/\s+/)) { const t = l ? l + " " + w : w; if (largura(t, tam) > max && l) { out.push(l); l = w; } else l = t; } if (l) out.push(l); return out; };
  const espaco = n => { if (y + n > H - 50) { ops.push({ t: "page" }); y = 50; } };
  ops.push({ t: "rect", x: 0, y: 0, w: W, h: 8, fill: 0.11 });
  T(d.titulo, M, { size: 16, bold: true }); y += 20;
  T(`${d.loja} - dia ${d.dia}`, M, { size: 11 }); T(d.situacao, W - M, { size: 11, bold: true, align: "right" }); y += 22;
  const cx = [M, 330, 430, W - M];
  ops.push({ t: "rect", x: M - 4, y: y - 12, w: W - 2 * M + 8, h: 18, fill: 0.93 });
  T("Forma pgto.", cx[0], { size: 9, bold: true }); T("Esperado", cx[1], { size: 9, bold: true, align: "right" }); T("Em caixa", cx[2], { size: 9, bold: true, align: "right" }); T("Saldo", cx[3], { size: 9, bold: true, align: "right" }); y += 18;
  for (const l of d.linhas) {
    espaco(18);
    const tam = l.sub ? 8.5 : 10;
    T((l.sub ? "    " : "") + l.n, cx[0], { size: tam, color: l.sub ? [90, 90, 90] : null });
    T(l.esp, cx[1], { size: tam, align: "right", color: l.sub ? [90, 90, 90] : null });
    if (l.cx != null) T(l.cx, cx[2], { size: tam, align: "right" });
    if (l.sal) T(l.sal, cx[3], { size: tam, align: "right", bold: l.sal !== "OK" && l.sal !== "-", color: /^-/.test(l.sal) ? [185, 28, 28] : /^\+/.test(l.sal) ? [180, 83, 9] : l.sal === "OK" ? [21, 128, 61] : null });
    y += l.sub ? 13 : 6;
    if (!l.sub) { ops.push({ t: "line", x1: M, y1: y, x2: W - M, y2: y, gray: 0.85 }); y += 12; }
  }
  espaco(28); y += 6;
  ops.push({ t: "line", x1: M, y1: y - 14, x2: W - M, y2: y - 14, w: 1.2, gray: 0 });
  T("TOTAL", cx[0], { size: 11, bold: true }); T(d.total.esp, cx[1], { size: 11, bold: true, align: "right" }); T(d.total.cx, cx[2], { size: 11, bold: true, align: "right" }); T(d.total.sal, cx[3], { size: 11, bold: true, align: "right", color: /^-/.test(d.total.sal) ? [185, 28, 28] : /^\+/.test(d.total.sal) ? [180, 83, 9] : [21, 128, 61] });
  y += 26;
  const bloco = (tit, linhas) => { if (!linhas || !linhas.length) return; espaco(30); T(tit, M, { size: 10, bold: true }); y += 14; for (const s of linhas) for (const q of quebra(s, W - 2 * M, 9.5)) { espaco(13); T(q, M, { size: 9.5 }); y += 13; } y += 8; };
  bloco("Obs. Fechamento", [d.obsF || "-"]);
  bloco("Obs. Conferência", [d.obsC || "-"]);
  bloco("Conferência iFood", d.ifood);
  bloco("Anexos do caixa", d.anexos);
  bloco("Registro", d.quem);
  espaco(80); y += 40;
  ops.push({ t: "line", x1: M, y1: y, x2: 270, y2: y, gray: 0 }); ops.push({ t: "line", x1: 325, y1: y, x2: W - M, y2: y, gray: 0 });
  y += 12; T("Responsável do turno", 155, { size: 9, align: "center" }); T("Conferido por", 440, { size: 9, align: "center" });
  y += 30; for (const q of quebra(d.rodape || "", W - 2 * M, 7.5)) { T(q, M, { size: 7.5, color: [110, 110, 110] }); y += 10; }
  return pdf(ops);
}
window.__fichaPdf = ficha;
// lista de contas a pagar para conferência (Painel › Próximos vencimentos › PDF)
window.__contasPdf = function (d) {
  const ops = [], M = 36; let y = 46;
  const T = (s, x, o = {}) => ops.push({ t: "text", s, x, y, ...o });
  const corta = (s, max, tam) => { s = limpa(s); while (s && largura(s, tam) > max) s = s.slice(0, -2); return s; };
  const cab = () => { T(d.titulo, M, { size: 15, bold: true }); y += 16; T(d.sub, M, { size: 9, color: [90, 90, 90] }); y += 22; };
  const col = { v: M, f: M + 62, l: 330, fm: 420, val: 500, ok: W - M - 10 };
  const thead = () => { ops.push({ t: "rect", x: M - 4, y: y - 11, w: W - 2 * M + 8, h: 16, fill: 0.92 }); T("Vence", col.v, { size: 8.5, bold: true }); T("Fornecedor / descrição", col.f, { size: 8.5, bold: true }); T("Loja", col.l, { size: 8.5, bold: true }); T("Forma", col.fm, { size: 8.5, bold: true }); T("Valor", col.ok - 10, { size: 8.5, bold: true, align: "right" }); T("Conf.", col.ok + 6, { size: 8.5, bold: true, align: "center" }); y += 16; };
  const quebraPag = (h) => { if (y + h > H - 50) { ops.push({ t: "page" }); y = 46; cab(); thead(); } };
  cab();
  // resumo
  d.resumo.forEach(([l, v], i) => { const x = M + i * 132; ops.push({ t: "rect", x, y: y - 10, w: 124, h: 34, fill: 0.95 }); T(l, x + 6, { size: 7.5, color: [90, 90, 90] }); y += 13; T(v, x + 6, { size: 11, bold: true }); y -= 13; });
  y += 40;
  for (const g of d.grupos) {
    quebraPag(60); T(g.titulo, M, { size: 11, bold: true }); T(g.total, W - M, { size: 11, bold: true, align: "right" }); y += 14; thead();
    for (const c of g.linhas) {
      quebraPag(26);
      T(c.venc, col.v, { size: 8.5 }); T(corta(c.fav, col.l - col.f - 8, 8.5), col.f, { size: 8.5, bold: true });
      T(corta(c.loja, col.fm - col.l - 6, 8), col.l, { size: 8 }); T(corta(c.forma, col.val - col.fm - 4, 8), col.fm, { size: 8 }); T(c.valor, col.ok - 10, { size: 8.5, bold: true, align: "right" });
      ops.push({ t: "line", x1: col.ok, y1: y - 8, x2: col.ok + 10, y2: y - 8, gray: 0.3 }); ops.push({ t: "line", x1: col.ok, y1: y + 2, x2: col.ok + 10, y2: y + 2, gray: 0.3 }); ops.push({ t: "line", x1: col.ok, y1: y - 8, x2: col.ok, y2: y + 2, gray: 0.3 }); ops.push({ t: "line", x1: col.ok + 10, y1: y - 8, x2: col.ok + 10, y2: y + 2, gray: 0.3 });
      if (c.desc) { y += 10; T(corta(c.desc, col.l - col.f - 8, 7.5), col.f, { size: 7.5, color: [100, 100, 100] }); }
      y += 6; ops.push({ t: "line", x1: M, y1: y, x2: W - M, y2: y, gray: 0.85, w: 0.4 }); y += 11;
    }
    y += 10;
  }
  quebraPag(60); y += 6; ops.push({ t: "line", x1: M, y1: y - 10, x2: W - M, y2: y - 10, gray: 0, w: 1 });
  T("Total", M, { size: 12, bold: true }); T(d.total, W - M, { size: 12, bold: true, align: "right" }); y += 40;
  ops.push({ t: "line", x1: M, y1: y, x2: 270, y2: y, gray: 0 }); ops.push({ t: "line", x1: 325, y1: y, x2: W - M, y2: y, gray: 0 });
  y += 12; T("Conferido por", 155, { size: 9, align: "center" }); T("Data", 440, { size: 9, align: "center" });
  y += 24; T(d.rodape, M, { size: 7.5, color: [110, 110, 110] });
  return pdf(ops);
};
})();
