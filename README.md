# Financeiro: extratos, comprovantes, vendas e notas fiscais

Este é o app financeiro da empresa. Ele está publicado em dois endereços, que usam os mesmos dados:

- **Vercel:** https://financeiro-three-opal.vercel.app/
- **GitHub Pages:** https://victorrecife2008-del.github.io/financeiro/

Ele abre no navegador e pode ser instalado no Android e no computador (Windows ou Mac):

- **Site:** hospedado de graça na Vercel e no GitHub Pages. Cada alteração enviada ao GitHub atualiza os dois.
- **Login, dados e arquivos:** ficam no Supabase, no projeto `financeiro`, em São Paulo, no plano grátis.
- **Leitura automática (grátis):** comprovantes, boletos, extratos, notas e relatórios do iFood são lidos no próprio aparelho pelo `leitor.js`, sem IA e sem custo. Os documentos não saem da sua conta.

```
public/                    o app (é isto que vai para a Vercel e o GitHub Pages)
  index.html               telas e lógica
  supabase.js              ligação com o Supabase (login, banco, arquivos, leitura)
  supabase-config.js       endereço e chave publicável do projeto
  leitor.js                leitura grátis de PDFs e fotos (regras + OCR no aparelho)
  manifest.webmanifest     instalação como app
  sw.js                    funcionamento com internet fraca
supabase/schema.sql        tabelas, regras de acesso e espaço de arquivos (já aplicado)
supabase/functions/ler/    função de leitura automática
vercel.json                diz à Vercel para publicar a pasta public/
.github/workflows/         publica no GitHub Pages a cada alteração
```

## Entrar no app

1. Digite seu e-mail e toque em **Receber link de acesso**.
2. Abra o e-mail **no mesmo aparelho** e toque no link.

Depois de entrar, o app mantém a sessão aberta. O plano grátis do Supabase envia poucos e-mails de login por hora. Se aparecer "Muitos pedidos seguidos", espere alguns minutos e tente de novo.

## Pessoas, papéis e permissões

A aba **Usuários** (em Administração) só aparece para administradores. Nela você cadastra quem usa o app.

| Papel | O que pode |
|---|---|
| **Administrador geral** | Tudo. É fixo (victorrecife2008@gmail.com): o banco recusa alterar ou remover, e não aceita outro administrador geral. |
| **Administrador** | Tudo, inclusive cadastrar pessoas. Não pode mexer no administrador geral. |
| **Responsável** | Só as áreas liberadas, em cada uma com **Sem acesso**, **Ver** ou **Editar**. |

Áreas que podem ser liberadas para o responsável:

- **Entradas:** vendas, repasses do iFood e transferências.
- **Despesas:** despesas, contas a pagar e notas fiscais.
- **Bancos:** extratos e conferência.
- **Caixa e resultados:** só visualização.

As permissões valem no banco de dados (regras em `supabase/permissoes.sql`). Mesmo que alguém tente burlar a tela, o banco não entrega nem grava o que a pessoa não pode.

A pessoa cadastrada entra pelo app com o próprio e-mail, recebendo o link de acesso.

## Segurança

- Os dados só podem ser lidos e gravados por quem está na lista de acesso. Isso é garantido pelas regras do banco (RLS), não pelo app.
- Os arquivos ficam num espaço privado. Cada vez que você abre um arquivo, o app gera um link que vale por 10 minutos.
- A chave da API do Claude fica guardada como segredo no Supabase, nunca no navegador.

## Instalar

- **Android:** no Chrome, toque no menu ⋮ e depois em **Instalar app**.
- **Computador:** no Chrome ou no Edge, clique no ícone de instalar na barra de endereço, ou no botão **Instalar app** no rodapé do menu do app.

## Atualizar o app

Altere os arquivos em `public/` e envie para o GitHub. Em cerca de um minuto a Vercel e o GitHub Pages são atualizados.

Se mudar a função de leitura, cole o novo `supabase/functions/ler/index.ts` no painel do Supabase, em **Edge Functions > ler > Code**, e clique em **Deploy**.

## Como funciona a leitura grátis

- **Boleto:** valor e vencimento saem da própria linha digitável, com exatidão.
- **Nota fiscal em XML:** lida direto do arquivo. Em PDF (DANFE, NFS-e), o app procura chave de acesso, número, valor, emissão e emitente.
- **OFX:** lido direto do arquivo.
- **Comprovantes de PIX, TED e pagamento em PDF:** o app procura valor, data, favorecido, CNPJ/CPF e banco pelos rótulos do comprovante.
- **Extrato em PDF:** o app procura as linhas com data e valor de saída. O OFX é mais preciso.
- **Fotos e PDFs escaneados:** o texto é reconhecido no aparelho (OCR). Na primeira vez ele baixa o leitor, cerca de 10 MB.
- Na **Conferência**, se uma saída do extrato não achar despesa no mesmo banco, o app sugere uma despesa de mesmo valor e data próxima lançada como "Outra conta". O botão **Vincular** corrige o banco da despesa e concilia a saída.
- Tudo que entra sozinho fica marcado como **"Lançado sozinho · revisar"**. Se a leitura não achar o valor, o app abre o formulário para preencher à mão.

### Ligar a leitura com IA (opcional, paga)

A função `ler` já está publicada no Supabase. Para usá-la:

1. Cadastre a chave da API do Claude em **Edge Functions > Secrets**, com o nome `ANTHROPIC_API_KEY`.
2. Mude `leituraIA` para `true` em `public/supabase-config.js`.
