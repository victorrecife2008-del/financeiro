import { createClient } from "jsr:@supabase/supabase-js@2";
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const resp = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "content-type": "application/json" } });
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const url = Deno.env.get("SUPABASE_URL")!;
    const svc0 = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
    const corpo0 = await req.clone().json().catch(() => ({}));
    const acao0 = String(corpo0.acao || "");
    // Primeiro acesso: cria a conta do administrador geral pelo app, uma única vez.
    if (acao0 === "precisa" || acao0 === "primeiro") {
      const { data: ag, error: eAg } = await svc0.from("acesso").select("email").eq("papel", "admin_geral").maybeSingle();
      if (!ag) return resp({ error: "Administrador geral não definido.", det: eAg ? eAg.message : null, temChave: !!Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") }, 500);
      const emailAg = String(ag.email).toLowerCase();
      let existe = false;
      for (let page = 1; page < 50; page++) {
        const { data, error } = await svc0.auth.admin.listUsers({ page, perPage: 1000 });
        if (error) throw error;
        if (data.users.some((x) => (x.email || "").toLowerCase() === emailAg)) { existe = true; break; }
        if (data.users.length < 1000) break;
      }
      if (acao0 === "precisa") return resp({ precisa: !existe });
      if (existe) return resp({ error: "O primeiro acesso já foi feito. Entre com e-mail e senha." }, 409);
      const email0 = String(corpo0.email || "").trim().toLowerCase();
      const senha0 = String(corpo0.senha || "");
      if (email0 !== emailAg) return resp({ error: "O primeiro acesso é só para o e-mail do administrador geral." }, 403);
      if (senha0.length < 8) return resp({ error: "A senha precisa ter pelo menos 8 caracteres." }, 400);
      const r0 = await svc0.auth.admin.createUser({ email: emailAg, password: senha0, email_confirm: true });
      if (r0.error) return resp({ error: r0.error.message }, 400);
      return resp({ ok: true });
    }
    const quem = createClient(url, req.headers.get("apikey") ?? Deno.env.get("SUPABASE_ANON_KEY") ?? "", { global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } } });
    const { data: u } = await quem.auth.getUser();
    if (!u || !u.user) return resp({ error: "Entre com sua conta." }, 401);
    const { data: adm } = await quem.rpc("eh_admin");
    if (!adm) return resp({ error: "Só administradores podem fazer isso." }, 403);
    const svc = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
    const corpo = await req.json();
    const acao = String(corpo.acao || "");
    const email = String(corpo.email || "").trim().toLowerCase();
    const senha = String(corpo.senha || "");
    if (!email) return resp({ error: "Informe o e-mail." }, 400);
    const { data: alvo } = await svc.from("acesso").select("papel").eq("email", email).maybeSingle();
    if (!alvo) return resp({ error: "Esse e-mail não está cadastrado em Usuários." }, 404);
    if (alvo.papel === "admin_geral") return resp({ error: "O administrador geral não pode ser alterado." }, 403);
    let usuario = null;
    for (let page = 1; page < 50 && !usuario; page++) {
      const { data, error } = await svc.auth.admin.listUsers({ page, perPage: 1000 });
      if (error) throw error;
      usuario = data.users.find((x) => (x.email || "").toLowerCase() === email) || null;
      if (data.users.length < 1000) break;
    }
    if (acao === "senha") {
      if (senha.length < 8) return resp({ error: "A senha precisa ter pelo menos 8 caracteres." }, 400);
      const r = usuario
        ? await svc.auth.admin.updateUserById(usuario.id, { password: senha, email_confirm: true })
        : await svc.auth.admin.createUser({ email, password: senha, email_confirm: true });
      if (r.error) return resp({ error: r.error.message }, 400);
      return resp({ ok: true, criado: !usuario });
    }
    if (acao === "excluir") {
      if (usuario) { const r = await svc.auth.admin.deleteUser(usuario.id); if (r.error) return resp({ error: r.error.message }, 400); }
      return resp({ ok: true });
    }
    return resp({ error: "Ação inválida." }, 400);
  } catch (e) {
    return resp({ error: String(e) }, 500);
  }
});
