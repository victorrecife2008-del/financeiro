# Financeiro: extratos, comprovantes, vendas e notas fiscais

Este é o app financeiro da empresa. Ele está publicado em dois endereços, que usam os mesmos dados:

- GitHub Pages: https://victorrecife2008-del.github.io/financeiro/
- Vercel: https://financeiro-three-opal.vercel.app/

Ele abre no navegador e pode ser instalado no Android e no computador (Windows ou Mac):

- **Site:** hospedado de graça no GitHub Pages e na Vercel. Cada alteração enviada ao GitHub atualiza os dois.
- **Login, dados e arquivos:** ficam no Firebase (Authentication, Firestore e Storage).
- **Leitura automática:** comprovantes, boletos, extratos, notas e relatórios do iFood são lidos por uma Cloud Function do Firebase que chama a API do Claude.

```
public/                 o app (é isto que vai para o GitHub Pages)
  index.html            telas e lógica
  firebase.js           ligação com o Firebase (login, banco, arquivos, leitura)
  firebase-config.js    ← você preenche com os dados do seu projeto
  manifest.webmanifest  instalação como app
  sw.js                 funcionamento com internet fraca
  icons/
functions/index.js      função "claude" (leitura automática)
firestore.rules         quem pode ver e alterar os dados
storage.rules           quem pode ver e enviar arquivos
cors.json               libera o site a abrir os PDFs salvos
.github/workflows/      publica o site sozinho a cada alteração
```

---

## O que você precisa

| Item | Custo |
|---|---|
| Conta no GitHub | grátis |
| Projeto no Firebase no plano **Blaze** (pago conforme o uso) | O plano Blaze é exigido para Cloud Functions e para o Storage. Para uma empresa deste tamanho, o uso costuma ficar dentro da faixa gratuita ou perto de zero. Configure um **alerta de orçamento**. |
| Chave da API do Claude (console.anthropic.com) | É cobrada por leitura. Cada comprovante custa uma fração de centavo de dólar; extratos longos custam um pouco mais. |
| Computador com Node.js 22 | Usado só para publicar as regras e a função (passo 5). |

---

## Passo a passo

### 1. Criar o projeto no Firebase

1. Acesse https://console.firebase.google.com e crie um projeto (ex.: `financeiro-empresa`).
2. Mude para o plano **Blaze** (menu Uso e faturamento) e crie um alerta de orçamento, por exemplo de R$ 50.
3. **Authentication:** em Métodos de login, ative **Google**.
4. **Firestore Database:** crie o banco no modo produção, região `southamerica-east1` (São Paulo).
5. **Storage:** crie o bucket na mesma região.
6. Em **Configurações do projeto > Seus apps**, adicione um **App da Web** (ícone `</>`). Copie o objeto de configuração para `public/firebase-config.js`.

### 2. Liberar quem pode usar

No Firestore, crie manualmente:

- Coleção: `config`
- Documento: `acesso`
- Campo: `emails`, do tipo **array**, com os e-mails Google de quem pode entrar. Exemplo: `dono@gmail.com`, `contabilidade@escritorio.com.br`.

Só quem estiver nessa lista consegue ver ou enviar qualquer coisa. Para dar ou tirar acesso, edite essa lista.

### 3. Criar o repositório no GitHub

1. Crie um repositório, que pode ser **privado** (ex.: `financeiro`), e envie todos estes arquivos.
2. No repositório, vá em **Settings > Pages > Build and deployment > Source** e escolha **GitHub Actions**.
3. A cada envio para a branch `main`, o site é publicado sozinho em:
   `https://SEU-USUARIO.github.io/financeiro/`

> **Atenção:** GitHub Pages em repositório **privado** exige plano pago do GitHub (Pro ou Team). No plano grátis, deixe o repositório **público**. Não há nenhum segredo no código: os dados ficam protegidos pelas regras do Firebase e pelo login.

### 4. Autorizar o endereço do site no Firebase

Em **Authentication > Configurações > Domínios autorizados**, adicione `SEU-USUARIO.github.io`.

### 5. Publicar as regras e a função de leitura

No computador, com o Node.js instalado:

```bash
npm install -g firebase-tools
firebase login
cd financeiro                          # pasta do projeto
firebase use --add                     # escolha o projeto criado
firebase functions:secrets:set ANTHROPIC_API_KEY   # cole a chave da API do Claude
cd functions && npm install && cd ..
firebase deploy --only firestore:rules,storage,functions
```

### 6. Liberar a abertura dos PDFs pelo site (CORS)

Edite `cors.json`, troque `SEU-USUARIO` pelo seu usuário do GitHub e rode (precisa do Google Cloud SDK, ou use o Cloud Shell do console do Google Cloud):

```bash
gsutil cors set cors.json gs://SEU-PROJETO.firebasestorage.app
```

Sem isso, o app salva e mostra os arquivos normalmente, mas o botão "Conferir saídas" não consegue reler um extrato já salvo.

### 7. Usar e instalar

- Abra `https://SEU-USUARIO.github.io/financeiro/` e entre com Google.
- **Android:** no Chrome, toque no menu ⋮ e depois em **Instalar app** (ou **Adicionar à tela inicial**). O app ganha ícone próprio e abre em tela cheia.
- **Computador:** no Chrome ou no Edge, clique no ícone de instalar na barra de endereço, ou no botão **Instalar app** no rodapé do menu do app.

---

## Play Store (opcional)

Se quiser o app na Play Store, gere o pacote Android a partir do próprio site em https://www.pwabuilder.com:

1. Informe o endereço do GitHub Pages.
2. Escolha Android e baixe o pacote.
3. Envie o pacote pela sua conta de desenvolvedor Google Play (taxa única de US$ 25).

O PWABuilder também gera o arquivo `assetlinks.json`. Ele precisa ir para `public/.well-known/` para o app abrir sem a barra do navegador.

## Atualizar o app

Altere os arquivos em `public/` e envie para o GitHub. Em cerca de um minuto o site é atualizado. Os aparelhos com o app instalado pegam a nova versão na próxima vez que abrirem com internet.

Mudou as regras ou a função? Rode de novo o comando do passo 5.

## Backup

No console do Google Cloud, em **Firestore > Backups**, ative os backups diários do banco. Os arquivos ficam no Storage e podem ser baixados pelo console.
