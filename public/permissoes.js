// Tela "Permissões do app": avisos no celular (push), câmera, instalação e armazenamento.
// Nada é ligado sozinho: o celular só deixa pedir depois de um toque da pessoa.
(function () {
  const $ = s => document.querySelector(s);
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const instalado = matchMedia("(display-mode: standalone)").matches || navigator.standalone || document.referrer.startsWith("android-app://");
  const st = (el, txt, cls) => { if (!el) return; el.textContent = txt; el.className = "perm-st " + (cls || ""); };
  const b64 = s => { const t = s.replace(/-/g, "+").replace(/_/g, "/"); return Uint8Array.from(atob(t + "===".slice((t.length + 3) % 4)), c => c.charCodeAt(0)); };
  const admin = () => document.body.classList.contains("admin");
  const temPush = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

  async function inscricaoAtual() { try { const r = await navigator.serviceWorker.ready; return await r.pushManager.getSubscription(); } catch { return null; } }

  async function atualizar() {
    // avisos
    const sA = $("#pmAvisosSt"), info = $("#pmAvisosInfo"), on = $("#pmAvisosOn"), te = $("#pmAvisosTeste"), off = $("#pmAvisosOff");
    if (!sA) return;
    on.hidden = te.hidden = off.hidden = true; info.textContent = "";
    if (!admin()) { st(sA, "Só administradores"); info.textContent = "Os avisos no celular são enviados só para os administradores."; }
    else if (ios && !instalado) { st(sA, "Instale primeiro", "no"); info.textContent = "No iPhone, os avisos só funcionam com o app instalado: abra no Safari, toque em Compartilhar › Adicionar à Tela de Início e abra pelo ícone."; }
    else if (!temPush) { st(sA, "Não disponível", "no"); info.textContent = "Este navegador não aceita avisos. No Android use o Chrome; no iPhone, o app instalado na tela de início (iOS 16.4 ou mais novo)."; }
    else if (Notification.permission === "denied") { st(sA, "Bloqueado", "no"); info.textContent = ios ? "Os avisos foram recusados. Libere em Ajustes › Notificações › Financeiro." : "Os avisos foram recusados. Libere tocando no cadeado ao lado do endereço › Permissões › Notificações, ou em Configurações do Android › Apps › Financeiro › Notificações."; }
    else {
      const sub = Notification.permission === "granted" ? await inscricaoAtual() : null;
      if (sub) { st(sA, "Ligado", "ok"); te.hidden = off.hidden = false; info.textContent = "Este aparelho recebe os avisos."; }
      else { st(sA, "Desligado"); on.hidden = false; }
    }
    // câmera
    const sC = $("#pmCamSt"), cInfo = $("#pmCamInfo");
    let cam = "prompt"; try { cam = (await navigator.permissions.query({ name: "camera" })).state; } catch { cam = "?"; }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { st(sC, "Pelo seletor", "ok"); cInfo.textContent = "Ao enviar um comprovante, escolha “Tirar foto”. O celular abre a câmera sem precisar de permissão."; $("#pmCamOn").hidden = true; }
    else if (cam === "granted") { st(sC, "Permitida", "ok"); cInfo.textContent = ""; $("#pmCamOn").hidden = true; }
    else if (cam === "denied") { st(sC, "Bloqueada", "no"); cInfo.textContent = ios ? "Libere em Ajustes › Safari › Câmera (ou Ajustes › Financeiro)." : "Libere no cadeado ao lado do endereço › Permissões › Câmera."; $("#pmCamOn").hidden = true; }
    else { st(sC, cam === "?" ? "Pergunta ao usar" : "Ainda não pedida"); cInfo.textContent = "Ao enviar comprovante, “Tirar foto” também funciona sem esta permissão."; $("#pmCamOn").hidden = false; }
    // instalação
    st($("#pmInstSt"), instalado ? "Instalado" : "No navegador", instalado ? "ok" : "");
    $("#pmInstBtn").hidden = instalado;
    // armazenamento
    let pers = false; try { pers = await navigator.storage.persisted(); } catch { }
    st($("#pmArmSt"), pers ? "Guardado" : "Normal", pers ? "ok" : ""); $("#pmArmOn").hidden = pers || !(navigator.storage && navigator.storage.persist);
  }

  $("#pmAvisosOn")?.addEventListener("click", async () => {
    const b = $("#pmAvisosOn"), info = $("#pmAvisosInfo"); b.disabled = true;
    try {
      const p = await Notification.requestPermission(); // tem de ser dentro do toque
      if (p !== "granted") { info.textContent = "Os avisos não foram permitidos."; return; }
      const { publica } = await window.__fn("avisos", { acao: "chave" });
      const reg = await navigator.serviceWorker.ready;
      let sub = await reg.pushManager.getSubscription();
      if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64(publica) });
      await window.__fn("avisos", { acao: "inscrever", inscricao: sub.toJSON(), ua: navigator.userAgent });
      await window.__fn("avisos", { acao: "teste" }).catch(() => { });
      info.textContent = "Avisos ligados. Mandamos um teste agora.";
    } catch (x) { info.textContent = "Não foi possível ligar os avisos: " + (x.message || x); }
    finally { b.disabled = false; atualizar(); }
  });
  $("#pmAvisosTeste")?.addEventListener("click", async () => {
    try { const r = await window.__fn("avisos", { acao: "teste" }); $("#pmAvisosInfo").textContent = r.enviados ? "Teste enviado. Deve chegar em alguns segundos." : "Nenhum aparelho seu recebeu. Desligue e ative de novo."; }
    catch (x) { $("#pmAvisosInfo").textContent = "Não foi possível: " + (x.message || x); }
  });
  $("#pmAvisosOff")?.addEventListener("click", async () => {
    const sub = await inscricaoAtual(); if (sub) { try { await window.__fn("avisos", { acao: "remover", endpoint: sub.endpoint }); } catch { } await sub.unsubscribe(); }
    atualizar();
  });
  $("#pmCamOn")?.addEventListener("click", async () => {
    try { const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } }); s.getTracks().forEach(t => t.stop()); }
    catch (x) { $("#pmCamInfo").textContent = /NotAllowed|denied/i.test(String(x && x.name || x)) ? "A câmera não foi permitida." : "Não foi possível abrir a câmera: " + (x.message || x); }
    atualizar();
  });
  $("#pmArmOn")?.addEventListener("click", async () => { try { await navigator.storage.persist(); } catch { } atualizar(); });

  addEventListener("hashchange", () => { if (location.hash === "#permissoes") atualizar(); });
  addEventListener("load", () => setTimeout(() => { if (location.hash === "#permissoes") atualizar(); }, 800));
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && location.hash === "#permissoes") atualizar(); });
  window.__permissoes = { atualizar };
})();
