// Liga o app ao Supabase: login por link enviado ao e-mail, banco de dados,
// arquivos (bucket privado "arquivos") e a função "ler" (leitura automática pela API do Claude).
import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/+esm";

const cfg = window.SUPABASE_CONFIG || {};
const $ = s => document.querySelector(s);
const tela = $("#login"), msg = $("#loginMsg");
const mostrar = (t, erro) => { msg.textContent = t || ""; msg.className = erro ? "erro" : "mut"; };

if (!cfg.url || !cfg.chave) {
  tela.hidden = false; $("#passo1").hidden = true;
  mostrar("Configuração do Supabase não encontrada (supabase-config.js).", true);
  throw new Error("supabase-config.js não preenchido");
}

// login guardado no navegador e também na memória da página: se o navegador não conseguir guardar
// (espaço cheio, bloqueio, outra aba apagando), a página continua com o login
const memAuth = {};
const guardaAuth = {
  getItem(k) { try { const v = localStorage.getItem(k); if (v != null) return v; } catch (e) { } return k in memAuth ? memAuth[k] : null; },
  setItem(k, v) { memAuth[k] = v; try { localStorage.setItem(k, v); } catch (e) { console.warn("login não guardado no navegador:", e && e.message); } },
  removeItem(k) { delete memAuth[k]; try { localStorage.removeItem(k); } catch (e) { } }
};
const sb = createClient(cfg.url, cfg.chave, { auth: { flowType: "pkce", persistSession: true, detectSessionInUrl: true, storage: guardaAuth } });
const comPrazo = (p, ms, nome) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error("demorou demais: " + nome)), ms))]);

// ---------- banco de dados: tabela "docs" (colecao, id, dados) com a mesma interface que o app usa ----------
const colecoes = {};
function colecao(nome) {
  if (colecoes[nome]) return colecoes[nome];
  const c = colecoes[nome] = { mapa: new Map(), ouvintes: [], erros: [], pronto: false };
  const emitir = () => {
    const docs = [...c.mapa].map(([id, dados]) => ({ id, data: () => dados, exists: true }));
    c.ouvintes.forEach(f => { try { f({ docs, metadata: { fromCache: false } }); } catch (e) { console.error(e); } });
  };
  c.emitir = emitir;
  (async () => {
    const todos = []; let de = 0;
    for (;;) {
      const { data, error } = await sb.from("docs").select("id,dados").eq("colecao", nome).range(de, de + 999);
      if (error) { c.erros.forEach(f => f(error)); return; }
      todos.push(...data); if (data.length < 1000) break; de += 1000;
    }
    todos.forEach(r => c.mapa.set(r.id, r.dados));
    c.pronto = true; emitir();
  })();
  sb.channel("docs-" + nome)
    .on("postgres_changes", { event: "*", schema: "public", table: "docs", filter: "colecao=eq." + nome }, p => {
      if (p.eventType === "DELETE") c.mapa.delete(p.old.id); else c.mapa.set(p.new.id, p.new.dados);
      if (c.pronto) emitir();
    })
    .subscribe();
  return c;
}
const dbApi = {
  collection: nome => ({
    onSnapshot(cb, err) {
      const c = colecao(nome); c.ouvintes.push(cb); if (err) c.erros.push(err);
      if (c.pronto) c.emitir();
      return () => { c.ouvintes = c.ouvintes.filter(f => f !== cb); };
    }
  }),
  doc: caminho => {
    const [nome, id] = caminho.split("/");
    return {
      async set(dados) {
        const limpo = JSON.parse(JSON.stringify(dados));
        const { error } = await sb.from("docs").upsert({ colecao: nome, id, dados: limpo, atualizado: new Date().toISOString() });
        if (error) throw error;
        const c = colecao(nome); c.mapa.set(id, limpo); if (c.pronto) c.emitir();
      },
      async delete() {
        const { error } = await sb.from("docs").delete().eq("colecao", nome).eq("id", id);
        if (error) throw error;
        const c = colecao(nome); c.mapa.delete(id); if (c.pronto) c.emitir();
      }
    };
  }
};

// ---------- arquivos: bucket privado; o app guarda "sb:caminho" e abre com link temporário ----------
const assetsApi = {
  async upload(file) {
    const d = new Date(), pasta = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0");
    const nome = (file.name || "arquivo").normalize("NFD").replace(/[^\w.\-]+/g, "_").slice(-80);
    const caminho = `${pasta}/${crypto.randomUUID()}-${nome}`;
    const { error } = await sb.storage.from("arquivos").upload(caminho, file, { contentType: file.type || "application/octet-stream" });
    if (error) throw error;
    return { id: "sb:" + caminho, url: "#arq:" + encodeURIComponent(caminho), sizeBytes: file.size, contentType: file.type };
  }
};
// chamada genérica às funções do servidor (avisos etc.)
window.__fn = async (nome, corpo) => { const { data, error } = await sb.functions.invoke(nome, { body: corpo }); let m = data && data.error; if (error && !m) { try { m = (await error.context.json()).error; } catch { m = error.message; } } if (m) throw new Error(m); return data; };
window.__baixar = async id => {
  const { data, error } = await sb.storage.from("arquivos").download(String(id).replace(/^sb:/, ""));
  if (error) throw error; return data;
};
document.addEventListener("click", async e => {
  const a = e.target.closest('a[href^="#arq:"]'); if (!a) return;
  e.preventDefault(); e.stopPropagation();
  const pag = +(a.dataset.pag || 0), caminho = decodeURIComponent(a.getAttribute("href").slice(5));
  const janela = window.open("", "_blank");
  const { data, error } = await sb.storage.from("arquivos").createSignedUrl(caminho, 600);
  if (error || !data) { if (janela) janela.close(); alertar("Não foi possível abrir o arquivo."); return; }
  const alvo = data.signedUrl + (pag ? "#page=" + pag : "");
  if (janela) janela.location.href = alvo; else location.href = alvo;
}, true);
function alertar(t) { const el = $("#toastTx"); if (el) { el.textContent = t; $("#toast").style.display = "flex"; } }

// ---------- leitura automática ----------
async function paraJpeg(blob) {
  const bmp = await createImageBitmap(blob);
  const k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
  const c = document.createElement("canvas"); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
  const u = c.toDataURL("image/jpeg", 0.85); return u.slice(u.indexOf(",") + 1);
}
function lerJson(t) {
  const tenta = s => { try { return JSON.parse(s); } catch { return undefined; } };
  let v = tenta(t.trim()); if (v !== undefined) return v;
  const m = t.match(/```(?:json)?\s*([\s\S]*?)```/); if (m && (v = tenta(m[1])) !== undefined) return v;
  const i = t.search(/[\[{]/), j = Math.max(t.lastIndexOf("}"), t.lastIndexOf("]"));
  if (i >= 0 && j > i && (v = tenta(t.slice(i, j + 1))) !== undefined) return v;
  throw { code: "invalid_json", message: "Resposta sem JSON", text: t };
}
async function perguntar(prompt, o = {}) {
  const images = o.images ? await Promise.all([].concat(o.images).slice(0, 4).map(paraJpeg)) : [];
  const { data, error } = await sb.functions.invoke("ler", { body: { prompt, images, tier: o.modelTier === "quick" ? "quick" : "default" } });
  if (error) {
    const st = error.context && error.context.status;
    let det = ""; try { det = (await error.context.json()).error || ""; } catch { }
    throw { code: st === 429 ? "rate_limited" : st === 401 || st === 403 ? "not_granted" : "upstream_error", message: det || error.message };
  }
  return { text: data.text || "", truncated: !!data.truncated };
}
const sampleRemoto = Object.assign((input, o) => perguntar(typeof input === "string" ? input : input.map(m => m.content).join("\n\n"), o), {
  json: async (input, o) => lerJson((await sampleRemoto(input, o)).text),
  limits: async () => ({ maxPromptBytes: 262144, images: { maxCount: 4 } })
});
// Padrão: leitura grátis no próprio aparelho (leitor.js). Com leituraIA: true no supabase-config.js,
// passa a usar a função "ler" do Supabase com a API do Claude.
const sampleApi = cfg.leituraIA ? sampleRemoto : window.LeitorLocal;

// ---------- login por e-mail e senha ----------
let resolver; window.__firebaseApi = new Promise(r => resolver = r);
let precisaPrimeiro = false;
const passo = () => { $("#passo1").hidden = precisaPrimeiro; $("#primeiro").hidden = !precisaPrimeiro; };
// lembra os últimos e-mails usados para entrar (nunca a senha; a senha fica com o gerenciador de senhas do celular)
const lerEmails = () => { try { const l = JSON.parse(localStorage.getItem("fin_emails") || "[]"); const u = localStorage.getItem("fin_email"); return [...new Set([u, ...l].filter(Boolean))].slice(0, 5); } catch { return []; } };
const salvarEmail = em => { try { const l = [em, ...lerEmails().filter(x => x !== em)].slice(0, 5); localStorage.setItem("fin_emails", JSON.stringify(l)); localStorage.setItem("fin_email", em); } catch { } };
const tirarEmail = em => { try { const l = lerEmails().filter(x => x !== em); localStorage.setItem("fin_emails", JSON.stringify(l)); if (localStorage.getItem("fin_email") === em) localStorage.setItem("fin_email", l[0] || ""); } catch { } };
const escH = x => String(x).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
function mostrarEmails() {
  const l = lerEmails(), box = $("#lgContas"); if (!box) return;
  box.hidden = !l.length;
  box.innerHTML = l.length ? `<span class="small mut">Últimos acessos</span>` + l.map(em => `<div class="lgConta${em === $("#loginEmail").value ? " on" : ""}"><button type="button" data-lg="${escH(em)}"><b>${escH(em.slice(0, 1).toUpperCase())}</b><span>${escH(em)}</span></button><button type="button" class="x" data-lgx="${escH(em)}" aria-label="Esquecer ${escH(em)}" title="Esquecer este e-mail">✕</button></div>`).join("") : "";
}
{ const l = lerEmails(); if (l[0]) $("#loginEmail").value = l[0]; mostrarEmails(); }
$("#lgContas")?.addEventListener("click", e => {
  const x = e.target.closest("[data-lgx]"); if (x) { tirarEmail(x.dataset.lgx); if ($("#loginEmail").value === x.dataset.lgx) $("#loginEmail").value = lerEmails()[0] || ""; mostrarEmails(); return; }
  const b = e.target.closest("[data-lg]"); if (b) { $("#loginEmail").value = b.dataset.lg; mostrarEmails(); $("#loginSenha").focus(); }
});
$("#loginEmail").addEventListener("input", mostrarEmails);
$("#lgVer")?.addEventListener("click", () => { const i = $("#loginSenha"), v = i.type === "password"; i.type = v ? "text" : "password"; $("#lgVer").textContent = v ? "Ocultar" : "Mostrar"; $("#lgVer").setAttribute("aria-pressed", v); });
new MutationObserver(() => { if (!$("#login").hidden && $("#loginEmail").value && !$("#loginSenha").value) setTimeout(() => $("#loginSenha").focus(), 50); }).observe($("#login"), { attributes: true, attributeFilter: ["hidden"] });
$("#passo1").addEventListener("submit", async e => {
  e.preventDefault();
  const email = $("#loginEmail").value.trim().toLowerCase(), password = $("#loginSenha").value;
  if (!/^\S+@\S+\.\S+$/.test(email)) { mostrar("Digite um e-mail válido.", true); return; }
  if (!password) { mostrar("Digite a senha.", true); return; }
  mostrar("Entrando…"); $("#loginBtn").disabled = true;
  const { error } = await sb.auth.signInWithPassword({ email, password });
  $("#loginBtn").disabled = false;
  if (error) { mostrar(/invalid|credentials/i.test(error.message) ? "E-mail ou senha incorretos." : /rate|too many/i.test(error.message) ? "Muitas tentativas. Aguarde alguns minutos." : "Não foi possível entrar: " + error.message, true); return; }
  salvarEmail(email); mostrarEmails();
  $("#loginSenha").value = ""; $("#loginSenha").type = "password";
});
// primeiro acesso do administrador geral (só enquanto a conta dele não existe)
const fnPub = (corpo) => fetch(cfg.url + "/functions/v1/usuarios", { method: "POST", headers: { "content-type": "application/json", apikey: cfg.chave, Authorization: "Bearer " + cfg.chave }, body: JSON.stringify(corpo) }).then(r => r.json()).catch(() => ({}));
fnPub({ acao: "precisa" }).then(r => { precisaPrimeiro = !!(r && r.precisa); if (precisaPrimeiro && !$("#login").hidden && !$("#passo1").hidden) passo(); });
$("#primeiro").addEventListener("submit", async e => {
  e.preventDefault();
  const email = $("#pEmail").value.trim().toLowerCase(), a = $("#pSenha").value, b = $("#pConf").value;
  if (!/^\S+@\S+\.\S+$/.test(email)) { mostrar("Digite um e-mail válido.", true); return; }
  if (a.length < 8) { mostrar("A senha precisa ter pelo menos 8 caracteres.", true); return; }
  if (a !== b) { mostrar("As duas senhas não são iguais.", true); return; }
  mostrar("Criando a conta…"); $("#pBtn").disabled = true;
  const r = await fnPub({ acao: "primeiro", email, senha: a });
  if (!r || !r.ok) { $("#pBtn").disabled = false; mostrar((r && r.error) || "Não foi possível criar a conta.", true); return; }
  const { error } = await sb.auth.signInWithPassword({ email, password: a });
  $("#pBtn").disabled = false; $("#pSenha").value = ""; $("#pConf").value = "";
  precisaPrimeiro = false; passo();
  mostrar(error ? "Conta criada. Entre com e-mail e senha." : "");
  try { localStorage.setItem("fin_email", email); } catch { }
});
// trocar a própria senha
document.addEventListener("click", e => { if (e.target.closest("[data-senha]")) { $("#sNova").value = ""; $("#sConf").value = ""; $("#sErro").textContent = ""; const m = $("#mais"); if (m) m.classList.remove("on"); $("#dlgSenha").showModal(); } });
$("#sCancelar").addEventListener("click", () => $("#dlgSenha").close());
$("#frmSenha").addEventListener("submit", async e => {
  e.preventDefault();
  const a = $("#sNova").value, b = $("#sConf").value, err = t => { $("#sErro").textContent = t; };
  if (a.length < 8) return err("A senha precisa ter pelo menos 8 caracteres.");
  if (a !== b) return err("As duas senhas não são iguais.");
  $("#sSalvar").disabled = true;
  const { error } = await sb.auth.updateUser({ password: a });
  $("#sSalvar").disabled = false;
  if (error) return err(/same|different/i.test(error.message) ? "A nova senha precisa ser diferente da atual." : "Não foi possível trocar: " + error.message);
  $("#dlgSenha").close(); alertar("Senha alterada.");
});
document.addEventListener("click", e => { if (e.target.closest("[data-sair]")) sb.auth.signOut().then(() => location.reload()); });

let iniciado = false, geracao = 0;
// erro que quer dizer "o servidor não reconhece este login" (e não falta de internet)
const loginInvalido = (e) => e && (e.status === 401 || e.status === 403 || /invalid|expired|not found|jwt|session.*missing|user.*not.*exist/i.test(e.message || ""));
async function entrar(sessao) {
  const u = sessao && sessao.user, minha = ++geracao;
  if (!u) { tela.hidden = false; passo(1); return; }
  mostrar("Verificando acesso…");
  // sessão antiga (conta apagada/recriada ou senha trocada): o servidor não reconhece mais → volta para o login
  // confere o login pelo próprio token recebido (não depende do que ficou guardado no navegador)
  let chk;
  try { chk = await comPrazo(sessao.access_token ? sb.auth.getUser(sessao.access_token) : sb.auth.getUser(), 15000, "conferir login"); } catch (e) { chk = { error: { message: e.message } }; }
  if (minha !== geracao) return; // outra entrada (login novo) começou enquanto esta conferia: vale a mais nova
  // login válido, mas o navegador perdeu a sessão guardada (outra aba, limpeza, extensão): guarda de novo
  if (!chk.error && chk.data && chk.data.user && sessao.refresh_token) {
    try { const g = await comPrazo(sb.auth.getSession(), 8000, "ler login"); if ((!g.data || !g.data.session) && !entrar.repos) { entrar.repos = true; memAuth[sb.auth.storageKey] = JSON.stringify(sessao); await comPrazo(sb.auth.setSession({ access_token: sessao.access_token, refresh_token: sessao.refresh_token }), 8000, "guardar login"); } } catch (e) { console.warn(e); }
    if (minha !== geracao) return;
  }
  if (chk.error && !loginInvalido(chk.error)) { await new Promise((r) => setTimeout(r, 1500)); try { chk = await comPrazo(sessao.access_token ? sb.auth.getUser(sessao.access_token) : sb.auth.getUser(), 15000, "conferir login"); } catch (e) { chk = { error: { message: e.message } }; } if (minha !== geracao) return; }
  if (chk.error || !chk.data || !chk.data.user) {
    if (loginInvalido(chk.error) || !chk.error) {
      try { await sb.auth.signOut({ scope: "local" }); } catch (e) { }
      if (minha !== geracao) return;
      tela.hidden = false; passo(1); $("#loginEmail").value = String(u.email || ""); mostrar("Sua sessão expirou. Entre de novo com e-mail e senha." + (chk.error && chk.error.message ? " (" + chk.error.message + ")" : ""), true); return;
    }
    tela.hidden = false; $("#passo1").hidden = true; $("#passo2").hidden = true; $("#primeiro").hidden = true;
    msg.innerHTML = ""; msg.className = "erro"; msg.append("Não consegui conferir o login (" + (chk.error.message || "erro de conexão") + "). ");
    const t = document.createElement("button"); t.className = "btn sm pri"; t.textContent = "Tentar de novo"; t.onclick = () => entrar(sessao); msg.append(t);
    return;
  }
  let data, error;
  try { ({ data, error } = await comPrazo(sb.from("acesso").select("email,nome,papel,permissoes").eq("email", String(u.email).toLowerCase()).limit(1), 15000, "conferir acesso")); } catch (e) { error = { message: e.message }; }
  if (minha !== geracao) return;
  if (error || !data || !data.length) {
    tela.hidden = false; $("#passo1").hidden = true; $("#passo2").hidden = true; $("#primeiro").hidden = true;
    msg.innerHTML = ""; msg.className = "erro";
    if (error && /permission denied|jwt|token/i.test(error.message || "")) { try { await sb.auth.signOut({ scope: "local" }); } catch (e) { } tela.hidden = false; passo(1); $("#loginEmail").value = String(u.email || ""); mostrar("Sua sessão expirou. Entre de novo com e-mail e senha. (" + (error.message || "") + ")", true); return; }
    msg.append(error ? "Não consegui conferir o acesso de " + u.email + " (" + (error.message || "erro de conexão") + "). " : "O e-mail " + u.email + " ainda não tem acesso. Peça ao administrador para incluí-lo em Usuários. ");
    // o administrador pode ter liberado agora: confere de novo sem precisar sair
    const t = document.createElement("button"); t.className = "btn sm pri"; t.textContent = "Tentar de novo"; t.onclick = () => entrar(sessao); msg.append(t, " ");
    const b = document.createElement("button"); b.className = "btn sm"; b.textContent = "Usar outro e-mail"; b.dataset.sair = "1"; msg.append(b);
    return;
  }
  tela.hidden = true; mostrar("");
  if (/[?&]code=/.test(location.search)) history.replaceState(null, "", location.pathname + location.hash);
  document.querySelectorAll("[data-usuario]").forEach(el => el.textContent = u.email);
  aplicarPermissoes(data[0]);
  if (!iniciado) { iniciado = true; resolver({ db: dbApi, assets: assetsApi, sample: sampleApi }); }
}

// ---------- permissões e aba Usuários ----------
const MODS = [
  ["entradas", "Entradas", "Vendas, repasses do iFood e transferências", true],
  ["despesas", "Despesas", "Despesas, contas a pagar e notas fiscais", true],
  ["bancos", "Bancos", "Extratos e conferência", true],
  ["caixa", "Caixa e conferência", "Caixa do mês e conferência de caixa: com Editar, a pessoa faz o fechamento do dia", true]
];
const NIVEL = { nenhum: "Sem acesso", ver: "Ver", editar: "Editar" };
const VIEW_MOD = { permissoes: null, analise: "entradas", entradas: "entradas", ifood: "entradas", transferencias: "entradas", lancamentos: "despesas", apagar: "despesas", notas: "despesas", conferencia: "bancos", extratos: "bancos", caixa: "caixa", fechamento: "caixa" };
let meu = null;
function nivel(mod) { if (!meu) return "nenhum"; if (meu.papel !== "responsavel") return "editar"; return (meu.permissoes || {})[mod] || "nenhum"; }
function aplicarPermissoes(row) {
  meu = row;
  const b = document.body;
  b.classList.toggle("admin", row.papel !== "responsavel");
  MODS.forEach(([m]) => { const n = nivel(m); b.classList.toggle("no-" + m, n === "nenhum"); b.classList.toggle("ro-" + m, n === "ver"); });
  const checar = () => { const v = location.hash.slice(1); if (((v === "usuarios" || v === "dre" || v === "balancete") && row.papel === "responsavel") || (VIEW_MOD[v] && nivel(VIEW_MOD[v]) === "nenhum")) location.hash = "painel"; };
  addEventListener("hashchange", checar); checar();
  document.querySelectorAll("aside nav .sec").forEach(sec => {
    let el = sec.nextElementSibling, algum = false;
    while (el && !el.classList.contains("sec")) { if (getComputedStyle(el).display !== "none") algum = true; el = el.nextElementSibling; }
    sec.hidden = !algum;
  });
  if (row.papel !== "responsavel") iniciarUsuarios();
}

let usuariosProntos = false, editando = null;
// cria, redefine senha ou apaga a conta de login (função "usuarios" no Supabase; só administradores)
async function contas(acao, email, senha) {
  const { error } = await sb.functions.invoke("usuarios", { body: { acao, email, senha } });
  if (!error) return "";
  let det = ""; try { det = (await error.context.json()).error || ""; } catch { }
  return det || error.message || "erro desconhecido.";
}
function iniciarUsuarios() {
  if (usuariosProntos) return; usuariosProntos = true;
  const perm = $("#uPerm");
  perm.innerHTML = MODS.map(([m, n, d, edita]) => `<div class="pl"><div><b>${n}</b><small>${d}</small></div><div class="seg" role="radiogroup" aria-label="${n}">` +
    ["nenhum", "ver", ...(edita ? ["editar"] : [])].map(v => `<label><input type="radio" name="p_${m}" value="${v}"${v === "nenhum" ? " checked" : ""}><span>${NIVEL[v]}</span></label>`).join("") + `</div></div>`).join("");
  const papel = () => (document.querySelector('input[name=uPapel]:checked') || {}).value || "responsavel";
  const togPapel = () => { $("#uPermBox").hidden = papel() !== "responsavel"; };
  document.querySelectorAll('input[name=uPapel]').forEach(i => i.addEventListener("change", togPapel));
  const erro = t => { $("#uErro").textContent = t || ""; };
  const limpar = () => {
    editando = null; $("#uTit").textContent = "Cadastrar pessoa"; $("#uNovo").hidden = true; $("#uCancelar").hidden = true;
    $("#uNome").value = ""; $("#uEmail").value = ""; $("#uEmail").disabled = false; $("#uSenha").value = "";
    $("#uSenhaL").textContent = "Senha inicial"; $("#uSenha").placeholder = "Mínimo de 8 caracteres";
    document.querySelector('input[name=uPapel][value=responsavel]').checked = true;
    MODS.forEach(([m]) => { document.querySelector(`input[name=p_${m}][value=nenhum]`).checked = true; });
    togPapel(); erro("");
  };
  const resumo = r => r.papel === "admin_geral" ? "Tudo · fixo" : r.papel === "admin" ? "Tudo" :
    MODS.map(([m, n]) => { const v = (r.permissoes || {})[m] || "nenhum"; return v === "nenhum" ? "" : n + ": " + NIVEL[v].toLowerCase(); }).filter(Boolean).join(" · ") || "Nenhuma área";
  const PAPEL = { admin_geral: ["Administrador geral", "ok"], admin: ["Administrador", "b"], responsavel: ["Responsável", ""] };
  let lista = [];
  async function listar() {
    const tb = $("#tUsu tbody");
    const { data, error } = await sb.from("acesso").select("email,nome,papel,permissoes").order("papel").order("nome");
    if (error) { tb.innerHTML = ""; erro("Erro ao carregar pessoas: " + error.message); return; }
    lista = data; $("#uConta").textContent = data.length + " pessoa(s)";
    tb.innerHTML = "";
    data.forEach(r => {
      const tr = document.createElement("tr");
      const td1 = document.createElement("td"); const nm = document.createElement("div"); nm.className = "ds"; nm.textContent = r.nome || (r.papel === "admin_geral" ? "Administrador geral" : "—"); const em = document.createElement("div"); em.className = "sub"; em.textContent = r.email; td1.append(nm, em);
      const td2 = document.createElement("td"); const ch = document.createElement("span"); ch.className = "chip " + PAPEL[r.papel][1]; ch.textContent = PAPEL[r.papel][0]; td2.append(ch);
      const td3 = document.createElement("td"); td3.className = "small"; td3.textContent = resumo(r);
      const td4 = document.createElement("td"); const ac = document.createElement("div"); ac.className = "acts";
      if (r.papel === "admin_geral") { const f = document.createElement("span"); f.className = "small mut"; f.textContent = "Não pode ser alterado"; ac.append(f); }
      else {
        const e = document.createElement("button"); e.className = "btn sm"; e.textContent = "Editar"; e.onclick = () => editar(r);
        const x = document.createElement("button"); x.className = "btn sm"; x.textContent = "Remover";
        x.onclick = async () => {
          if (!x.dataset.c) { x.dataset.c = 1; x.textContent = "Confirmar?"; setTimeout(() => { if (x.isConnected) { delete x.dataset.c; x.textContent = "Remover"; } }, 3000); return; }
          x.disabled = true; await contas("excluir", r.email); const { error } = await sb.from("acesso").delete().eq("email", r.email);
          if (error) { erro("Não foi possível remover: " + error.message); x.disabled = false; return; }
          if (editando === r.email) limpar(); listar();
        };
        ac.append(e, x);
      }
      td4.append(ac); tr.append(td1, td2, td3, td4); tb.append(tr);
    });
  }
  function editar(r) {
    editando = r.email; $("#uTit").textContent = "Editar pessoa"; $("#uNovo").hidden = false; $("#uCancelar").hidden = false;
    $("#uNome").value = r.nome || ""; $("#uEmail").value = r.email; $("#uEmail").disabled = true; $("#uSenha").value = "";
    $("#uSenhaL").textContent = "Nova senha (opcional)"; $("#uSenha").placeholder = "Deixe em branco para manter a atual";
    document.querySelector(`input[name=uPapel][value=${r.papel}]`).checked = true;
    MODS.forEach(([m]) => { const v = (r.permissoes || {})[m] || "nenhum"; const i = document.querySelector(`input[name=p_${m}][value=${v}]`); if (i) i.checked = true; });
    togPapel(); erro(""); $("#uNome").focus();
  }
  $("#uNovo").onclick = limpar; $("#uCancelar").onclick = limpar;
  $("#uSalvar").onclick = async () => {
    const nome = $("#uNome").value.trim(), email = $("#uEmail").value.trim().toLowerCase(), p = papel();
    if (!nome) return erro("Informe o nome.");
    if (!/^\S+@\S+\.\S+$/.test(email)) return erro("Informe um e-mail válido.");
    const permissoes = {};
    MODS.forEach(([m]) => { permissoes[m] = (document.querySelector(`input[name=p_${m}]:checked`) || {}).value || "nenhum"; });
    if (p === "responsavel" && MODS.every(([m]) => permissoes[m] === "nenhum")) return erro("Libere pelo menos uma área para o responsável.");
    const senha = $("#uSenha").value;
    if (!editando && senha.length < 8) return erro("Defina uma senha inicial com pelo menos 8 caracteres.");
    if (editando && senha && senha.length < 8) return erro("A nova senha precisa ter pelo menos 8 caracteres.");
    const dados = { nome, papel: p, permissoes: p === "responsavel" ? permissoes : {} };
    const btn = $("#uSalvar"); btn.disabled = true; erro("");
    const { error } = editando ? await sb.from("acesso").update(dados).eq("email", editando) : await sb.from("acesso").insert({ email, ...dados });
    if (error) { btn.disabled = false; return erro(/duplicate|unique/i.test(error.message) ? "Esse e-mail já está cadastrado." : "Não foi possível salvar: " + error.message); }
    if (senha) {
      const r = await contas("senha", editando || email, senha);
      if (r) { btn.disabled = false; listar(); return erro("Pessoa salva, mas a senha não foi definida: " + r + " Edite a pessoa e tente de novo."); }
    }
    btn.disabled = false;
    alertar(editando ? (senha ? "Pessoa atualizada e senha redefinida." : "Pessoa atualizada.") : "Pessoa cadastrada. Passe o e-mail e a senha para ela entrar.");
    limpar(); listar();
  };
  limpar(); listar();
  addEventListener("hashchange", () => { if (location.hash === "#usuarios") listar(); });
}

sb.auth.onAuthStateChange((ev, s) => { if (ev === "SIGNED_OUT") { tela.hidden = false; passo(1); return; } if (ev === "INITIAL_SESSION" || ev === "SIGNED_IN") setTimeout(() => entrar(s), 0); });

// ---------- vendas direto da API da Saipos (função "saipos" no servidor) ----------
(() => {
  const btn = document.getElementById("syncBtn"); if (!btn) return;
  const b3 = document.getElementById("sync3m");
  // "Buscar 3 meses": mesmo processo, em blocos de 2 dias, 2 de cada vez, e retoma de onde parou se a tela fechar
  let rodando = false;
  async function sincronizar(de, ate, botao, chaveRetomar) {
    if (rodando) return; rodando = true; const txt = botao.textContent; botao.disabled = true; btn.disabled = true; if (b3) b3.disabled = true;
    let trava = null; try { trava = await navigator.wakeLock?.request("screen"); } catch { }
    const brl = v => (+v || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
    const dia = 864e5, d0 = new Date(de + "T12:00:00Z"), d1 = new Date(ate + "T12:00:00Z");
    const blocos = []; for (let x = d0; x <= d1; x = new Date(x.getTime() + 2 * dia)) { const f = new Date(Math.min(d1.getTime(), x.getTime() + dia)); blocos.push([x.toISOString().slice(0, 10), f.toISOString().slice(0, 10)]); }
    const feitos = new Set(); try { if (chaveRetomar) JSON.parse(localStorage.getItem(chaveRetomar) || "[]").forEach(b => feitos.add(b)); } catch { }
    const faltam = blocos.filter(b => !feitos.has(b[0]));
    let ped = 0, canc = 0, tot = 0, lanc = 0, ok = blocos.length - faltam.length, erro = null;
    const um = async b => {
      const { data, error } = await sb.functions.invoke("saipos", { body: { acao: "sincronizar", de: b[0], ate: b[1], periodoDe: de, periodoAte: ate, acumPedidos: ped, acumCanc: canc, acumTotal: tot } });
      let msg = data && data.error; if (error && !msg) { try { msg = (await error.context.json()).error; } catch { msg = error.message; } }
      if (msg) throw new Error(msg);
      ped += data.pedidos; canc += data.cancelados; tot += data.total; lanc += data.lancamentos; ok++;
      feitos.add(b[0]); if (chaveRetomar) try { localStorage.setItem(chaveRetomar, JSON.stringify([...feitos])); } catch { }
      botao.textContent = `Buscando na Saipos… ${Math.round(ok / blocos.length * 100)}% (${ok}/${blocos.length})`;
    };
    botao.textContent = `Buscando na Saipos… ${ok}/${blocos.length}`;
    try {
      let i = 0; const par = blocos.length > 3 ? 2 : 1;
      await Promise.all(Array.from({ length: par }, async () => { while (i < faltam.length && !erro) { const b = faltam[i++]; try { await um(b); } catch (e) { erro = e; } } }));
      if (erro) throw erro;
      if (chaveRetomar) try { localStorage.removeItem(chaveRetomar); } catch { }
      window.__fin && window.__fin.toast(`Saipos: ${ped} pedidos (${brl(tot)}) em ${lanc} lançamento(s)${canc ? `; ${canc} cancelado(s) fora` : ""}.`);
    } catch (e) { window.__fin && window.__fin.toast("Parou de buscar na Saipos: " + (e.message || e) + (chaveRetomar ? ` (${ok} de ${blocos.length} blocos já estão no app; toque de novo para continuar de onde parou)` : ""), true); }
    finally { try { await trava?.release(); } catch { } rodando = false; botao.disabled = false; btn.disabled = false; if (b3) b3.disabled = false; if (document.body.contains(botao)) botao.textContent = txt; }
  }
  // atualização automática: ao abrir o app, quem pode editar Vendas traz ontem e hoje da Saipos (no máximo a cada 3 horas por aparelho)
  const auto = async () => {
    try {
      const lg = document.getElementById("login"); if (rodando || document.hidden || !lg || !lg.hidden || !window.__fin) return;
      const ult = +localStorage.getItem("fin_autoSaipos") || 0; if (Date.now() - ult < 3 * 3600e3) return;
      const h = new Date(Date.now() - 3 * 3600e3), hoje = h.toISOString().slice(0, 10), ontem = new Date(h.getTime() - 864e5).toISOString().slice(0, 10);
      const { data, error } = await sb.functions.invoke("saipos", { body: { acao: "sincronizar", de: ontem, ate: hoje, periodoDe: ontem, periodoAte: hoje } });
      if (!error && data && !data.error) localStorage.setItem("fin_autoSaipos", String(Date.now()));
      else if (error || (data && data.error)) localStorage.setItem("fin_autoSaipos", String(Date.now() - 2 * 3600e3)); // sem permissão/erro: tenta de novo em 1h
    } catch { }
  };
  setTimeout(auto, 8000); setInterval(auto, 10 * 60e3); document.addEventListener("visibilitychange", () => { if (!document.hidden) setTimeout(auto, 3000); });
  btn.addEventListener("click", () => { const de = document.getElementById("venDe").value, ate = document.getElementById("venAte").value; if (de && ate) sincronizar(de, ate, btn, null); });
  // buscar um mês inteiro na Saipos (Vendas › "Buscar mês" e Análise › "Buscar na Saipos")
  const hojeR = () => new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10);
  const mesIn = document.getElementById("syncMesIn");
  if (mesIn) { mesIn.value = hojeR().slice(0, 7); mesIn.max = hojeR().slice(0, 7); }
  window.__buscarMes = (ym, botao) => {
    if (!/^\d{4}-\d{2}$/.test(ym || "")) return;
    const h = hojeR(), de = ym + "-01", fim = new Date(Date.UTC(+ym.slice(0, 4), +ym.slice(5, 7), 0)).toISOString().slice(0, 10), ate = fim > h ? h : fim;
    if (de > h) return;
    return sincronizar(de, ate, botao || b3, "fin_syncMes_" + ym);
  };
  b3?.addEventListener("click", () => window.__buscarMes(mesIn && mesIn.value, b3));
  window.__buscarDia = (dia, botao) => { if (/^\d{4}-\d{2}-\d{2}$/.test(dia || "")) return sincronizar(dia, dia, botao || btn, null); };
})();

// ---------- token da Saipos (só administradores; guardado no servidor) ----------
(() => {
  const f = document.getElementById("spForm"); if (!f) return;
  const st = document.getElementById("spSt"), er = document.getElementById("spErro"), inp = document.getElementById("spToken"), btn = document.getElementById("spSalvar");
  const chamar = async body => { const { data, error } = await sb.functions.invoke("saipos", { body }); let msg = data && data.error; if (error && !msg) { try { msg = (await error.context.json()).error; } catch { msg = error.message; } } if (msg) throw new Error(msg); return data; };
  const status = async () => { try { const r = await chamar({ acao: "status" }); st.textContent = r.configurado ? `Token cadastrado (termina em …${r.final})` : "Nenhum token cadastrado"; st.style.color = r.configurado ? "#15803d" : ""; } catch (e) { st.textContent = ""; } };
  let feito = false;
  new MutationObserver(() => { if (!feito && document.body.classList.contains("admin")) { feito = true; status(); } }).observe(document.body, { attributes: true, attributeFilter: ["class"] });
  if (document.body.classList.contains("admin")) { feito = true; status(); }
  f.addEventListener("submit", async e => {
    e.preventDefault(); er.textContent = "";
    const t = inp.value.trim(); if (!t) { er.textContent = "Cole o token."; return; }
    btn.disabled = true; btn.textContent = "Testando na Saipos…";
    try { const r = await chamar({ acao: "token", token: t }); inp.value = ""; st.textContent = `Token cadastrado (termina em …${r.final})`; st.style.color = "#15803d"; window.__fin && window.__fin.toast("Token da Saipos salvo e testado. Já dá para usar Atualizar da Saipos em Vendas."); }
    catch (x) { er.textContent = x.message || String(x); }
    finally { btn.disabled = false; btn.textContent = "Salvar token"; }
  });
})();
