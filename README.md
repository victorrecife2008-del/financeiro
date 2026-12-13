# Financeiro: extratos, comprovantes, vendas e notas fiscais

Este é o app financeiro da empresa. Ele está publicado em dois endereços, que usam os mesmos dados:

- **Vercel:** https://financeiro-three-opal.vercel.app/
- **GitHub Pages:** https://victorrecife2008-del.github.io/financeiro/

Ele abre no navegador e pode ser instalado no Android e no computador (Windows ou Mac):

- **Site:** hospedado de graça na Vercel e no GitHub Pages. Cada alteração enviada ao GitHub atualiza os dois.
- **Login, dados e arquivos:** ficam no Supabase, no projeto `financeiro`, em São Paulo, no plano grátis.
- **Leitura automática:** comprovantes, boletos, extratos, notas e relatórios do iFood são lidos pela função `ler` do Supabase, que chama a API do Claude.

```
public/                    o app (é isto que vai para a Vercel e o GitHub Pages)
  index.html               telas e lógica
  supabase.js              ligação com o Supabase (login, banco, arquivos, leitura)
  supabase-config.js       endereço e chave publicável do projeto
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

## Administrador geral e acesso

O administrador geral é **victorrecife2008@gmail.com**. Ele é fixo: o próprio banco recusa qualquer tentativa de alterar ou remover esse acesso, e não aceita outro administrador geral (veja `supabase/admin.sql`).

Só entra no app quem estiver na lista de acesso. O administrador geral libera e tira acesso pelo próprio app, no botão **Usuários e acesso**, no rodapé do menu (no celular, em **Mais**).

Também dá para fazer pelo painel do Supabase, no **SQL Editor**:

```sql
insert into public.acesso (email) values ('pessoa@exemplo.com');   -- liberar
delete from public.acesso where email = 'pessoa@exemplo.com';      -- tirar
```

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
