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

const sb = createClient(cfg.url, cfg.chave, { auth: { flowType: "pkce", persistSession: true, detectSessionInUrl: true } });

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
window.__baixar = async id => {
  const { data, error } = await sb.storage.from("arquivos").download(String(id).replace(/^sb:/, ""));
  if (error) throw error; return data;
};
document.addEventListener("click", async e => {
  const a = e.target.closest('a[href^="#arq:"]'); if (!a) return;
  e.preventDefault(); e.stopPropagation();
  const caminho = decodeURIComponent(a.getAttribute("href").slice(5));
  const janela = window.open("", "_blank");
  const { data, error } = await sb.storage.from("arquivos").createSignedUrl(caminho, 600);
  if (error || !data) { if (janela) janela.close(); alertar("Não foi possível abrir o arquivo."); return; }
  if (janela) janela.location.href = data.signedUrl; else location.href = data.signedUrl;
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

// ---------- login por e-mail ----------
let resolver; window.__firebaseApi = new Promise(r => resolver = r);
const passo = n => { $("#passo1").hidden = n !== 1; $("#passo2").hidden = n !== 2; };
let emailLogin = "";
try { emailLogin = localStorage.getItem("fin_email") || ""; } catch { }
$("#loginEmail").value = emailLogin;

$("#loginBtn").addEventListener("click", async () => {
  const email = $("#loginEmail").value.trim().toLowerCase();
  if (!/^\S+@\S+\.\S+$/.test(email)) { mostrar("Digite um e-mail válido.", true); return; }
  mostrar("Enviando…");
  const { error } = await sb.auth.signInWithOtp({ email, options: { emailRedirectTo: location.origin + location.pathname, shouldCreateUser: true } });
  if (error) { mostrar(/rate|seconds/i.test(error.message) ? "Muitos pedidos seguidos. Aguarde alguns minutos e tente de novo." : "Não foi possível enviar: " + error.message, true); return; }
  emailLogin = email; try { localStorage.setItem("fin_email", email); } catch { }
  $("#loginPara").textContent = email; passo(2); mostrar("");
});
$("#loginEmail").addEventListener("keydown", e => { if (e.key === "Enter") $("#loginBtn").click(); });
$("#voltarBtn").addEventListener("click", () => { passo(1); mostrar(""); });
document.addEventListener("click", e => { if (e.target.closest("[data-sair]")) sb.auth.signOut().then(() => location.reload()); });

let iniciado = false;
async function entrar(sessao) {
  const u = sessao && sessao.user;
  if (!u) { tela.hidden = false; passo(1); return; }
  mostrar("Verificando acesso…");
  const { data, error } = await sb.from("acesso").select("email,papel").eq("email", String(u.email).toLowerCase()).limit(1);
  if (error || !data || !data.length) {
    tela.hidden = false; $("#passo1").hidden = true; $("#passo2").hidden = true;
    msg.innerHTML = ""; msg.className = "erro";
    msg.append("O e-mail " + u.email + " ainda não tem acesso. Peça ao administrador para incluí-lo (veja o README). ");
    const b = document.createElement("button"); b.className = "btn sm"; b.textContent = "Usar outro e-mail"; b.dataset.sair = "1"; msg.append(b);
    return;
  }
  tela.hidden = true; mostrar("");
  if (/[?&]code=/.test(location.search)) history.replaceState(null, "", location.pathname + location.hash);
  document.querySelectorAll("[data-usuario]").forEach(el => el.textContent = u.email);
  if (data[0].papel === "admin_geral") ativarAdmin(u.email);
  if (!iniciado) { iniciado = true; resolver({ db: dbApi, assets: assetsApi, sample: sampleApi }); }
}

// ---------- administração de acesso (só o administrador geral vê) ----------
let adminPronto = false;
function ativarAdmin(meuEmail) {
  if (adminPronto) return; adminPronto = true;
  const botao = estilo => { const b = document.createElement("button"); b.className = "btn sm"; b.textContent = "Usuários e acesso"; b.dataset.acesso = "1"; if (estilo) b.style.cssText = estilo; return b; };
  const ft = document.querySelector(".side-ft .user");
  if (ft) ft.after(botao("width:100%;margin-bottom:8px;background:transparent;color:#c9d0e6;border-color:#2a3358"));
  const mais = document.querySelector("#mais [data-sair]");
  if (mais) mais.before(botao());
  const d = document.createElement("dialog"); d.id = "dlgAcesso";
  d.innerHTML = `<div style="padding:20px;display:grid;gap:14px">
    <h3>Usuários e acesso</h3>
    <p class="small mut" style="margin:0">Quem está nesta lista pode entrar no app. O administrador geral não pode ser alterado nem removido.</p>
    <div id="acLista" class="rows"></div>
    <div class="f"><label for="acEmail">Liberar novo e-mail</label><input id="acEmail" type="email" placeholder="pessoa@exemplo.com"></div>
    <p class="erro" id="acErro"></p>
    <div class="fim"><button type="button" class="btn" id="acFechar">Fechar</button><button type="button" class="btn pri" id="acAdd">Liberar acesso</button></div></div>`;
  document.body.append(d);
  const erro = t => { d.querySelector("#acErro").textContent = t || ""; };
  async function listar() {
    const box = d.querySelector("#acLista"); box.textContent = "Carregando…";
    const { data, error } = await sb.from("acesso").select("email,papel").order("papel").order("email");
    if (error) { box.textContent = "Erro ao carregar: " + error.message; return; }
    box.innerHTML = "";
    data.forEach(r => {
      const l = document.createElement("div");
      const n = document.createElement("span"); n.className = "gr"; n.textContent = r.email; l.append(n);
      if (r.papel === "admin_geral") { const c = document.createElement("span"); c.className = "chip ok"; c.textContent = "Administrador geral"; l.append(c); }
      else {
        const b = document.createElement("button"); b.className = "btn sm"; b.textContent = "Remover";
        b.onclick = async () => {
          if (!b.dataset.c) { b.dataset.c = 1; b.textContent = "Confirmar?"; return; }
          b.disabled = true; erro("");
          const { error } = await sb.from("acesso").delete().eq("email", r.email);
          if (error) { erro("Não foi possível remover: " + error.message); b.disabled = false; return; }
          listar();
        };
        l.append(b);
      }
      box.append(l);
    });
  }
  d.querySelector("#acFechar").onclick = () => d.close();
  d.querySelector("#acAdd").onclick = async () => {
    const em = d.querySelector("#acEmail").value.trim().toLowerCase();
    if (!/^\S+@\S+\.\S+$/.test(em)) { erro("Digite um e-mail válido."); return; }
    erro("");
    const { error } = await sb.from("acesso").insert({ email: em, papel: "usuario" });
    if (error) { erro(/duplicate|unique/i.test(error.message) ? "Esse e-mail já tem acesso." : "Não foi possível liberar: " + error.message); return; }
    d.querySelector("#acEmail").value = ""; listar();
  };
  document.addEventListener("click", e => { if (e.target.closest("[data-acesso]")) { listar(); erro(""); d.showModal(); const m = document.querySelector("#mais"); if (m) m.classList.remove("on"); } });
}
sb.auth.onAuthStateChange((ev, s) => { if (ev === "SIGNED_OUT") { tela.hidden = false; passo(1); return; } if (ev === "INITIAL_SESSION" || ev === "SIGNED_IN") setTimeout(() => entrar(s), 0); });
