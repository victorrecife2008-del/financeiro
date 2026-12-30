// Leitura automática grátis, sem IA: tudo roda no aparelho.
// Lê o texto do PDF (ou da foto, com OCR) e procura os dados por regras:
// comprovantes de PIX/TED/boleto, linha digitável de boleto, extratos, relatórios do iFood e notas fiscais.
(function () {
  const MESES = { jan: 1, fev: 2, mar: 3, abr: 4, mai: 5, jun: 6, jul: 7, ago: 8, set: 9, out: 10, nov: 11, dez: 12 };
  const DIN = "(?:\\d{1,3}(?:\\.\\d{3})+|\\d+),\\d{2}";
  const num = s => { const n = parseFloat(String(s || "").replace(/[^\d,.-]/g, "").replace(/\./g, "").replace(",", ".")); return isFinite(n) ? Math.abs(Math.round(n * 100) / 100) : 0; };
  const iso = (y, m, d) => { if (y < 100) y += 2000; if (!(m >= 1 && m <= 12 && d >= 1 && d <= 31)) return ""; return y + "-" + String(m).padStart(2, "0") + "-" + String(d).padStart(2, "0"); };
  // mesma quantidade de caracteres que o original, sem acento e minúsculo (para achar posições)
  const sem = t => Array.from(t, c => c.normalize("NFD")[0]).join("").toLowerCase();
  const limpa = t => String(t || "").replace(/\r/g, "").replace(/[ \t ]+/g, " ").replace(/ *\n */g, "\n");
  const so = s => String(s || "").toUpperCase().replace(/[^0-9A-Z]/g, "");

  function datas(t) {
    const out = [];
    for (const m of t.matchAll(/(\d{2})[\/.-](\d{2})[\/.-](\d{4}|\d{2})(?!\d)/g)) { const v = iso(+m[3], +m[2], +m[1]); if (v) out.push({ i: m.index, v }); }
    for (const m of t.matchAll(/(\d{1,2})(?:\s+de)?[\s\/.-]+(jan|fev|mar|abr|mai|jun|jul|ago|set|out|nov|dez)[a-zç]*\.?(?:\s+de)?[\s\/.-]+(\d{4})/gi)) { const v = iso(+m[3], MESES[m[2].toLowerCase()], +m[1]); if (v) out.push({ i: m.index, v }); }
    return out.sort((a, b) => a.i - b.i);
  }
  // valor logo depois de um rótulo (ex.: "Valor pago: R$ 1.234,56")
  function rotuloValor(n, rotulos) {
    for (const r of rotulos) {
      const m = n.match(new RegExp(r + "[^\\d\\n]{0,40}\\n?[^\\d\\n]{0,12}?-?\\s?(" + DIN + ")(?!\\d)"));
      if (m) return num(m[1]);
    }
    return 0;
  }
  function rotuloData(n, rotulos) {
    for (const r of rotulos) {
      const m = n.match(new RegExp(r + "[^\\n]{0,40}?\\n?[^\\n]{0,15}?((?:\\d{2}[\\/.-]\\d{2}[\\/.-]\\d{2,4})|(?:\\d{1,2}(?:\\s+de)?\\s+(?:jan|fev|mar|abr|mai|jun|jul|ago|set|out|nov|dez)[a-z]*\\.?(?:\\s+de)?\\s+\\d{4}))"));
      if (m) { const d = datas(m[1]); if (d.length) return d[0].v; }
    }
    return "";
  }
  // trecho do texto que começa num rótulo e termina no próximo rótulo de outra seção
  function secao(t, n, rotulos, paradas) {
    let ini = -1;
    let pos = -1;
    for (const r of rotulos) { const m = n.match(new RegExp("(?:^|\\n|\\s)" + r)); if (m && (pos < 0 || m.index < pos || (m.index === pos && m.index + m[0].length > ini))) { pos = m.index; ini = m.index + m[0].length; } }
    if (ini < 0) return "";
    let fim = Math.min(t.length, ini + 450);
    for (const r of paradas) { const re = new RegExp("(?:^|\\n|\\s)" + r, "g"); re.lastIndex = ini + 1; const m = re.exec(n); if (m && m.index > ini && m.index < fim) fim = m.index; }
    return t.slice(ini, fim);
  }
  const IGNORA = /^(nome|cpf|cnpj|documento|instituic|banco|agencia|conta|chave|tipo|valor|data|id|identificador|autentica|codigo|pix|ted|para|de|destino|origem|favorecido|recebedor|pagador|beneficiario|vencimento|emissao|nosso numero|r\$|cpf\/cnpj)\b/;
  function nomeDe(s) {
    if (!s) return "";
    const n = sem(s);
    const m = n.match(/(?:nome|razao social)\s*:?\s*\n?\s*([^\n]{3,80})/);
    if (m) { const i = n.indexOf(m[1]); return s.slice(i, i + m[1].length).replace(/\s*(cpf|cnpj).*$/i, "").trim(); }
    for (const l of s.replace(/^\s*:?/, "").split("\n")) {
      const x = l.trim(), xn = sem(x);
      if (x.length < 3 || !/[a-z]{3}/i.test(x) || IGNORA.test(xn.replace(/^[:\-\s]+/, ""))) continue;
      const nome = x.replace(/^[:\-\s]+/, "").replace(/\s*\b(cpf|cnpj)\b.*$/i, "").replace(/\s*[\d*•]{2,3}[.\s]?[\d*•]{3}[.\s]?[\d*•]{3}.*$/, "").trim();
      if (nome.length < 3 || !/[a-z]{3}/i.test(nome)) continue;
      return nome.slice(0, 80);
    }
    return "";
  }
  // CNPJ numérico só vale com dígito verificador certo (evita pegar pedaço da linha digitável do boleto)
  function cnpjOk(c) {
    c = String(c || "").replace(/\D/g, ""); if (c.length !== 14 || /^(\d)\1+$/.test(c)) return false;
    const dv = (b) => { let s = 0, p = b.length - 7; for (let i = 0; i < b.length; i++) { s += +b[i] * p--; if (p < 2) p = 9; } const r = s % 11; return r < 2 ? 0 : 11 - r; };
    const d1 = dv(c.slice(0, 12)), d2 = dv(c.slice(0, 12) + d1); return d1 === +c[12] && d2 === +c[13];
  }
  function docDe(s) {
    if (!s) return { doc: "", pf: false };
    const cnpj = s.match(/[0-9A-Z]{2}\.?[0-9A-Z]{3}\.?[0-9A-Z]{3}\/?[0-9A-Z]{4}-?\d{2}/);
    if (cnpj && /\//.test(cnpj[0]) || cnpj && so(cnpj[0]).length === 14 && /\d{14}/.test(so(cnpj[0])) && cnpjOk(cnpj[0])) return { doc: so(cnpj[0]), pf: false };
    const cpf = s.match(/\d{3}\.\d{3}\.\d{3}-\d{2}/);
    if (cpf) return { doc: so(cpf[0]), pf: true };
    if (/[*•x]{3}\.?\d{3}\.?\d{3}-?[*•x]{2}/i.test(s) || /\bcpf\b/i.test(s)) return { doc: "", pf: true };
    return { doc: "", pf: false };
  }
  function bancoDe(s) {
    const n = sem(s || "");
    if (/itau|itaú/.test(n)) return ["itau", "Itaú"];
    if (/banco do nordeste|\bbnb\b/.test(n)) return ["bnb", "Banco do Nordeste"];
    if (/pagbank|pagseguro|pag seguro/.test(n)) return ["pagbank", "PagBank"];
    if (/ifood|zoop/.test(n)) return ["ifood", "iFood Pago"];
    if (/nu pagamentos|nubank|\bnu financeira\b/.test(n)) return ["nubank", "Nubank"];
    const m = n.match(/(?:instituicao|banco)\s*:?\s*([a-z][^\n]{2,40})/);
    return m ? ["outro", s.slice(n.indexOf(m[1]), n.indexOf(m[1]) + m[1].length).trim()] : ["", ""];
  }
  // competência: "referência 11/2026", "ref.: nov/2026", "competência 11/2026", "mês de referência: novembro/2026"
  function competencia(t) {
    const MES = { jan: 1, fev: 2, mar: 3, abr: 4, mai: 5, jun: 6, jul: 7, ago: 8, set: 9, out: 10, nov: 11, dez: 12 };
    const n = sem(t || "");
    const m = n.match(/(?:referencia|ref\.?|competencia|mes de referencia|periodo)\s*:?\s*(\d{1,2}|jan\w*|fev\w*|mar\w*|abr\w*|mai\w*|jun\w*|jul\w*|ago\w*|set\w*|out\w*|nov\w*|dez\w*)\s*[\/\-. ]\s*(\d{4}|\d{2})\b/);
    if (!m) return "";
    const mes = /^\d/.test(m[1]) ? +m[1] : MES[m[1].slice(0, 3)];
    let ano = +m[2]; if (ano < 100) ano += 2000;
    return mes >= 1 && mes <= 12 && ano > 2000 && ano < 2100 ? `${ano}-${String(mes).padStart(2, "0")}` : "";
  }
  // nomes do plano de categorias do app (reorganizado a partir das "Categorias financeiras" da Saipos)
  function categoria(n) {
    const O = "Ocupação e utilidades › ", P = "Pessoal › ", I = "Impostos › ", MO = "Manutenção e operação › ", S = "Sistemas e aplicativos › ", T = "Taxas de venda e financeiras › ", SP = "Serviços profissionais › ";
    if (/compesa|saneamento|\bagua\b|abastecimento de agua|esgoto|embasa|cagece|caern|sabesp/.test(n)) return O + "Água";
    if (/neoenergia|celpe|coelba|cosern|enel|equatorial|cemig|energisa|energia eletrica|conta de luz|\bkwh\b/.test(n)) return O + "Luz";
    if (/copergas|\bgas\b|glp|ultragaz|liquigas|supergasbras|botijao/.test(n)) return O + "Gás (GLP)";
    if (/telefon|celular|linha movel/.test(n)) return O + "Telefone";
    if (/internet|claro|vivo|\btim\b|\boi\b|fibra|banda larga|brisanet/.test(n.replace(/(empresas )?na internet|internet banking|internet ip|pagseguro internet/g, " "))) return O + "Internet";
    if (/condominio/.test(n)) return O + "Condomínio";
    if (/\biptu\b/.test(n)) return O + "IPTU";
    if (/aluguel|imobiliaria|locacao/.test(n)) return O + "Aluguel";
    if (/vigilancia|monitoramento|alarme|seguranca/.test(n)) return O + "Segurança e monitoramento";
    if (/\bseguros?\b|seguradora|porto seguro/.test(n)) return O + "Seguro empresarial";
    if (/saipos/.test(n)) return S + "Saipos";
    if (/anota\.?ai/.test(n)) return S + "Anota AI";
    if (/emitte/.test(n)) return S + "Emitte (fiscal)";
    if (/ponto ?mais/.test(n)) return S + "Ponto Mais";
    if (/contabil|contador|honorario/.test(n)) return SP + "Contabilidade";
    if (/nutricionista/.test(n)) return SP + "Nutricionista";
    if (/plano de saude|hapvida|unimed|amil|bradesco saude/.test(n)) return P + "Plano de saúde";
    if (/\biss\b|prefeitura|taxa de licenca/.test(n)) return I + "Municipais (ISS e taxas)";
    if (/icms|sefaz|gnre|\bdae\b/.test(n)) return I + "Estaduais (ICMS)";
    if (/\bpgdas|\bdas[- ]?(simples|mei)\b|documento de arrecadacao do simples|darf|simples nacional|receita federal|\bpis\b|cofins|irpj|csll/.test(n)) return I + "Federais (DAS / Simples)";
    if (/fgts/.test(n)) return P + "FGTS";
    if (/\binss\b|\bgps\b/.test(n)) return P + "INSS";
    if (/ferias/.test(n)) return P + "Férias";
    if (/rescisao/.test(n)) return P + "Rescisões";
    if (/vale transporte/.test(n)) return P + "Vale-transporte";
    if (/folha|salario/.test(n)) return P + "Salários";
    if (/tarifa|pacote de servicos|cesta de servicos|anuidade/.test(n)) return T + "Tarifas bancárias";
    if (/ifood/.test(n)) return T + "Taxas iFood";
    if (/maquininha|stone|cielo|rede s\.?a|getnet|pagseguro|sumup/.test(n)) return T + "Taxas de cartão e maquininha";
    if (/motoboy|motoqueiro|entregador|lalamove|loggi/.test(n)) return "Entregas › Motoboys fixos";
    if (/\bdiarias?\b|diarista|freela/.test(n)) return P + "Mão de obra extra";
    if (/exame (admissional|demissional|periodico)|medicina do trabalho/.test(n)) return P + "Outros gastos com pessoal";
    if (/dedetiz|controle de pragas/.test(n)) return MO + "Dedetização";
    if (/fardamento|uniforme/.test(n)) return "Pessoal › Fardamento";
    if (/luciano lopes da silva|marcelo fraga de oliveira|manu?te?n[cç][aã]o|mantencao|manutencao|conserto|reparo|refrigeracao|eletricista|encanador|assistencia tecnica|exaustor|liquidificador|divisora|amass(ad)?eira|batedeira|cilindro|forno|freezer|geladeira|camara fria/.test(n)) return MO + "Manutenção e consertos";
    if (/limpeza/.test(n)) return MO + "Materiais de limpeza";
    if (/papelaria|escritorio/.test(n)) return MO + "Material de escritório";
    if (/marketing|publicidade|agencia (de )?(marketing|publicidade|propaganda|comunicacao)|agencia digital|anuncio|impulsionamento/.test(n)) return "Marketing e vendas › Agência";
    if (/grafica|panfleto|cardapio impresso/.test(n)) return "Marketing e vendas › Material gráfico";
    if (/ceasa|hortifruti|verdura|frutas/.test(n)) return "Insumos e mercadorias › Hortifrúti / CEASA";
    if (/embalage|descartave|caixa de pizza|embalex/.test(n)) return /caixa de pizza|embalex/.test(n) ? "Insumos e mercadorias › Caixas de pizza" : "Insumos e mercadorias › Embalagens e descartáveis";
    if (/bebida|ambev|coca|refrigerante|cervej/.test(n)) return "Insumos e mercadorias › Bebidas";
    return "Insumos e mercadorias › Mercadorias e insumos";
  }

  // ---- boleto: valor e vencimento saem da própria linha digitável ----
  function vencDoFator(f) {
    if (!f) return "";
    const base = f >= 1000 ? Date.UTC(2025, 1, 22) - 1000 * 864e5 : 0;
    const d = new Date(base + f * 864e5);
    return f >= 1000 ? d.toISOString().slice(0, 10) : "";
  }
  function boleto(t) {
    for (const m of t.matchAll(/\d[\d. ]{42,62}\d/g)) {
      const d = m[0].replace(/\D/g, "");
      if (d.length === 47 && d[0] !== "8") return { linha: d, valor: +d.slice(37) / 100, vencimento: vencDoFator(+d.slice(33, 37)) };
      if (d.length === 44 && d[0] !== "8") return { linha: d, valor: +d.slice(9, 19) / 100, vencimento: vencDoFator(+d.slice(5, 9)) };
      if (d.length === 48 && d[0] === "8") {
        const cod = d.slice(0, 11) + d.slice(12, 23) + d.slice(24, 35) + d.slice(36, 47);
        return { linha: d, valor: /[68]/.test(cod[2]) ? +cod.slice(4, 15) / 100 : 0, vencimento: "" };
      }
    }
    return null;
  }

  // ---- comprovantes de PIX, TED, pagamento de boleto, boleto a pagar ----
  function comprovante(texto) {
    const t = limpa(texto), n = sem(t);
    const r = { forma: "outro", situacao: "pago", favorecido: "", favorecido_doc: "", descricao: "", valor: 0, data_pagamento: "", emissao: "", vencimento: "", banco_pagador: "", banco_pagador_nome: "", pagador_nome: "", pagador_tipo: "", tipo: "Despesa", categoria: "" };
    if (/\bpix\b/.test(n)) r.forma = "pix";
    else if (/boleto|linha digitavel|codigo de barras|beneficiario final/.test(n)) r.forma = "boleto";
    else if (/\bted\b|\bdoc\b|transferencia/.test(n)) r.forma = "ted";
    else if (/cartao de (credito|debito)|maquininha/.test(n)) r.forma = "cartao";
    else if (/recibo/.test(n)) r.forma = "recibo";
    const b = boleto(t);
    if (b) { if (r.forma === "outro" || r.forma === "ted") r.forma = "boleto"; r.vencimento = b.vencimento; }
    r.valor = rotuloValor(n, ["valor pago", "valor do pagamento", "valor da transferencia", "valor transferido", "valor do pix", "total pago", "valor cobrado", "valor total", "valor a pagar", "valor do documento", "\\(=\\)\\s*valor", "valor"]) || (b && b.valor) || 0;
    if (!r.valor) { const vs = [...n.matchAll(new RegExp("r\\$\\s?(" + DIN + ")", "g"))].map(m => num(m[1])); if (vs.length) r.valor = Math.max(...vs); }
    r.vencimento = rotuloData(n, ["data de vencimento", "vencimento"]) || r.vencimento;
    r.emissao = rotuloData(n, ["data do documento", "data de emissao", "emissao", "data do processamento"]);
    // boleto: data do documento/processamento costuma vir na linha de baixo do rótulo; vale a data mais recente antes do vencimento
    if (!r.emissao && r.vencimento && /data (do documento|de processamento|do processamento|processamento)/.test(n)) { const ds = datas(t).map((d) => d.v).filter((v) => v < r.vencimento && v >= "2000").sort(); if (ds.length) r.emissao = ds[ds.length - 1]; }
    const pago = /comprovante(?! de (pagamento|entrega) do sacado)|pagamento (efetuado|realizado|confirmado)|transferencia (realizada|efetuada|enviada)|pix (enviado|realizado|efetuado)|autenticacao|pago em|realizad[oa] em|efetuad[oa] em|transacao concluida/.test(n.replace(/autenticacao mecanica/g, ""));
    if (r.forma === "boleto" && !pago) r.situacao = "apagar";
    if (r.situacao === "pago") {
      r.data_pagamento = rotuloData(n, ["data do pagamento", "data de pagamento", "data da transferencia", "data da transacao", "data da operacao", "pago em", "realizad[oa] em", "efetuad[oa] em", "data e hora", "data/hora", "data"]);
      if (!r.data_pagamento) { const ds = datas(t).filter(d => d.v !== r.vencimento); if (ds.length) r.data_pagamento = ds[0].v; }
    }
    const DEST = ["dados de quem esta recebendo", "quem esta recebendo", "dados do recebedor", "dados do favorecido", "dados do destinatario", "dados do beneficiario", "quem recebeu", "recebedor", "favorecido", "beneficiario", "destinatario", "destino\\s*:?", "para\\s*(?::|\\n)", "pago a\\s*:?"];
    const ORIG = ["dados de quem esta pagando", "quem esta pagando", "dados do pagador", "dados de quem pagou", "quem pagou", "pagador", "dados de origem", "origem\\s*:?", "de\\s*(?::|\\n)"];
    const dest = secao(t, n, DEST, ORIG), orig = secao(t, n, ORIG, DEST);
    r.favorecido = nomeDe(dest);
    { const m = t.match(/nome do (?:recebedor|favorecido|destinat[aá]rio|benefici[aá]rio)\s*:[ \t]*([^\n]+)/i); if (m && m[1].trim().length > 2) r.favorecido = m[1].replace(/\s+/g, " ").trim(); }
    r.favorecido = String(r.favorecido || "").replace(/^(?:nome\s+)?d[oa]s?\s+(?:recebedor|favorecido|destinat[aá]rio|benefici[aá]rio)\s*:\s*/i, "").trim();
    // nome colado com CNPJ/CPF/data da coluna ao lado (comprovante de boleto do Itaú)
    r.favorecido = r.favorecido.replace(/^\d{2}\.\d{3}\.\d{3}\s+(?=[A-Za-zÀ-ú])/, "");
    r.favorecido = r.favorecido.replace(/\s*\d{2}\.\d{3}\.\d{3}\/\d{4}-?\d{2}.*$/, "").replace(/\s*\d{3}\.\d{3}\.\d{3}-\d{2}.*$/, "").replace(/\s+\d{2}\/\d{2}\/\d{4}.*$/, "").replace(/\s+(cpf|cnpj)\b.*$/i, "").trim();
    r.favorecido_doc = docDe(dest).doc;
    const dOrig = docDe(orig);
    r.pagador_nome = nomeDe(orig);
    r.pagador_tipo = dOrig.doc ? (dOrig.pf ? "PF" : "PJ") : (dOrig.pf ? "PF" : "");
    r.pagador_doc = dOrig.doc || "";
    { const e = t.replace(/\s+/g, "").match(/E\d{8}20\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])\d{4}[A-Za-z0-9]{8,14}/); r.e2e = e ? e[0].slice(0, 32).toUpperCase() : ""; }
    r.cnpjs = [...new Set([...t.matchAll(/\d{2}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2}/g)].filter(m => /[./-]/.test(m[0]) || cnpjOk(m[0])).map(m => m[0].replace(/\D/g, "")))];
    // beneficiário sem CNPJ na própria seção: usa o CNPJ do documento que não é de quem pagou nem de uma loja
    if (!r.favorecido_doc && r.forma !== "pix") { const o = r.cnpjs.find((c) => c !== r.pagador_doc && !/^26135660/.test(c) && cnpjOk(c)); if (o) r.favorecido_doc = o; }
    const [bid, bnome] = bancoDe(orig || "");
    r.banco_pagador = bid; r.banco_pagador_nome = bnome;
    if (!r.banco_pagador) { const [b2, n2] = bancoDe(t.slice(0, 300)); r.banco_pagador = b2; r.banco_pagador_nome = n2; }
    // não achou no topo nem nos dados do pagador: procura no comprovante todo (cabeçalho, rodapé, site, SAC),
    // tirando a parte de quem recebeu, para não pegar o banco do recebedor
    if (!r.banco_pagador || r.banco_pagador === "outro") {
      // linhas "instituição:/banco:" saem (costumam ser do recebedor); o resto do texto todo vale
      const [b3, n3] = bancoDe(t.replace(/(?:institui[cç][aã]o|banco)\s*:?[^\n]*/gi, " "));
      if (b3 && b3 !== "outro") { r.banco_pagador = b3; r.banco_pagador_nome = n3; }
      else if (/itau\.com\.br|0800 728 0728|4004[ -]?4828/.test(sem(t))) { r.banco_pagador = "itau"; r.banco_pagador_nome = "Itaú"; }
    }
    const FN = { pix: "PIX", ted: "Transferência", boleto: "Boleto", cartao: "Cartão", recibo: "Recibo", outro: "Pagamento" };
    r.descricao = (FN[r.forma] || "Pagamento") + (r.favorecido ? (r.forma === "boleto" ? " – " : " para ") + r.favorecido : "");
    // categoria pelo texto, sem as linhas do banco de quem recebeu (ex.: "PagSeguro Internet") e sem o rodapé do banco
    r.categoria = categoria(n.replace(/(?:instituicao|banco)\s*:?[^\n]*/g, " ").replace(/efetuad[ao] em[^\n]*|fale conosco[^\n]*/g, " "));
    r.competencia = competencia(t);
    return r;
  }

  // ---- extrato em PDF: só as saídas ----
  function extrato(texto, ano) {
    const out = []; let dia = "";
    for (const bruto of limpa(texto).split("\n")) {
      const l = bruto.trim(); if (!l) continue;
      const n = sem(l);
      const md = l.match(/^(\d{2})[\/.-](\d{2})(?:[\/.-](\d{2,4}))?(?!\d)/) || l.match(/^(\d{1,2})\s+(jan|fev|mar|abr|mai|jun|jul|ago|set|out|nov|dez)[a-z]*\.?(?:\s+(\d{4}))?/i);
      if (md) { const mes = isNaN(+md[2]) ? MESES[md[2].toLowerCase().slice(0, 3)] : +md[2]; const v = iso(md[3] ? +md[3] : +ano, mes, +md[1]); if (v) dia = v; }
      if (!dia || /saldo|s a l d o|total d[eo]s? (lancamentos|creditos|debitos)/.test(n)) continue;
      const vals = [...l.matchAll(new RegExp("(-\\s?)?(?:r\\$\\s?)?(" + DIN + ")(\\s?-|\\s?[dc]\\b)?(?!\\d)", "gi"))];
      if (!vals.length) continue;
      const v = vals[0], suf = (v[3] || "").trim().toLowerCase();
      let deb = null;
      if (v[1] || suf === "-" || suf === "d") deb = true; else if (suf === "c") deb = false;
      if (deb === null) {
        if (/(enviad|pagamento|pagto|\bpag\b|tarifa|debito|saque|compra|boleto|ted env|transf.* env|pix env|iof|juros|encargo|darf|\bdas\b|deb aut|cobranca)/.test(n)) deb = true;
        else if (/(recebid|credito|deposito|resgate|estorno|rendimento|pix rec|ted rec|transf.* rec|venda)/.test(n)) deb = false;
      }
      if (!deb || /aplicacao automatica|resgate automatico|aplic aut|rend pago|rendimento/.test(n)) continue;
      const desc = l.slice(md ? md[0].length : 0, v.index).replace(/^[\s\-–:]+/, "").trim();
      out.push({ d: dia, v: num(v[2]), t: (desc || "Saída").slice(0, 120) });
    }
    return out;
  }

  // ---- relatório / comprovante de repasse do iFood ----
  function ifood(texto) {
    const t = limpa(texto), n = sem(t);
    const r = { periodo_inicio: "", periodo_fim: "", data_repasse: "", bruto: 0, comissao: 0, taxas: 0, promocoes: 0, liquido: 0 };
    r.bruto = rotuloValor(n, ["valor bruto", "vendas brutas", "total (?:de |das )?vendas", "total dos pedidos", "valor dos pedidos", "faturamento"]);
    r.comissao = rotuloValor(n, ["comissao(?: do ifood)?", "taxa de comissao"]);
    let tx = 0;
    for (const m of n.matchAll(new RegExp("(?:^|\\n)([^\\n]*(?:taxa|tarifa|mensalidade|cancelamento|ajuste|estorno)[^\\n]*?)-?\\s?(?:r\\$\\s?)?(" + DIN + ")(?!\\d)", "g"))) if (!/comissao|promoc|cupom/.test(m[1])) tx += num(m[2]);
    r.taxas = Math.round(tx * 100) / 100;
    r.promocoes = rotuloValor(n, ["promocoes(?: custeadas)?", "promocao", "cupons?", "incentivos? (?:da loja|custeados)"]);
    r.liquido = rotuloValor(n, ["valor liquido", "total (?:a )?repassad[oa]", "valor (?:do )?repasse", "total a receber", "valor a receber", "liquido"]);
    if (!r.liquido && r.bruto) r.liquido = Math.round((r.bruto - r.comissao - r.taxas - r.promocoes) * 100) / 100;
    const p = n.match(/(\d{2}\/\d{2}\/\d{2,4})\s*(?:a|ate|-|–)\s*(\d{2}\/\d{2}\/\d{2,4})/);
    if (p) { r.periodo_inicio = datas(p[1])[0]?.v || ""; r.periodo_fim = datas(p[2])[0]?.v || ""; }
    r.data_repasse = rotuloData(n, ["data do repasse", "data de repasse", "repassado em", "data do pagamento", "pago em", "credito em", "data prevista"]);
    return r;
  }

  // ---- nota fiscal em PDF (DANFE, NFC-e, NFS-e) ----
  function nota(texto) {
    const t = limpa(texto), n = sem(t);
    const r = { tipo: "", numero: "", chave: "", emissao: "", valor: 0, emitente: "", emitente_doc: "", descricao: "", categoria: "" };
    const ch = (t.replace(/[^\d\s]/g, " ").match(/(?:\d{4}\s?){10}\d{4}/) || [])[0];
    if (ch) {
      const c = ch.replace(/\D/g, "");
      if (c.length === 44) { r.chave = c; r.tipo = c.slice(20, 22) === "65" ? "NFC-e" : "NF-e"; r.emitente_doc = c.slice(6, 20); r.numero = String(+c.slice(25, 34)); }
    }
    if (!r.tipo) r.tipo = /nfs-?e|nota fiscal de servico|prestador/.test(n) ? "NFS-e" : /cupom|nfc-?e/.test(n) ? "NFC-e" : "outro";
    if (!r.numero) { const m = n.match(/(?:numero da nfs-?e|numero da nota|n[o°º.]{1,2} da nota|nota fiscal\s*n[o°º.]?|nfs-?e\s*n[o°º.]?|n[o°º]\.?)\s*:?\s*(\d{1,12})/); if (m) r.numero = String(+m[1]); }
    r.valor = rotuloValor(n, ["valor total da nota", "valor total da nfs-?e", "valor liquido da nfs-?e", "valor total do servico", "valor dos servicos", "valor total dos servicos", "valor liquido", "valor total", "total da nota", "valor a pagar", "total"]);
    r.emissao = rotuloData(n, ["data de emissao", "data da emissao", "data/hora de emissao", "data e hora da emissao", "emissao", "competencia"]) || (datas(t)[0] || {}).v || "";
    const sec = secao(t, n, ["prestador de servicos?", "dados do prestador", "emitente", "identificacao do emitente"], ["tomador", "destinatario", "dados do tomador", "discriminacao", "produtos", "calculo do imposto"]);
    r.emitente = nomeDe(sec) || nomeDe(t.split("\n").slice(0, 4).join("\n"));
    if (!r.emitente_doc) r.emitente_doc = docDe(sec || t).doc;
    const ds = secao(t, n, ["discriminacao dos servicos", "discriminacao do servico", "descricao do produto", "descricao dos produtos", "descricao"], ["valor", "total", "dados adicionais", "informacoes complementares"]);
    r.descricao = (ds.split("\n").map(x => x.trim()).find(x => x.length > 3) || "").slice(0, 120) || (r.emitente ? "Nota fiscal – " + r.emitente : "Nota fiscal");
    r.categoria = categoria(n);
    return r;
  }

  // ---- OCR grátis para fotos e PDFs escaneados (carrega só quando precisa) ----
  let tess = null;
  function carregarOcr() {
    if (tess) return tess;
    tess = new Promise((ok, erro) => {
      if (window.Tesseract) return ok(window.Tesseract);
      const s = document.createElement("script");
      s.src = "https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js";
      s.onload = () => ok(window.Tesseract); s.onerror = () => { tess = null; erro(new Error("não foi possível carregar o leitor de imagens")); };
      document.head.append(s);
    });
    return tess;
  }
  async function ocr(img) {
    const T = await carregarOcr();
    const r = await T.recognize(img, "por");
    return r && r.data ? r.data.text : "";
  }

  // ---- código de barras da foto (boleto: valor e vencimento; nota: chave de acesso) ----
  let zx = null;
  function carregarZxing() {
    if (zx) return zx;
    zx = new Promise((ok, erro) => {
      if (window.ZXing) return ok(window.ZXing);
      const s = document.createElement("script"); s.src = "zxing.min.js";
      s.onload = () => ok(window.ZXing); s.onerror = () => { zx = null; erro(new Error("leitor de código de barras indisponível")); };
      document.head.append(s);
    });
    return zx;
  }
  async function paraCanvas(img, max) {
    if (img instanceof HTMLCanvasElement) { if (Math.max(img.width, img.height) <= max) return img; }
    const bmp = img instanceof HTMLCanvasElement ? img : await createImageBitmap(img);
    const k = Math.min(1, max / Math.max(bmp.width, bmp.height)), c = document.createElement("canvas");
    c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k); c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height); return c;
  }
  function girar(c) { const o = document.createElement("canvas"); o.width = c.height; o.height = c.width; const x = o.getContext("2d"); x.translate(o.width, 0); x.rotate(Math.PI / 2); x.drawImage(c, 0, 0); return o; }
  async function codigos(img) {
    // foto que passou pelo scanner: o código de barras se lê melhor na foto original (sem o realce)
    if (img && img._orig) { const r = await codigos(img._orig); if (r.length) return r; }
    const achados = new Set();
    try {
      if ("BarcodeDetector" in window) {
        const det = new BarcodeDetector({ formats: ["itf", "code_128", "qr_code"] });
        for (const tam of [2400, 1600]) { const c = await paraCanvas(img, tam); for (const b of await det.detect(c)) achados.add(String(b.rawValue || "")); if (achados.size) break; }
      }
    } catch (e) { /* segue com o ZXing */ }
    if (!achados.size) {
      try {
        const Z = await carregarZxing();
        const hints = new Map([[Z.DecodeHintType.POSSIBLE_FORMATS, [Z.BarcodeFormat.ITF, Z.BarcodeFormat.CODE_128, Z.BarcodeFormat.QR_CODE]], [Z.DecodeHintType.TRY_HARDER, true]]);
        const leitor = new Z.MultiFormatReader(); leitor.setHints(hints);
        const tentar = (c) => { try { const r = leitor.decode(new Z.BinaryBitmap(new Z.HybridBinarizer(new Z.HTMLCanvasElementLuminanceSource(c)))); return r && r.getText(); } catch (e) { return ""; } };
        // 1) a imagem inteira; 2) faixas horizontais (o código costuma ser pequeno na foto), ampliadas; nos dois sentidos
        var recorte = (c, x, y, w, h, alvoW) => { const k = Math.max(1, alvoW / w), o = document.createElement("canvas"); o.width = Math.round(w * k); o.height = Math.round(h * k); const g = o.getContext("2d"); g.imageSmoothingEnabled = true; g.drawImage(c, x, y, w, h, 0, 0, o.width, o.height); return o; };
        const base = await paraCanvas(img, 2600);
        // acha as áreas com cara de código de barras (muitas listras verticais) e tenta cada uma recortada bem justa
        const areas = (c) => {
          const k = Math.min(1, 900 / Math.max(c.width, c.height)), W = Math.round(c.width * k), H = Math.round(c.height * k);
          const o = document.createElement("canvas"); o.width = W; o.height = H; const g = o.getContext("2d"); g.drawImage(c, 0, 0, W, H);
          const px = g.getImageData(0, 0, W, H).data, L = new Float32Array(W * H);
          for (let i = 0; i < W * H; i++) L[i] = px[i * 4] * 0.3 + px[i * 4 + 1] * 0.59 + px[i * 4 + 2] * 0.11;
          const D = new Float32Array(W * H);
          for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) { const i = y * W + x, gx = Math.abs(L[i + 1] - L[i - 1]), gy = Math.abs(L[i + W] - L[i - W]); D[i] = Math.max(0, gx - gy); }
          // média numa janela larga (integral)
          const I = new Float64Array((W + 1) * (H + 1));
          for (let y = 0; y < H; y++) { let r = 0; for (let x = 0; x < W; x++) { r += D[y * W + x]; I[(y + 1) * (W + 1) + x + 1] = I[y * (W + 1) + x + 1] + r; } }
          const rx = 10, ry = 4, M = new Float32Array(W * H); let mx = 0;
          for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const x0 = Math.max(0, x - rx), x1 = Math.min(W, x + rx + 1), y0 = Math.max(0, y - ry), y1 = Math.min(H, y + ry + 1);
            const v = (I[y1 * (W + 1) + x1] - I[y0 * (W + 1) + x1] - I[y1 * (W + 1) + x0] + I[y0 * (W + 1) + x0]) / ((x1 - x0) * (y1 - y0)); M[y * W + x] = v; if (v > mx) mx = v; }
          const lim = mx * 0.45, vis = new Uint8Array(W * H), caixas = [];
          for (let i = 0; i < W * H; i++) {
            if (vis[i] || M[i] < lim) continue;
            let x0 = W, x1 = 0, y0 = H, y1 = 0, n = 0; const pilha = [i]; vis[i] = 1;
            while (pilha.length) { const j = pilha.pop(), x = j % W, y = (j - x) / W; n++; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
              for (const q of [j - 1, j + 1, j - W, j + W]) if (q >= 0 && q < W * H && !vis[q] && M[q] >= lim && Math.abs((q % W) - x) <= 1) { vis[q] = 1; pilha.push(q); } }
            const w = x1 - x0 + 1, h = y1 - y0 + 1; if (w >= 40 && w >= h * 1.5 && n > 200) caixas.push({ x: x0 / k, y: y0 / k, w: w / k, h: h / k, n });
          }
          return caixas.sort((a, b) => b.n - a.n).slice(0, 5);
        };
        const tentarAreas = (c) => {
          for (const a of areas(c)) for (const m of [0.01, 0.05, 0.12]) {
            const mx = a.w * m, my = a.h * 0.25, x = Math.max(0, a.x - mx), y = Math.max(0, a.y - my), w = Math.min(c.width - x, a.w + 2 * mx), h = Math.min(c.height - y, a.h + 2 * my);
            for (const z of [1, 2]) { const t = tentar(recorte(c, x, y, w, h, w * z)); if (t) return t; }
          }
          return "";
        };
        const giradas = [base, girar(base)];
        for (const c of giradas) { const t = tentar(await paraCanvas(c, 2000)) || tentarAreas(c); if (t) { achados.add(t); break; } }
        if (!achados.size) fora: for (let g = 0; g < 2; g++) {
          const c = giradas[g]; let t = "";
          for (const fr of [0.1, 0.16]) {
            const h = Math.max(40, Math.round(c.height * fr)), passo = Math.round(h / 2);
            for (let y = 0; y + h <= c.height + passo; y += passo) {
              const yy = Math.min(y, c.height - h);
              for (const [x0, w0] of [[0, c.width], [0, Math.round(c.width * 0.6)], [Math.round(c.width * 0.4), Math.round(c.width * 0.6)]]) {
                t = tentar(recorte(c, x0, yy, w0, h, Math.min(4200, w0 * 3))); if (t) { achados.add(t); break fora; }
              }
            }
          }
        }
      } catch (e) { /* sem leitor de código: fica só o OCR */ }
    }
    return [...achados];
  }
  // classifica os 44/47/48 dígitos achados no código de barras
  function deCodigos(cods) {
    const out = {};
    for (const raw of cods) {
      const qr = String(raw).match(/(?:chNFe=|p=)(\d{44})/); const d = qr ? qr[1] : String(raw).replace(/\D/g, "");
      if (d.length === 44 && /^(55|65|57|59)$/.test(d.slice(20, 22))) out.chave = d;
      else if (d.length === 44 || d.length === 47 || d.length === 48) { const b = boleto(d); if (b && b.valor) out.boleto = b; }
    }
    return out;
  }

  // Mesma interface que o app usa para a leitura automática.
  // CNPJs das lojas no texto (foto com OCR imperfeito): raiz 26.135.660 + filial/dígitos, tolerando letras trocadas por números
  const LOJAS_CNPJ = ["26135660000173", "26135660000416", "26135660000335", "26135660000254", "26135660000505"];
  function lojasNoTexto(t) {
    const achou = new Set(), src = String(t || "");
    const fix = src.replace(/[OoQD]/g, "0").replace(/[Il|!]/g, "1").replace(/[Ss]/g, "5").replace(/B/g, "8").replace(/Z/g, "2");
    const dig = fix.replace(/[^0-9]/g, "");
    for (const c of LOJAS_CNPJ) if (dig.includes(c)) achou.add(c);
    // pedaço "/0003-35" (filial e dígitos) perto de "135" ou de "660", ou sozinho com os dígitos certos
    const fil = { "000173": LOJAS_CNPJ[0], "000416": LOJAS_CNPJ[1], "000335": LOJAS_CNPJ[2], "000254": LOJAS_CNPJ[3], "000505": LOJAS_CNPJ[4] };
    for (const m of fix.matchAll(/(?:26\W{0,2}135\W{0,2}660\W{0,3})?\/?\s?(000[1-5])\s?[-–.]?\s?(\d{2})/g)) { const k = m[1] + m[2]; if (fil[k] && (m[0].length > 9 || /135|660|cnpj|pagador|destinat|sacado|cpf/i.test(src.slice(Math.max(0, m.index - 60), m.index)))) achou.add(fil[k]); }
    return [...achou];
  }
  // "dividido entre BV e CF", "rateio todas as lojas"…: devolve as lojas (CNPJ) e, se houver, o % de cada uma
  const COD_LOJA = [["26135660000173", /\bbv\b|boa viagem|pizzaria matuta/], ["26135660000416", /\bcf\b|casa forte|zona norte/], ["26135660000335", /\bcx\b|caxanga/], ["26135660000254", /\bpi\b|piedade/], ["26135660000505", /\bol\b|olinda/]];
  function divisaoLojas(t) {
    const s = String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
    const m = s.match(/divid|dividir|rateio|ratead|ratear|repartid|repartir|todas (as )?(lojas|unidades)|entre (as )?(lojas|unidades)|(5|cinco) lojas|\bentre (bv|cf|cx|pi|ol|boa viagem|casa forte|caxanga|piedade|olinda)\b|\b(bv|cf|cx|pi|ol)\s*[:=-]?\s*\d{1,3}(?:[.,]\d+)?\s*%/);
    if (!m) return null;
    if (/todas (as )?(lojas|unidades)|entre (as )?(lojas|unidades)(?! ?(bv|cf|cx|pi|ol|boa|casa|caxang|piedade|olinda))|(5|cinco) lojas/.test(s)) return { todas: true };
    const jan = s.slice(Math.max(0, m.index - 40), m.index + 200);
    const lojas = COD_LOJA.filter(([, re]) => re.test(jan)).map(([c]) => c);
    if (lojas.length < 2) return null;
    const pct = {};
    for (const [c, re] of COD_LOJA) { const mm = jan.match(new RegExp("(?:" + re.source + ")\\s*[:=-]?\\s*(\\d{1,3}(?:[.,]\\d+)?)\\s*%")); if (mm && lojas.includes(c)) pct[c] = +mm[1].replace(",", "."); }
    const soma = Object.values(pct).reduce((a, b) => a + b, 0);
    return { lojas, pct: Object.keys(pct).length === lojas.length && Math.abs(soma - 100) < 0.5 ? pct : null };
  }
  // "identificação no comprovante: PI - DIARIAS 12 2026": loja, descrição e competência escritas por quem pagou
  const titulo = (x) => String(x || "").toLowerCase().replace(/(^|[\s\/-])([a-zà-ú])/g, (m, a, b) => a + b.toUpperCase()).replace(/\b(De|Da|Do|Dos|Das|E|Em|No|Na|Nos|Nas)\b/g, (m) => m.toLowerCase());
  // palavras que chegam sem acento (ou com erro de digitação) na identificação do comprovante
  const ACENTOS = [[/\bMan?ute?n?c?ao\b|\bMantencao\b|\bManutencao\b/gi, "Manutenção"], [/\bDiarias\b/g, "Diárias"], [/\bDiaria\b/g, "Diária"], [/\bServicos?\b/g, (m) => m.replace("c", "ç")], [/\bAgua\b/g, "Água"], [/\bGas\b/g, "Gás"], [/\bDedetizacao\b/g, "Dedetização"], [/\bInstalacao\b/g, "Instalação"], [/\bReposicao\b/g, "Reposição"], [/\bComissao\b/g, "Comissão"]];
  const acentua = (x) => ACENTOS.reduce((a, [re, v]) => a.replace(re, v), String(x || ""));
  function identificacao(t) {
    const src = String(t || "");
    for (const re of [/identifica\S{1,4}o\s+(?:n|d)[oa0]\s+(?:meu )?comprovante(?:\s*[:;.][ \t]*|[ \t]+)([^\n]*)/i, /mensagem ao recebedor\s*:[ \t]*([^\n]*)/i, /mensagem\s*:[ \t]*([^\n]*)/i, /descri[cç][aã]o(?: do pagamento| da transa[cç][aã]o)?\s*:[ \t]*([^\n]*)/i, /informa[cç][oõ]es adicionais\s*:[ \t]*([^\n]*)/i, /identifica[cç][aã]o\s*:[ \t]*([^\n]*)/i]) {
      const m = src.match(re); const v = m && m[1].replace(/\s+/g, " ").trim();
      if (v && v.length >= 3 && !/^(identifica|autentica|id da|controle)/i.test(v)) return v;
    }
    return "";
  }
  const COD_ID = { bv: "26135660000173", "boa viagem": "26135660000173", cf: "26135660000416", "casa forte": "26135660000416", cx: "26135660000335", caxanga: "26135660000335", pi: "26135660000254", piedade: "26135660000254", ol: "26135660000505", olinda: "26135660000505" };
  function lerIdentificacao(id) {
    const n = id.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
    const n2 = n.replace(/^p[l1|]\b/, "pi").replace(/^[o0][l1|]\b/, "ol").replace(/^b[vy]\b/, "bv").replace(/^c[f]\b/, "cf");
    const m = n2.match(/^(bv|cf|cx|pi|ol|boa viagem|casa forte|caxanga|piedade|olinda)\b\s*[-–—:\/.]?\s*/);
    const loja = m ? COD_ID[m[1]] : "";
    let resto = m ? id.slice(m[0].length) : id;
    const c = resto.match(/\b(0?[1-9]|1[0-2])\s*[\/.\- ]\s*(20\d{2})\b/);
    const comp = c ? c[2] + "-" + String(c[1]).padStart(2, "0") : "";
    const texto = resto.replace(/\s*[-–]?\s*\b(divid(id)?o|rateio|ratead[oa])\b.*$/i, "").replace(/\b(0?[1-9]|1[0-2])\s*[\/.\- ]\s*(20\d{2})\b/, c ? String(c[1]).padStart(2, "0") + "/" + c[2] : "").replace(/\s+/g, " ").trim();
    return { loja, comp, texto: acentua(titulo(texto)) };
  }
  // ---- fornecedores e documentos que o app já conhece (ensinados com os lançamentos de dez/2026) ----
  const PS = "Pessoal › ", EN = "Entregas › ", OU = "Ocupação e utilidades › ";
  const CONHECIDOS = [
    { cnpj: "11418497000189", re: /impressoes bakana/, fav: "FARDAMENTOS", cat: "Pessoal › Fardamento" },
    { re: /jucepe|junta comercial do estado de pernambuco/, fav: "JUCEPE", cat: "Impostos › Estaduais (ICMS)" },
    // recibo da Prestserv (motoboys fixos por quinzena): vale o "PAGAR" (já com o desconto das faltas)
    { re: /prestserv|motoqueiros? fixos/, fav: "PRESTSERV", cat: EN + "Motoboys fixos", valor: ["\\bpagar\\b"], forma: "recibo", pago: true },
    // Rapidex (nota de serviço emitida por Cesar Augusto de Souza)
    { cnpj: "46986101000184", re: /rapidex/, fav: "RAPIDEX", cat: (n) => /moto(queiro|boy)?s? extras?/.test(n) ? EN + "Motoboys extras" : /fixo|nfs-?e/.test(n) ? EN + "Motoboys fixos" : EN + "Motoboy terceirizado", valor: ["valor liquido da nfs-?e", "valor da operacao", "valor do servico"] },
    // MDA Serviços = Mundo das Águas (aluguel dos filtros, boleto pela Conta Azul)
    { cnpj: "46253899000155", re: /mda servicos|mundo das? aguas?/, fav: "MUNDO DAS AGUAS", cat: OU + "Aluguel de filtro de água", conta: true },
    { cnpj: "41025313000181", re: /copergas|companhia pernambucana de gas/, fav: "COPERGAS", cat: OU + "Gás (GLP)", conta: true },
    { cnpj: "10835932000108", re: /neoenergia|companhia energetica de pernambuco/, fav: "NEOENERGIA", cat: OU + "Luz", valor: ["total a pagar"], conta: true },
    // aluguel de Caxangá (boleto Superlógica/PJBank da Tacaruna): a loja sai do endereço do imóvel
    { cnpj: "02231687000100", re: /tacaruna imobiliaria/, fav: "Tacaruna Imobiliaria", cat: OU + "Aluguel", conta: true },
    { re: /claro s\.?a|minhaclaro|claro\.com\.br/, fav: "CLARO", cat: OU + "Internet", valor: ["valor total", "valor"], conta: true },
    // alarme de Piedade (VFS) = "SEGURANÇA" no app
    { re: /vfs sistema|monitoramento e locacao do alarme/, fav: "SEGURANÇA", cat: OU + "Segurança e monitoramento", conta: true },
    // DARF (PIS/COFINS e outros federais): a pagar até o vencimento, competência = período de apuração
    { re: /documento de arrecadacao de receitas federais|\bdarf\b/, fav: "RECEITA FEDERAL (DARF)", cat: "Impostos › Federais (DAS / Simples)", valor: ["valor total do documento", "\\bvalor\\s*:"], conta: true, darf: true },
    // fatura do cartão Nubank (boleto da NU PAGAMENTOS em nome de um sócio)
    { cnpj: "18236120000158", re: /^\b$/, fav: "NU PAGAMENTOS S/A", cat: "", soBoleto: true },
  ];
  // endereço impresso (conta de luz em nome de pessoa): de qual loja é
  const ENDERECO_LOJA = [["26135660000173", /anizio rodrigues coelho|coronel anizio/], ["26135660000416", /praca de casa forte|\bpc\.? (de )?casa forte|casa forte,? (n[oº°]? ?)?0*409/], ["26135660000335", /costa maia/], ["26135660000254", /bernardo vieira de melo|jose nunes (da )?cunha/]];
  const NOME_LOJA = [["26135660000173", /\b(matriz|boa viagem)\b/], ["26135660000416", /\bcasa forte\b/], ["26135660000335", /\b(cordeiro|caxanga)\b/], ["26135660000254", /\bpiedade\b/], ["26135660000505", /\bolinda\b/]];
  // "RESUMO POR LOJA": cada linha = loja + valores (ex.: COFINS e PIS) → soma por loja, para dividir a guia enviada junto
  // planilha "valores por loja" (divisão de uma guia, retirada dos sócios…): ignora as colunas de %
  function resumoLojas(T) {
    const n = String(T || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
    if (!/resumo por loja|valor(es)? por loja|divisao por loja|rateio por loja/.test(n)) return null;
    const VAL = /(?:r\$\s*)?(\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?|\d+,\d{2})(?!\d)(?!\s*%)/g;
    const vals = (l) => [...l.matchAll(VAL)].map((m) => +m[1].replace(/\./g, "").replace(",", "."));
    const out = {};
    [...new Set(n.split(/\n/).map((l) => l.trim()))].forEach((l) => { if (/\btotal\b|retirada/.test(l)) return; const lj = NOME_LOJA.find(([, re]) => re.test(l)); if (!lj) return;
      const v = vals(l).reduce((a, b) => a + b, 0); if (v > 0) out[lj[0]] = Math.round(((out[lj[0]] || 0) + v) * 100) / 100; });
    const tot = n.match(/\btotal\b[^\n]*/) || n.match(/retirada[^\n]*\d,\d\d[^\n]*/); let total = 0;
    if (tot) total = vals(tot[0].replace(/retirada\s*(0?[1-9]|1[0-2])[\s\/.-]+20\d\d/, "")).reduce((a, b) => a + b, 0);
    if (Object.keys(out).length < 2) return null;
    const rl = { lojas: out, total: Math.round(total * 100) / 100 };
    // "RETIRADA 12 2026": retirada dos sócios do mês, dividida entre as lojas
    const rt = n.match(/retirada(?: (?:dos )?socios)?\s*(0?[1-9]|1[0-2])[\s\/.-]+(20\d\d)/);
    if (/retirada/.test(n)) { rl.tipo = "retirada"; if (rt) rl.comp = rt[2] + "-" + String(rt[1]).padStart(2, "0"); const so = n.match(/\b(cacilda|victor)\b/); if (so) rl.socio = so[1] === "victor" ? "Victor" : "Cacilda"; }
    return rl;
  }
  function conhecidos(r, T) {
    if (!r || typeof r !== "object" || !("favorecido" in r)) return r;
    const n = String(T || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
    const docs = new Set([...(r.cnpjs || []), r.favorecido_doc].filter(Boolean).map((x) => String(x).replace(/\D/g, "")));
    const k = CONHECIDOS.find((x) => x.fav && (!x.soBoleto || r.forma === "boleto") && ((x.cnpj && docs.has(x.cnpj) && (!x.soBoleto || !/comprovante de transferencia/.test(n))) || x.re.test(n)));
    if (k && k.soBoleto) {
      // fatura Nubank: quem paga é o sócio do campo "pagador"; a categoria vem da anotação
      r.favorecido = k.fav; r.favorecido_doc = k.cnpj;
      const pg = String(T).match(/pagador\s*:?\s*\n?\s*([A-Za-zÀ-ú ]{5,60})/i);
      r.descricao = "Fatura Nubank" + (pg ? " – " + titulo(pg[1].trim()) : "");
    } else if (k) {
      r.favorecido = k.fav; if (k.cnpj) r.favorecido_doc = k.cnpj;
      if (k.cat) r.categoria = typeof k.cat === "function" ? k.cat(n) : k.cat;
      if (k.valor) { const v = rotuloValor(n, k.valor); if (v) r.valor = v; }
      if (k.forma) r.forma = k.forma;
      if (k.conta && r.forma !== "boleto" && !/comprovante de pagamento|pagamento efetuado|pago em/.test(n)) { r.situacao = "apagar"; r.data_pagamento = ""; }
      if (k.pago) { r.situacao = "pago"; const d = n.match(/recife,?\s*(\d{2}\/\d{2}\/\d{4})/); if (d) r.data_pagamento = datas(d[1])[0]?.v || r.data_pagamento; }
      const per = n.match(/periodo de (\d{1,2})\s*(?:a|à|ate)\s*(\d{1,2}\/\d{2}\/\d{4})/);
      const mot = n.match(/(\w+) motoqueiros? fixos/);
      if (k.darf) {
        const MES = { janeiro: 1, fevereiro: 2, marco: 3, abril: 4, maio: 5, junho: 6, julho: 7, agosto: 8, setembro: 9, outubro: 10, novembro: 11, dezembro: 12 };
        const pa = n.match(/periodo de apuracao\s*:?\s*(janeiro|fevereiro|marco|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro)\s*\/\s*(\d{4})/) || n.match(/pa\s*:\s*(\d{2})\/(\d{4})/);
        if (pa) r.competencia = pa[2] + "-" + String(MES[pa[1]] || pa[1]).padStart(2, "0");
        const vd = rotuloData(n, ["pagar este documento ate", "data de vencimento"]); if (vd) r.vencimento = vd;
        const itens = [...String(T).matchAll(/\b(\d{4})\s+([A-ZÇÃÉ][A-ZÇÃÉ .\/-]{2,40}?)\s+-[^\n]*?(\d{1,3}(?:\.\d{3})*,\d{2})/g)].map((m) => m[2].trim().split(/\s+-\s+|\s{2,}/)[0].replace(/\s+-.*$/, "") + " " + m[3]).filter((x, i, a) => a.indexOf(x) === i);
        { const lg = String(T).replace(/[^\d\n]+/g, (x) => /\n/.test(x) ? "\n" : "").split("\n").map((x) => x.match(/8\d{47}/)).find(Boolean); if (lg && !r.linha_digitavel) r.linha_digitavel = lg[0]; }
        const num = String(T).match(/n[uú]mero do documento\s*:?\s*([\d.]+-\d)/i);
        r.descricao = (itens.length ? itens.join(" + ") : "Imposto federal") + (r.competencia ? " – PA " + r.competencia.slice(5) + "/" + r.competencia.slice(0, 4) : "") + (num ? " (DARF " + num[1] + ")" : "");
        if (!/comprovante de pagamento|pagamento efetuado/.test(n)) { r.situacao = "apagar"; r.data_pagamento = ""; r.forma = "boleto"; }
      } else if (k.fav === "PRESTSERV") r.descricao = "Motoboys fixos" + (mot ? " (" + mot[1] + ")" : "") + (per ? " " + per[1].padStart(2, "0") + " a " + per[2] : "") + " – Prestserv";
      else if (!r.identificacao) r.descricao = (r.forma === "boleto" || r.situacao === "apagar" ? "Conta – " : "Pagamento – ") + k.fav;
    }
    // prestação de contas / reembolso: valor é o TOTAL e quem recebe é o contratado
    if (/prestacao de contas|reembolso/.test(n)) {
      r.categoria = PS + "Outros gastos com pessoal";
      const v = rotuloValor(n, ["\\btotal\\s*r\\$", "\\btotal\\b"]); if (v) r.valor = v;
      const c = String(T).match(/contratado\s*:?\s*([A-Za-zÀ-ú .]+?)\s*(?:cnpj|cpf|\n)/i); if (c) r.favorecido = titulo(c[1].trim());
      const d = String(T).match(/contratado[\s\S]{0,120}?(\d{3}\.\d{3}\.\d{3}-\d{2})/i); if (d) r.favorecido_doc = d[1].replace(/\D/g, "");
      const dm = String(T).match(/demanda\s*:?\s*([^\n]+)/i);
      r.data_pagamento = "";
      r.descricao = "Reembolso" + (dm ? " – " + dm[1].replace(/\s+/g, " ").trim().slice(0, 80) : "") + (r.favorecido ? " – " + r.favorecido : "");
    }
    if (/exame (admissional|demissional|periodico)/.test(n)) r.categoria = PS + "Outros gastos com pessoal";
    // pago com atraso: guarda os juros/multa para aparecer na despesa
    if (r.situacao === "pago") { const j = rotuloValor(n, ["\\bjuros\\b"]), mu = rotuloValor(n, ["\\bmulta\\b"]), vd = rotuloValor(n, ["valor do documento"]); if ((j || mu) && vd && r.valor > vd) { r.juros = Math.round((r.valor - vd) * 100) / 100; r.valor_documento = vd; } }
    // agendamento (PIX/TED marcado para outro dia no app do banco): fica a pagar no dia marcado, com o banco previsto
    if (/confirmacao de agendamento|agendamento efetuado/.test(n)) {
      const d = rotuloData(n, ["data da transferencia", "data do pagamento", "data agendada", "data de agendamento"]);
      if (d) { const hj = new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10); if (d > hj) { r.situacao = "apagar"; r.vencimento = d; r.data_pagamento = ""; r.agendado = true; } else { r.situacao = "pago"; r.data_pagamento = d; } }
    }
    return r;
  }
  window.LeitorLocal = {
    comprovante, extrato, ifood, nota, boleto, ocr, codigos, deCodigos,
    limits: async () => ({ maxPromptBytes: 262144, images: { maxCount: 1 } }),
    async json(input, opts = {}) {
      const ctx = {};
      const r = await this._json(input, Object.assign({}, opts, { __ctx: ctx }));
      // texto desta leitura (várias páginas são lidas ao mesmo tempo: nada de estado compartilhado)
      const T = ctx.texto != null ? ctx.texto : (this._texto || "");
      try {
        const c = lojasNoTexto(T);
        conhecidos(r, T);
        { const rl = resumoLojas(T); if (rl && r && typeof r === "object") { r.resumoLojas = rl; const s = Object.values(rl.lojas).reduce((a, b) => a + b, 0); r.valor = rl.total || Math.round(s * 100) / 100; r.favorecido = r.favorecido || "Resumo por loja"; } }
        // tela "Detalhes do boleto" do app do banco (antes de pagar): o banco que vai pagar já fica previsto
        if (r && r.situacao === "apagar" && r.banco_pagador && r.banco_pagador !== "outro" && (r.agendado || /detalhes do boleto|pagando para|revise os dados do pagamento|confirme os dados do pagamento/i.test(String(T).normalize("NFD").replace(/[\u0300-\u036f]/g, "")))) r.banco_previsto = r.banco_pagador;
        { const im = String(T).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().match(/imovel\s*:?\s*([^\n]+)/); const e = im && ENDERECO_LOJA.find(([, re]) => re.test(im[1])); if (e) { c.length = 0; c.push(e[0]); if (r && typeof r === "object") { r.pagador_doc = e[0]; r.cnpjs = [e[0], ...(r.cnpjs || []).filter((x) => !LOJAS_CNPJ.includes(String(x).replace(/\D/g, "")))]; r.lojaIdent = e[0]; } } }
        { const nn = String(T).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
          if (/recebi da empresa/.test(nn) && /rapidex/.test(nn) && r && typeof r === "object") {
            const e = ENDERECO_LOJA.find(([, re]) => re.test(nn)) || NOME_LOJA.find(([, re]) => (nn.match(/bairro\s*:?\s*([a-z ]+)/) || [])[1] && re.test(nn.match(/bairro\s*:?\s*([a-z ]+)/)[1]));
            const vb = String(T).match(/valor\s*\n?\s*r\$\s*([\d.]+,\d{2})/i);
            if (vb) r.valor = +vb[1].replace(/\./g, "").replace(",", ".");
            if (e) { c.length = 0; c.push(e[0]); r.pagador_doc = e[0]; r.cnpjs = [e[0], ...(r.cnpjs || []).filter((x) => !LOJAS_CNPJ.includes(String(x).replace(/\D/g, "")))]; r.lojaIdent = e[0]; }
            r.reciboRapidex = { loja: e ? e[0] : "", valor: r.valor || 0, extra: /motoqueiro extra/.test(nn) };
          }
        }
        if (!c.length) { const nn = String(T).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase(); const e = ENDERECO_LOJA.find(([, re]) => re.test(nn)); if (e) c.push(e[0]); }
        // OCR de foto às vezes cola o rótulo no nome: "ome do recebedor: LUCIANO…", "1ome do recebedor", "ve do recebedor"
        if (r && typeof r.favorecido === "string") r.favorecido = r.favorecido.replace(/^[^A-Za-zÀ-ú]*[A-Za-z0-9]{0,5}\s*d[oa0]\s+(recebedor|favorecido|benefici[aá]rio|pagador)\s*[:;.]?\s*/i, "").trim();
        // "PEDIDO DE TRANSPORTE  JANEIRO/2027 - CASA FORTE": vale-transporte do mês seguinte, pago no vencimento; valor = total de benefício (última coluna da linha TOTAL)
        { const nt = String(T).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
          if (/pedido de transporte/.test(nt) && r && typeof r === "object") {
            const MESES = ["janeiro", "fevereiro", "marco", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
            const tm = nt.match(/(janeiro|fevereiro|marco|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro)\s*\/\s*(20\d\d)\s*[-–]\s*([a-z ]{4,20})/);
            if (tm) { r.competencia = tm[2] + "-" + String(MESES.indexOf(tm[1]) + 1).padStart(2, "0"); const lj = NOME_LOJA.find(([, re]) => re.test(tm[3])); if (lj) { r.pagador_doc = lj[0]; r.lojaIdent = lj[0]; r.cnpjs = [lj[0]]; } }
            const tl = String(T).split(/\n/).filter((l) => /^\s*total\b/i.test(l) && /\d,\d\d/.test(l)).shift();
            if (tl) { const vs = [...tl.matchAll(/(\d{1,3}(?:\.\d{3})*,\d{2})/g)].map((m) => +m[1].replace(/\./g, "").replace(",", ".")); if (vs.length) r.valor = vs[vs.length - 1]; }
            const vm = nt.match(/data do vencimento\s*:?\s*(\d{2})\/(\d{2})\/(\d{4})/);
            if (vm) { r.situacao = "pago"; r.data_pagamento = vm[3] + "-" + vm[2] + "-" + vm[1]; r.vencimento = r.data_pagamento; }
            r.favorecido = "VALE-TRANSPORTE"; r.categoria = "Pessoal › Vale-transporte"; r.forma = "outro";
            r.descricao = "Vale-transporte " + (tm ? tm[1].replace("marco", "março") + "/" + tm[2] : "") + (tm ? " – " + tm[3].trim().replace(/\b\w/g, (c) => c.toUpperCase()) : "");
          }
        }
        if (r && typeof r === "object" && !String(r.favorecido || "").trim()) { const dm = String(T).match(/^\s*Descri[cç][aã]o\s+(?!do |da )([A-Za-zÀ-ú0-9][^\n]{2,60})$/m); if (dm && !/comprovante|pagamento|transa/i.test(dm[1])) r.favorecido = dm[1].trim(); }
        if (r && typeof r === "object" && !r.competencia) { const pr = String(T).match(/per[ií]odo de refer[eê]ncia\s*:?\s*\d{2}\/\d{2}\/\d{4}\s*a\s*\d{2}\/(\d{2})\/(\d{4})/i); if (pr) r.competencia = pr[2] + "-" + pr[1]; }
        const idt = identificacao(T), li = idt ? lerIdentificacao(idt) : null;
        if (li && r && typeof r === "object") {
          r.identificacao = idt;
          if (r.favorecido && r.favorecido === r.favorecido.toUpperCase()) r.favorecido = titulo(r.favorecido);
          if (li.comp) r.competencia = r.competencia || li.comp;
          if (li.texto) { const quem = r.favorecido || ""; r.descricao = li.texto + (quem ? " – " + quem : ""); }
        }
        const dv = divisaoLojas(T);
        if (dv && r && typeof r === "object") r.divisao = dv;
        if (c.length && r && typeof r === "object") { r.cnpjs = [...new Set([...c, ...(r.cnpjs || [])])]; if (!r.pagador_doc || !LOJAS_CNPJ.includes(String(r.pagador_doc).replace(/\D/g, ""))) r.pagador_doc = c[0]; }
        // loja escrita na identificação (BV/CF/CX/PI/OL) manda mais que o CNPJ de quem pagou (a matriz paga por todas)
        if (li && li.loja && r && typeof r === "object") { r.pagador_doc = li.loja; r.cnpjs = [li.loja, ...(r.cnpjs || []).filter((x) => !LOJAS_CNPJ.includes(String(x).replace(/\D/g, "")))]; r.lojaIdent = li.loja; }
      } catch (e) {}
      return r;
    },
    lojasNoTexto, divisaoLojas, identificacao, lerIdentificacao, conhecidos, resumoLojas,
    async _json(input, opts = {}) {
      let texto = (String(input).match(/<<<\n([\s\S]*)\n>>>/) || [])[1] || "", cod = {};
      if (opts.images && [].concat(opts.images).length) {
        const img = [].concat(opts.images)[0];
        try { cod = deCodigos(await codigos(img)); } catch (e) { cod = {}; }
        try { texto = await ocr(img); } catch (e) { texto = ""; }
        if (cod.boleto) texto += "\n" + cod.boleto.linha;
        if (cod.chave) texto += "\nChave de acesso " + cod.chave;
      }
      this._texto = texto + "\n" + String(input).slice(0, 60000);
      if (opts.__ctx) opts.__ctx.texto = this._texto;
      if (!texto.trim() && !cod.boleto && !cod.chave) throw { code: "invalid_json", message: "Não encontrei texto no documento." };
      if (/nota fiscal brasileira/.test(input) && cod.chave && !/SAÍDAS\/DÉBITOS|REPASSE do iFood/.test(input)) {
        const r = nota(texto), k = cod.chave;
        r.chave = k; r.numero = r.numero || String(+k.slice(25, 34)); r.serie = r.serie || String(+k.slice(22, 25)); r.emitente_doc = r.emitente_doc || k.slice(6, 20);
        r.tipo = r.tipo || (k.slice(20, 22) === "65" ? "NFC-e" : "NF-e");
        if (!r.emissao) r.emissao = "20" + k.slice(2, 4) + "-" + k.slice(4, 6) + "-01";
        return r;
      }
      if (cod.boleto && !/SAÍDAS\/DÉBITOS|REPASSE do iFood|nota fiscal brasileira/.test(input)) {
        const r = comprovante(texto), b = cod.boleto;
        if (!/comprovante|pagamento efetuado|pago em|autenticacao/i.test(texto.normalize("NFD").replace(/[\u0300-\u036f]/g, ""))) { r.forma = "boleto"; r.situacao = "apagar"; }
        r.valor = r.valor || b.valor; r.vencimento = r.vencimento || b.vencimento; r.linha_digitavel = r.linha_digitavel || b.linha;
        if (r.situacao === "apagar") r.valor = b.valor;
        return r;
      }
      if (!texto.trim()) throw { code: "invalid_json", message: "Não encontrei texto no documento." };
      if (/SAÍDAS\/DÉBITOS/.test(input)) { const ano = (String(input).match(/use (\d{4})/) || [])[1] || String(new Date().getFullYear()); return extrato(texto, ano); }
      const r = /REPASSE do iFood/.test(input) ? ifood(texto) : /nota fiscal brasileira/.test(input) ? nota(texto) : comprovante(texto);
      if (!(r.valor || r.liquido || r.bruto) && !resumoLojas(texto)) throw { code: "invalid_json", message: "Não encontrei o valor no documento." };
      return r;
    }
  };
})();
