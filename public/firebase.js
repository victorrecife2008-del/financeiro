// Liga o app ao Firebase: login com Google, Firestore (dados), Storage (arquivos)
// e a função "claude" (leitura automática de PDFs e notas).
import { initializeApp } from "https://www.gstatic.com/firebasejs/11.0.2/firebase-app.js";
import { getAuth, GoogleAuthProvider, signInWithPopup, signInWithRedirect, onAuthStateChanged, signOut } from "https://www.gstatic.com/firebasejs/11.0.2/firebase-auth.js";
import { initializeFirestore, persistentLocalCache, persistentMultipleTabManager, collection, doc, onSnapshot, setDoc, deleteDoc, getDoc } from "https://www.gstatic.com/firebasejs/11.0.2/firebase-firestore.js";
import { getStorage, ref, uploadBytes, getDownloadURL } from "https://www.gstatic.com/firebasejs/11.0.2/firebase-storage.js";
import { getFunctions, httpsCallable } from "https://www.gstatic.com/firebasejs/11.0.2/firebase-functions.js";

const cfg = window.FIREBASE_CONFIG;
const $ = s => document.querySelector(s);
const tela = $("#login"), msg = $("#loginMsg");
const mostrar = (t, erro) => { msg.textContent = t || ""; msg.className = erro ? "erro" : "mut"; };

if (!cfg || !cfg.apiKey || cfg.apiKey.startsWith("COLE")) {
  tela.hidden = false;
  $("#loginBtn").hidden = true;
  mostrar("Configuração do Firebase não encontrada. Preencha o arquivo firebase-config.js (veja o README).", true);
  throw new Error("firebase-config.js não preenchido");
}

const app = initializeApp(cfg);
const auth = getAuth(app);
const fs = initializeFirestore(app, { ignoreUndefinedProperties: true, localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) });
const st = getStorage(app);
const fn = getFunctions(app, cfg.functionsRegion || "southamerica-east1");
const chamarClaude = httpsCallable(fn, "claude", { timeout: 300000 });

// ---- banco de dados (mesma interface que o app já usa) ----
const dbApi = {
  collection: nome => ({ onSnapshot: (cb, err) => onSnapshot(collection(fs, nome), cb, err) }),
  doc: caminho => ({ set: dados => setDoc(doc(fs, caminho), dados), delete: () => deleteDoc(doc(fs, caminho)) })
};

// ---- arquivos ----
const assetsApi = {
  async upload(file) {
    const d = new Date(), pasta = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0");
    const nome = (file.name || "arquivo").normalize("NFD").replace(/[^\w.\-]+/g, "_").slice(-80);
    const r = ref(st, `arquivos/${pasta}/${crypto.randomUUID()}-${nome}`);
    await uploadBytes(r, file, { contentType: file.type || "application/octet-stream" });
    const url = await getDownloadURL(r);
    return { id: url, url, sizeBytes: file.size, contentType: file.type };
  }
};

// ---- leitura automática (Cloud Function que chama a API do Claude) ----
async function paraJpeg(blob) {
  const bmp = await createImageBitmap(blob);
  const k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
  const c = document.createElement("canvas"); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
  const url = c.toDataURL("image/jpeg", 0.85);
  return url.slice(url.indexOf(",") + 1);
}
function lerJson(t) {
  const tenta = s => { try { return JSON.parse(s); } catch { return undefined; } };
  let v = tenta(t.trim()); if (v !== undefined) return v;
  const m = t.match(/```(?:json)?\s*([\s\S]*?)```/); if (m && (v = tenta(m[1])) !== undefined) return v;
  const i = t.search(/[\[{]/), j = Math.max(t.lastIndexOf("}"), t.lastIndexOf("]"));
  if (i >= 0 && j > i && (v = tenta(t.slice(i, j + 1))) !== undefined) return v;
  throw { code: "invalid_json", message: "Resposta sem JSON", text: t };
}
const codigo = e => {
  const c = String(e && e.code || "").replace("functions/", "");
  return c === "resource-exhausted" ? "rate_limited" : c === "permission-denied" || c === "unauthenticated" ? "not_granted" : c === "invalid-argument" ? "invalid_request" : "upstream_error";
};
async function perguntar(prompt, opts = {}) {
  const imgs = opts.images ? await Promise.all([].concat(opts.images).slice(0, 4).map(paraJpeg)) : [];
  try {
    const r = await chamarClaude({ prompt, images: imgs, tier: opts.modelTier === "quick" ? "quick" : "default" });
    return { text: r.data.text || "", truncated: !!r.data.truncated };
  } catch (e) { throw { code: codigo(e), message: e.message || String(e) }; }
}
const sampleApi = Object.assign((input, o) => perguntar(typeof input === "string" ? input : input.map(m => m.content).join("\n\n"), o), {
  json: async (input, o) => lerJson((await sampleApi(input, o)).text),
  limits: async () => ({ maxPromptBytes: 262144, images: { maxCount: 4 } })
});

// ---- login ----
let resolver; const pronto = new Promise(r => resolver = r);
window.__firebaseApi = pronto;

$("#loginBtn").addEventListener("click", async () => {
  mostrar("Abrindo o login do Google…");
  const p = new GoogleAuthProvider(); p.setCustomParameters({ prompt: "select_account" });
  try { await signInWithPopup(auth, p); }
  catch (e) {
    if (String(e.code).includes("popup")) { await signInWithRedirect(auth, p); return; }
    mostrar("Não foi possível entrar: " + (e.message || e.code), true);
  }
});
document.addEventListener("click", e => { if (e.target.closest("[data-sair]")) signOut(auth).then(() => location.reload()); });

let iniciado = false;
onAuthStateChanged(auth, async u => {
  if (!u) { tela.hidden = false; $("#loginBtn").hidden = false; if (!msg.classList.contains("erro")) mostrar(""); return; }
  mostrar("Verificando acesso…");
  try {
    await getDoc(doc(fs, "config", "acesso"));
  } catch (e) {
    tela.hidden = false; $("#loginBtn").hidden = true;
    msg.innerHTML = ""; msg.className = "erro";
    msg.append("O e-mail " + u.email + " ainda não tem acesso. Peça ao administrador para incluí-lo na lista de acesso (veja o README). ");
    const b = document.createElement("button"); b.className = "btn sm"; b.textContent = "Usar outra conta"; b.dataset.sair = "1"; msg.append(b);
    return;
  }
  tela.hidden = true;
  document.querySelectorAll("[data-usuario]").forEach(el => el.textContent = u.email);
  if (!iniciado) { iniciado = true; resolver({ db: dbApi, assets: assetsApi, sample: sampleApi }); }
});
