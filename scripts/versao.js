// Gera public/versao.json a cada deploy (Vercel). O app compara com a versão que abriu e se atualiza sozinho.
const fs = require("fs");
const sha = (process.env.VERCEL_GIT_COMMIT_SHA || "").slice(0, 7) || String(Date.now());
const quando = new Date().toLocaleString("pt-BR", { timeZone: "America/Recife" });
fs.writeFileSync(__dirname + "/../public/versao.json", JSON.stringify({ v: sha, quando }) + "\n");
console.log("versao", sha, quando);
