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

O login é por **e-mail e senha**. Ninguém consegue criar conta sozinho: o cadastro livre está desligado no Supabase.

- **Administrador geral (primeiro acesso):** enquanto a conta de victorrecife2008@gmail.com não existe, a tela de entrada mostra **Primeiro acesso do administrador geral**. Ele digita o próprio e-mail e cria a senha ali mesmo. Isso funciona uma única vez e só para esse e-mail; depois a tela volta a ser só e-mail e senha.
- **Demais pessoas:** um administrador cadastra na aba **Usuários**, com uma senha inicial (mínimo de 8 caracteres), e passa e-mail e senha para a pessoa.
- **Trocar a senha:** cada pessoa troca a própria senha em **Trocar minha senha**, no rodapé do menu (no celular, em **Mais**).
- **Esqueceu a senha:** um administrador edita a pessoa em **Usuários** e define uma nova senha. A do administrador geral só é redefinida pelo painel do Supabase.

A criação e a redefinição de senhas passam pela função `usuarios` do Supabase (`supabase/functions/usuarios`), que só aceita pedidos de administradores.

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

A pessoa cadastrada entra pelo app com o e-mail e a senha definidos no cadastro.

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

## Importar vendas da Saipos

Na aba **Vendas**, botão **Importar da Saipos**. Aceita:

- **Planilha** (.xlsx ou .csv) do relatório *Vendas por período* (botão EXPORTAR na Saipos): o app soma os pedidos por dia, canal e forma de pagamento. É o formato recomendado.
- **PDF** do mesmo relatório (botão IMPRIMIR > salvar como PDF): traz só o total por canal do período, então a forma de pagamento de cada canal é escolhida na prévia.

Regras: pedidos cancelados ficam de fora; *Salão* = mesas e balcão sem canal; *Delivery próprio* = Telefone, Anota.ai, WhatsApp, site etc.; *iFood* = pedidos do iFood ("Pago Online" vira *Pago no app do iFood*). "Voucher Parceiro Desconto" é desconto, não forma de pagamento. Cada venda guarda dinheiro, crédito, débito, voucher (vale-refeição), PIX e online separados, e a aba Vendas mostra o montante de cada forma por dia. Pedidos sem forma de pagamento na Saipos são lançados na forma escolhida na prévia.

Cada dia + canal vira uma venda com identificador fixo: importar o mesmo período de novo substitui os valores, sem duplicar. Se já houver venda lançada à mão no mesmo dia e canal, a prévia avisa.

## Conferência de caixa

Aba **Conferência de caixa** (Visão geral). Um fechamento por dia:

- Os valores **esperados** vêm das vendas da Saipos do dia (API ou planilha), por forma: dinheiro, crédito, débito, voucher e PIX. O que foi pago no app do iFood não entra, porque não passa pelo caixa.
- O **responsável do turno** (área *Caixa e conferência* com **Editar**) informa o que contou e envia. Se ele não tiver acesso a Vendas, faz a conferência "às cegas": não vê os valores da Saipos.
- O **administrador** vê a diferença de cada forma (falta/sobra), aprova ou reabre. Fechamento aprovado fica travado; só administrador aprova, altera ou apaga (regra no banco: `supabase/fechamentos.sql`).

## Competência, centro de custo e memória por fornecedor

- **Competência** (mês/ano) em cada despesa. Ao ler um PDF, o app procura "referência 11/2026", "competência", "mês de referência" etc.; se não houver, usa o mês da emissão (ou do pagamento/vencimento). Dá para trocar no lançamento.
- **Centro de custo**: lista cadastrada por um administrador em **Usuários › Centros de custo** (um por linha). Regra no banco: `supabase/cadastros.sql`.
- **Memória por fornecedor**: ao lançar (por PDF ou à mão), se o mesmo CNPJ/CPF — ou o mesmo nome — já tiver uma despesa revisada, o app repete tipo, categoria e centro de custo da última vez e avisa no formulário.
- **Painel › Por centro de custo**: soma das despesas pela competência do mês. A exportação traz as colunas Competência e Centro de custo.

## Categorias (plano reorganizado a partir da Saipos)

As categorias de despesa são as mesmas "Categorias financeiras" da Saipos (Financeiro › Categorias financeiras), no formato **Grupo › Subcategoria** — ex.: *Despesas Administrativas › Luz*, *Impostos Gerais › Impostos Municipais*. No lançamento aparecem agrupadas. O Painel soma "Pago por categoria" pelo grupo.
Ao ler um PDF, o app já escolhe a subcategoria pelo favorecido (Neoenergia → Luz, Compesa → Água, Copergás → Gás Natural / GLP, Claro → Internet, Saipos → Sistema Saipos, DAS → Impostos Federais, IPTU → Impostos Municipais…). Se não reconhecer, usa *Fornecedores*. A memória por fornecedor continua valendo.
Um administrador pode ajustar a lista em **Usuários › Categorias (plano de contas)** ou voltar ao padrão da Saipos.

## Conferência de caixa com as planilhas do iFood

Na Conferência de caixa, botão **Importar iFood** (aceita uma ou várias planilhas .xlsx de uma vez — uma por loja ou todas juntas):

- **iFood Pago › Relatório de transações** (exportado com período de **um dia**): preenche o "Em caixa" de Crédito, Débito, Pix e Vale de cada unidade e mostra bruto, taxa e líquido da maquininha.
- **Portal do Parceiro › relatório de pedidos**: preenche Pago Online (pago pelo app) e Voucher Parceiro Desconto (incentivo do iFood); mostra quantidade de pedidos (iFood × Saipos), pago na entrega, incentivo da loja, comissões e líquido. Pedidos de madrugada contam no dia anterior, como na Saipos.
- Cada loja do iFood (Pizzaria Matuta e Cidade da Pizza de cada bairro) é ligada a uma unidade na primeira importação; a ligação fica salva.
- O caixa importado fica como **Rascunho** até o responsável contar o dinheiro e enviar. Caixas já conferidos ou fechados não são alterados.

## Ficha de conferência e anexos do caixa

- **Anexos do caixa**: fita da maquininha, foto da gaveta, comprovante de retirada etc. O responsável anexa enquanto o caixa está aberto; depois de conferido/fechado, só administrador.
- **Ficha de conferência (PDF)**: gerada sozinha ao tocar em **Imprimir e fechar caixa** e anexada ao caixa — loja, dia, Esperado/Em caixa/Saldo por forma, movimentação do dinheiro, observações, conferência iFood, lista de anexos, quem enviou/conferiu/fechou e campos de assinatura. O administrador pode gerar de novo. O PDF é feito no próprio app (`public/ficha.js`), sem serviço externo.
- Caixa fechado: só administrador altera, reabre ou apaga (regra no banco).

## Centros de custo × Saipos

A Saipos não tem centro de custo: o financeiro dela separa só por **loja** (escolhida no topo) e por **conta** (ex.: Cofre). No app:
- Enquanto a lista de centros estiver vazia, os centros de custo são **as lojas da Saipos**. Em Usuários › Centros de custo, "Usar as lojas da Saipos" preenche a lista com as lojas + "Administrativo / Central" para você ajustar.
- **Rateio entre centros**: uma despesa de várias lojas (contador, sistema, marketing) pode ser dividida em % — "Dividir igual" ou percentuais livres, somando 100%. O Painel distribui o valor pelos centros; a memória por fornecedor repete o rateio.

### Plano de categorias reorganizado
Partindo das "Categorias financeiras" da Saipos, o app usa 13 grupos (na ordem de uma DRE): Insumos e mercadorias · Pessoal · Entregas · Ocupação e utilidades · Sistemas e aplicativos · Taxas de venda e financeiras · Marketing e vendas · Manutenção e operação · Serviços profissionais · Impostos · Outras despesas · Investimentos (fora do resultado) · Movimentações (fora do resultado).
Correções: duplicados unidos (ANOTAI/Mensalidade Anotai, Ifood Comissão/TAXA IFOOD separados em comissão × taxas, Retirada Victor repetida, Motoboy/Motoboy Terceirizado), itens soltos agrupados (Bebidas, Caixa de Pizza, Descartáveis, Limpeza, Gráfico), Plano de Saúde movido para Pessoal, Imobilizado/Equipamentos/Reforma separados como investimento, Retiradas/Empréstimos/Fiado/Frente de caixa/Saldo inicial fora do resultado, nomes padronizados.
Despesas com categorias antigas são convertidas automaticamente (`CAT_MAPA`); a exportação traz "Categoria na Saipos" para lançar igual lá.
