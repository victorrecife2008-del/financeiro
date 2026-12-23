/* Scanner de documento pela câmera (o mesmo do app de estoque): acha as bordas do papel, deixa ajustar os 4 cantos,
   endireita, realça e devolve um arquivo (1 página = foto JPG; várias páginas = PDF) para virar despesa. */
(() => {
const Scan = (() => {
  const carregar = (f) => new Promise((ok, erro) => { const u = URL.createObjectURL(f), im = new Image(); im.onload = () => { URL.revokeObjectURL(u); ok(im); }; im.onerror = () => erro(new Error('Não consegui abrir a foto.')); im.src = u; });
  function paraCanvas(im, max) { const k = Math.min(1, max / Math.max(im.width, im.height)), c = document.createElement('canvas'); c.width = Math.round(im.width * k); c.height = Math.round(im.height * k); c.getContext('2d').drawImage(im, 0, 0, c.width, c.height); return c; }
  // acha o papel (mais claro que o fundo): limiar de Otsu numa versão pequena e os 4 pontos extremos
  // acha o papel: o que é claro E sem cor (mesa de madeira e piso ficam de fora), pega a maior mancha e os 4 cantos dela
  function cantos(c) {
    const k = 260 / Math.max(c.width, c.height), w = Math.max(2, Math.round(c.width * k)), h = Math.max(2, Math.round(c.height * k));
    const t = document.createElement('canvas'); t.width = w; t.height = h; const cx = t.getContext('2d'); cx.drawImage(c, 0, 0, w, h);
    const d = cx.getImageData(0, 0, w, h).data, g = new Uint8Array(w * h), hist = new Array(256).fill(0);
    for (let i = 0; i < w * h; i++) { const r = d[i * 4], gg = d[i * 4 + 1], bb = d[i * 4 + 2], mn = Math.min(r, gg, bb), mx = Math.max(r, gg, bb); const v = Math.max(0, Math.min(255, Math.round(mn - (mx - mn) * 0.8))); g[i] = v; hist[v]++; }
    let soma = 0; for (let i = 0; i < 256; i++) soma += i * hist[i];
    let sB = 0, wB = 0, melhor = 0, lim = 128; for (let i = 0; i < 256; i++) { wB += hist[i]; if (!wB) continue; const wF = w * h - wB; if (!wF) break; sB += i * hist[i]; const mB = sB / wB, mF = (soma - sB) / wF, v = wB * wF * (mB - mF) * (mB - mF); if (v > melhor) { melhor = v; lim = i; } }
    // manchas claras: fica com a maior (prefere a que está mais no meio)
    const rot = new Int32Array(w * h).fill(-1), manchas = []; const fila = new Int32Array(w * h);
    for (let i0 = 0; i0 < w * h; i0++) {
      if (g[i0] <= lim || rot[i0] >= 0) continue;
      const id = manchas.length; let ini = 0, fim = 0, n = 0, sx = 0, sy = 0; fila[fim++] = i0; rot[i0] = id;
      while (ini < fim) { const i = fila[ini++], x = i % w, y = (i / w) | 0; n++; sx += x; sy += y;
        const viz = [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < h - 1 ? i + w : -1];
        for (const j of viz) if (j >= 0 && rot[j] < 0 && g[j] > lim) { rot[j] = id; fila[fim++] = j; } }
      manchas.push({ n, cx: sx / n, cy: sy / n });
    }
    let alvo = -1, nota = 0;
    manchas.forEach((m, id) => { const dc = Math.hypot(m.cx / w - 0.5, m.cy / h - 0.5); const v = m.n * (1 - Math.min(0.6, dc)); if (v > nota) { nota = v; alvo = id; } });
    let tl = null, tr = null, br = null, bl = null, n = 0;
    if (alvo >= 0) for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { if (rot[y * w + x] !== alvo) continue; n++;
      if (!tl || x + y < tl[0] + tl[1]) tl = [x, y]; if (!br || x + y > br[0] + br[1]) br = [x, y];
      if (!tr || x - y > tr[0] - tr[1]) tr = [x, y]; if (!bl || y - x > bl[1] - bl[0]) bl = [x, y]; }
    const fr = n / (w * h);
    if (!tl || fr < 0.12 || fr > 0.97) { const m = 0.04; return [[c.width * m, c.height * m], [c.width * (1 - m), c.height * m], [c.width * (1 - m), c.height * (1 - m)], [c.width * m, c.height * (1 - m)]]; }
    return [tl, tr, br, bl].map((p) => [(p[0] + 0.5) / k, (p[1] + 0.5) / k]);
  }
  // homografia: leva o retângulo de saída (0..W, 0..H) para o quadrilátero da foto
  function homografia(W, H, q) {
    const src = [[0, 0], [W, 0], [W, H], [0, H]], A = [], b = [];
    for (let i = 0; i < 4; i++) { const [x, y] = src[i], [u, v] = q[i]; A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); b.push(u); A.push([0, 0, 0, x, y, 1, -v * x, -v * y]); b.push(v); }
    for (let c = 0; c < 8; c++) { let p = c; for (let r = c + 1; r < 8; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r; [A[c], A[p]] = [A[p], A[c]]; [b[c], b[p]] = [b[p], b[c]];
      for (let r = 0; r < 8; r++) { if (r === c) continue; const f = A[r][c] / A[c][c]; for (let k = c; k < 8; k++) A[r][k] -= f * A[c][k]; b[r] -= f * b[c]; } }
    return b.map((v, i) => v / A[i][i]);
  }
  function endireitar(c, q, max) {
    const d = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
    let W = Math.max(d(q[0], q[1]), d(q[3], q[2])), H = Math.max(d(q[0], q[3]), d(q[1], q[2]));
    const k = Math.min(1, (max || 1700) / Math.max(W, H)); W = Math.max(10, Math.round(W * k)); H = Math.max(10, Math.round(H * k));
    const m = homografia(W, H, q), sd = c.getContext('2d').getImageData(0, 0, c.width, c.height).data, sw = c.width, sh = c.height;
    const o = document.createElement('canvas'); o.width = W; o.height = H; const ox = o.getContext('2d'), od = ox.createImageData(W, H), dd = od.data;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const z = m[6] * x + m[7] * y + 1, u = (m[0] * x + m[1] * y + m[2]) / z, v = (m[3] * x + m[4] * y + m[5]) / z;
      const x0 = Math.max(0, Math.min(sw - 2, u | 0)), y0 = Math.max(0, Math.min(sh - 2, v | 0)), fx = Math.min(1, Math.max(0, u - x0)), fy = Math.min(1, Math.max(0, v - y0));
      const i00 = (y0 * sw + x0) * 4, i10 = i00 + 4, i01 = i00 + sw * 4, i11 = i01 + 4, j = (y * W + x) * 4;
      for (let ch = 0; ch < 3; ch++) dd[j + ch] = (sd[i00 + ch] * (1 - fx) + sd[i10 + ch] * fx) * (1 - fy) + (sd[i01 + ch] * (1 - fx) + sd[i11 + ch] * fx) * fy;
      dd[j + 3] = 255;
    }
    ox.putImageData(od, 0, 0); return o;
  }
  // modo: 'cor' (como está), 'realce' (cinza com contraste) ou 'pb' (preto e branco, bom para ler)
  function filtrar(c, modo) {
    if (modo === 'cor') return c;
    const W = c.width, H = c.height, o = document.createElement('canvas'); o.width = W; o.height = H; const ox = o.getContext('2d'); ox.drawImage(c, 0, 0);
    const im = ox.getImageData(0, 0, W, H), d = im.data, g = new Float32Array(W * H);
    for (let i = 0; i < W * H; i++) g[i] = d[i * 4] * 0.299 + d[i * 4 + 1] * 0.587 + d[i * 4 + 2] * 0.114;
    // fundo local (média numa janela grande, pela imagem integral): tira sombra e deixa o papel branco
    const I = new Float64Array((W + 1) * (H + 1));
    for (let y = 0; y < H; y++) { let lin = 0; for (let x = 0; x < W; x++) { lin += g[y * W + x]; I[(y + 1) * (W + 1) + x + 1] = I[y * (W + 1) + x + 1] + lin; } }
    const r = Math.max(8, Math.round(Math.max(W, H) / 24));
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const x1 = Math.max(0, x - r), y1 = Math.max(0, y - r), x2 = Math.min(W, x + r + 1), y2 = Math.min(H, y + r + 1);
      const media = (I[y2 * (W + 1) + x2] - I[y1 * (W + 1) + x2] - I[y2 * (W + 1) + x1] + I[y1 * (W + 1) + x1]) / ((x2 - x1) * (y2 - y1));
      const v = g[y * W + x]; let out;
      if (modo === 'pb') out = v < media * 0.86 ? 0 : 255;
      else { const n = Math.min(1, v / Math.max(1, media * 0.92)); out = 255 * Math.pow(n, 2.2); }
      const j = (y * W + x) * 4; d[j] = d[j + 1] = d[j + 2] = out;
    }
    ox.putImageData(im, 0, 0); return o;
  }
  function reduzir(c, max) { const k = Math.min(1, max / Math.max(c.width, c.height)); if (k >= 1) return c; const o = document.createElement('canvas'); o.width = Math.round(c.width * k); o.height = Math.round(c.height * k); o.getContext('2d').drawImage(c, 0, 0, o.width, o.height); return o; }
  // nota de quão legível ficou: separação entre tinta e papel (Otsu) e quantidade de tinta razoável
  function legibilidade(c) {
    const t = reduzir(c, 600), d = t.getContext('2d').getImageData(0, 0, t.width, t.height).data, n = t.width * t.height, h = new Array(256).fill(0);
    for (let i = 0; i < n; i++) h[(d[i * 4] * 77 + d[i * 4 + 1] * 150 + d[i * 4 + 2] * 29) >> 8]++;
    let soma = 0, s2 = 0; for (let i = 0; i < 256; i++) { soma += i * h[i]; s2 += i * i * h[i]; }
    const media = soma / n, varT = s2 / n - media * media; let sB = 0, wB = 0, best = 0, lim = 128;
    for (let i = 0; i < 256; i++) { wB += h[i]; if (!wB) continue; const wF = n - wB; if (!wF) break; sB += i * h[i]; const mB = sB / wB, mF = (soma - sB) / wF, v = wB * wF * (mB - mF) ** 2 / (n * n); if (v > best) { best = v; lim = i; } }
    let tinta = 0; for (let i = 0; i <= lim; i++) tinta += h[i]; tinta /= n;
    return (varT > 0 ? best / varT : 0) - (tinta < 0.02 || tinta > 0.35 ? 0.3 : 0);
  }
  const MODOS = ['realce', 'pb', 'cor'];
  function melhorModo(c) { let m = 'realce', nota = -9; MODOS.forEach((x) => { const v = legibilidade(filtrar(reduzir(c, 900), x)) + (x === 'realce' ? 0.03 : 0); if (v > nota) { nota = v; m = x; } }); return m; }
  // página pronta: guarda a versão grande (para ler código de barras e texto) e mostra no formato escolhido
  function pagina(alta, modo) { const base = reduzir(alta, 1700), m = modo === 'auto' ? melhorModo(base) : modo, c = filtrar(base, m); c._alta = alta; c._modo = m; return c; }
  function trocarModo(c, m) { if (!c._alta) return c; const o = filtrar(reduzir(c._alta, 1700), m); o._alta = c._alta; o._modo = m; return o; }
  function girar(c) { const o = document.createElement('canvas'); o.width = c.height; o.height = c.width; const x = o.getContext('2d'); x.translate(o.width, 0); x.rotate(Math.PI / 2); x.drawImage(c, 0, 0); return o; }
  function pdf(paginas) { return new Blob([Pdf.gerar(paginas, paginas.map((c, i) => ({ img: i, wMm: 210, hMm: Math.round(210 * c.height / c.width) })), 0.85)], { type: 'application/pdf' }); }
  return { carregar, paraCanvas, cantos, endireitar, filtrar, girar, pdf, reduzir, pagina, trocarModo, melhorModo, MODOS };
})();

const Pdf = (() => {
  const enc = new TextEncoder();
  function jpegBytes(canvas, qualidade) {
    const b64 = canvas.toDataURL('image/jpeg', qualidade || 0.92).split(',')[1];
    const bin = atob(b64), out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  // paginas: [{ img: índice em imagens, wMm, hMm }], imagens: [canvas]
  function gerar(imagens, paginas, qualidade) {
    const partes = [];
    let tam = 0;
    const offsets = [];
    const add = (x) => { const b = typeof x === 'string' ? enc.encode(x) : x; partes.push(b); tam += b.length; };
    const pt = (mm) => (mm * 72 / 25.4).toFixed(3);
    // objetos: 1 catálogo, 2 páginas, depois imagens, depois (conteúdo + página) por página
    const nImg = imagens.length;
    const idImg = (i) => 3 + i;
    const idCont = (p) => 3 + nImg + p * 2;
    const idPag = (p) => 4 + nImg + p * 2;
    const total = 2 + nImg + paginas.length * 2;
    const obj = (id, corpo) => { offsets[id] = tam; add(id + ' 0 obj\n'); corpo(); add('\nendobj\n'); };
    add('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
    obj(1, () => add('<< /Type /Catalog /Pages 2 0 R >>'));
    obj(2, () => add('<< /Type /Pages /Count ' + paginas.length + ' /Kids [' + paginas.map((_, p) => idPag(p) + ' 0 R').join(' ') + '] >>'));
    imagens.forEach((c, i) => {
      const jpg = jpegBytes(c, qualidade);
      obj(idImg(i), () => {
        add('<< /Type /XObject /Subtype /Image /Width ' + c.width + ' /Height ' + c.height +
          ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ' + jpg.length + ' >>\nstream\n');
        add(jpg); add('\nendstream');
      });
    });
    paginas.forEach((pg, p) => {
      const w = pt(pg.wMm), h = pt(pg.hMm);
      const cs = 'q ' + w + ' 0 0 ' + h + ' 0 0 cm /Im' + pg.img + ' Do Q';
      obj(idCont(p), () => add('<< /Length ' + cs.length + ' >>\nstream\n' + cs + '\nendstream'));
      obj(idPag(p), () => add('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + w + ' ' + h + '] /Resources << /XObject << /Im' + pg.img + ' ' + idImg(pg.img) + ' 0 R >> >> /Contents ' + idCont(p) + ' 0 R >>'));
    });
    const xref = tam;
    let x = 'xref\n0 ' + (total + 1) + '\n0000000000 65535 f \n';
    for (let i = 1; i <= total; i++) x += String(offsets[i]).padStart(10, '0') + ' 00000 n \n';
    add(x + 'trailer\n<< /Size ' + (total + 1) + ' /Root 1 0 R >>\nstartxref\n' + xref + '\n%%EOF');
    const out = new Uint8Array(tam);
    let o = 0;
    partes.forEach((b) => { out.set(b, o); o += b.length; });
    return out;
  }
  return { gerar };
})();

const NOME_MODO = { auto: "✨ Automático", realce: "Realçado", pb: "Preto e branco", cor: "Cor original" };
const toast = (t) => (window.__fin && window.__fin.toast ? window.__fin.toast(t) : alert(t));
function escanear(titulo, opc) {
  opc = opc || {};
  return new Promise((fim) => {
    let dlg = document.getElementById("dlgScan");
    if (!dlg) { dlg = document.createElement("dialog"); dlg.id = "dlgScan"; dlg.className = "scanDlg"; document.body.appendChild(dlg); }
    const pags = [], origs = [], qs = [], rots = []; let foto = null, q = null, modo = "auto", pronto = false, fotoArq = null, anot = "", editar = -1;
    // monta a página: endireita pelos cantos, gira o que a pessoa pediu e realça
    const montarPag = (f, cq, rot, m) => { let a = Scan.endireitar(f, cq, 3400); for (let k = 0; k < (rot || 0); k++) a = Scan.girar(a); return Scan.pagina(a, m || "auto"); };
    const sair = (r) => { if (pronto) return; pronto = true; dlg.close(); fim(r); };
    dlg.onclose = () => { if (!pronto) { pronto = true; fim(null); } };
    const pedirFoto = () => {
      const i = document.createElement("input"); i.type = "file"; i.accept = "image/*"; i.setAttribute("capture", "environment");
      i.onchange = async () => { const f = i.files && i.files[0]; if (!f) return; fotoArq = f;
        try { toast("Recortando o documento…"); const fo = Scan.paraCanvas(await Scan.carregar(f), 4096), cq = Scan.cantos(fo);
          // já recorta e endireita sozinho (como o CamScanner); se ficar errado, a pessoa toca em "Ajustar"
          pags.push(montarPag(fo, cq, 0, modo)); origs.push(f); qs.push(cq); rots.push(0); foto = null; q = null; tela(); toast("");
        } catch (e) { toast(e.message || String(e)); } };
      i.click();
    };
    const tela = () => {
      if (!foto) {
        dlg.innerHTML = `<h3>${titulo}</h3>` +
          (pags.length ? `<p class="small">${pags.length} página(s) pronta(s), recortada(s) sozinho. Se alguma cortou errado, toque em ✎ Ajustar.</p><div class="scanMini">${pags.map((c, i) => `<figure style="margin:0;display:inline-flex;flex-direction:column;gap:4px;align-items:center"><img src="${c.toDataURL("image/jpeg", 0.5)}" alt="Página ${i + 1}"><span style="display:flex;gap:4px"><button type="button" class="btn sm" data-sc="aj" data-i="${i}" title="Ajustar os cantos">✎ Ajustar</button><button type="button" class="btn sm" data-sc="gp" data-i="${i}" title="Girar">↻</button><button type="button" class="btn sm" data-sc="rm" data-i="${i}" title="Tirar esta página">✕</button></span></figure>`).join("")}</div>` : `<p class="small mut">Coloque o papel numa superfície escura, bem iluminado, e fotografe de cima.</p>`) +
          (pags.length && !opc.pdf ? `<label class="small" for="scAnot" style="display:block;margin:10px 0 4px">Escrito à mão no papel (opcional)</label><input id="scAnot" style="width:100%;min-height:42px;border:1px solid #ccd;border-radius:8px;padding:0 10px;box-sizing:border-box;font-size:16px" placeholder="Ex.: Equipamento · PI - Diárias 12 2026 · dividido entre BV e CF" value="${String(anot).replace(/&/g, "&amp;").replace(/"/g, "&quot;")}">` : "") +
          `<div class="scanBts"><button type="button" class="btn pri" data-sc="foto">📷 ${pags.length ? "Fotografar mais uma página" : "Abrir a câmera"}</button>` +
          (pags.length ? `<button type="button" class="btn pri" data-sc="fim">✓ Pronto: ${opc.pdf ? "anexar PDF" : "lançar despesa"}</button>` : "") + `<button type="button" class="btn" data-sc="nao">Cancelar</button></div>`;
      } else {
        dlg.innerHTML = `<h3>Ajuste os cantos</h3><p class="small mut">Arraste as 4 bolinhas até os cantos do documento.</p>` +
          `<div id="scArea" class="scArea"><canvas id="scCv"></canvas>${[0, 1, 2, 3].map((k) => `<div class="scH" data-k="${k}"></div>`).join("")}</div>` +
          `<div class="scanChips">${Object.entries(NOME_MODO).map(([v, t]) => `<button type="button" class="chip${v === modo ? " on" : ""}" data-sc="modo" data-v="${v}">${t}</button>`).join("")}</div>` +
          `<div class="scanBts"><button type="button" class="btn" data-sc="girar">↻ Girar</button><button type="button" class="btn" data-sc="denovo">Tirar de novo</button><button type="button" class="btn pri" data-sc="ok">✓ Usar esta página</button></div>`;
        setTimeout(() => { desenhar(); arrastar(); }, 30);
      }
      if (!dlg.open) dlg.showModal();
    };
    const desenhar = () => {
      const cv = dlg.querySelector("#scCv"); if (!cv || !foto) return;
      cv.width = foto.width; cv.height = foto.height; const x = cv.getContext("2d"); x.drawImage(foto, 0, 0);
      x.strokeStyle = "#1d4ed8"; x.lineWidth = Math.max(3, foto.width / 200); x.fillStyle = "rgba(29,78,216,.12)"; x.beginPath(); q.forEach((p, i) => (i ? x.lineTo(p[0], p[1]) : x.moveTo(p[0], p[1]))); x.closePath(); x.fill(); x.stroke();
      const r = cv.getBoundingClientRect(), k = r.width / foto.width;
      dlg.querySelectorAll(".scH").forEach((h) => { const p = q[+h.dataset.k]; h.style.left = p[0] * k + "px"; h.style.top = p[1] * k + "px"; });
    };
    const arrastar = () => {
      const area = dlg.querySelector("#scArea"); if (!area) return; let ativo = -1;
      const pos = (e) => { const r = area.getBoundingClientRect(), k = foto.width / r.width; return [Math.max(0, Math.min(foto.width, (e.clientX - r.left) * k)), Math.max(0, Math.min(foto.height, (e.clientY - r.top) * k))]; };
      area.addEventListener("pointerdown", (e) => { const p = pos(e); let m = 1e18; q.forEach((c, i) => { const d = (c[0] - p[0]) ** 2 + (c[1] - p[1]) ** 2; if (d < m) { m = d; ativo = i; } }); area.setPointerCapture(e.pointerId); q[ativo] = p; desenhar(); e.preventDefault(); });
      area.addEventListener("pointermove", (e) => { if (ativo < 0) return; q[ativo] = pos(e); desenhar(); e.preventDefault(); });
      const solta = () => { ativo = -1; }; area.addEventListener("pointerup", solta); area.addEventListener("pointercancel", solta);
    };
    dlg.oninput = (e) => { if (e.target && e.target.id === "scAnot") anot = e.target.value; };
    dlg.onclick = (e) => {
      const b = e.target.closest("[data-sc]"); if (!b) return; const a = b.dataset.sc;
      if (a === "foto") pedirFoto();
      else if (a === "nao") sair(null);
      else if (a === "modo") { modo = b.dataset.v; dlg.querySelectorAll('[data-sc="modo"]').forEach((x) => x.classList.toggle("on", x === b)); }
      else if (a === "girar") { const o = foto; foto = Scan.girar(o); q = q.map((p) => [o.height - p[1], p[0]]); q = [q[3], q[0], q[1], q[2]]; tela(); }
      else if (a === "denovo") { if (editar >= 0) { [pags, origs, qs, rots].forEach((l) => l.splice(editar, 1)); editar = -1; } foto = null; q = null; tela(); pedirFoto(); }
      else if (a === "aj") { const i = +b.dataset.i; b.disabled = true; Scan.carregar(origs[i]).then((im) => { foto = Scan.paraCanvas(im, 4096); q = qs[i].map((p) => p.slice()); editar = i; modo = pags[i]._modo || modo; tela(); }).catch((e) => toast(e.message || String(e))); }
      else if (a === "gp") { const i = +b.dataset.i; rots[i] = ((rots[i] || 0) + 1) % 4; const c = pags[i]; const n = Scan.pagina(Scan.girar(c._alta), c._modo); pags[i] = n; tela(); }
      else if (a === "rm") { const i = +b.dataset.i; [pags, origs, qs, rots].forEach((l) => l.splice(i, 1)); tela(); }
      else if (a === "ok") { b.disabled = true; b.textContent = "Ajustando…"; setTimeout(() => { try { const pg = montarPag(foto, q, editar >= 0 ? rots[editar] : 0, modo); if (editar >= 0) { pags[editar] = pg; qs[editar] = q; } else { pags.push(pg); origs.push(fotoArq); qs.push(q); rots.push(0); } } catch (err) { toast("Não consegui ajustar: " + (err.message || err)); } editar = -1; foto = null; q = null; tela(); }, 30); }
      else if (a === "fim") {
        b.disabled = true; b.textContent = "Preparando…";
        const nome = "escaneado-" + new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-");
        // cada página vira uma foto (boleto numa, nota na outra): o app lê uma a uma e liga a nota ao boleto
        const an = (dlg.querySelector("#scAnot") || {}).value || anot; anot = an;
        // arquivo final em alta resolução (a miniatura da tela é menor): leitura do texto e do código de barras melhor
        const finais = pags.map((c) => { try { return c._alta ? Scan.filtrar(Scan.reduzir(c._alta, 3000), c._modo) : c; } catch (e) { return c; } });
        // anexar documento: um PDF só, com todas as páginas recortadas e endireitadas
        if (opc.pdf) { setTimeout(() => { try { sair([new File([Scan.pdf(finais)], (opc.nome || nome) + ".pdf", { type: "application/pdf" })]); } catch (e) { toast("Não consegui montar o PDF: " + (e.message || e)); sair(null); } }, 20); return; }
        Promise.all(finais.map((c, i) => new Promise((ok) => c.toBlob((bl) => { const f = new File([bl], nome + (pags.length > 1 ? "-pag" + (i + 1) : "") + ".jpg", { type: "image/jpeg" }); f._orig = origs[i] || null; if (an.trim()) f._anot = an.trim(); ok(f); }, "image/jpeg", 0.92)))).then(sair);
      }
    };
    tela(); pedirFoto();
  });
}
window.__escanear = escanear;
})();
