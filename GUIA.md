# FuelFlow v2 — Guia de instalação

App de gestão da Estação de Serviço Quelimane: turnos e leituras das bombas, lançamentos a crédito, pagamentos, faturas, tanques e stock.

- **Admin** (computador): painel, turnos, clientes e extratos, faturas, stock, relatórios, configuração.
- **Operador** (telemóvel): abre o turno com os contadores herdados do fecho anterior, regista lançamentos a crédito e outras vendas, e fecha o turno com os valores entregues.

---

## 1. Base de dados (Supabase)

O FuelFlow v2 usa o **mesmo projecto Supabase** do app antigo (`xsvdgggdgiibqcfaozzs`), mas guarda tudo num schema separado chamado `fuelflow`. As tabelas e os dados do app antigo (schema `public`) não são tocados.

1. No Supabase, abre **SQL Editor → New query**, cola o conteúdo de `supabase/schema.sql` e clica **Run**. Deve terminar com "Success".
   Depois corre, também no SQL Editor e por esta ordem, os ficheiros da pasta `supabase/migrations/` (`002_lados.sql`, `004_tanques_activos.sql`, `005_fotos_requisicao.sql`, `006_preparar_lado_resumos.sql`, `007_go_fuel.sql`, `008_areas_servicos.sql`, `009_areas_no_login.sql`, `010_subgerente_recepcoes.sql`, `011_area_oleos.sql`, `012_clientes_pre_pagos.sql`, `013_datas_hora_mocambique.sql`, `014_mudanca_preco_turno.sql`, `015_vareta_no_fecho.sql`, `016_leitura_manual.sql`, `017_preco_compra_produto.sql`, `018_area_gas.sql`, `019_apagar_turno.sql`, e `003_bombas_quelimane.sql` se quiseres as 6 bombas da Estação de Quelimane já criadas).
2. Vai a **Project Settings → Data API → Exposed schemas**, acrescenta `fuelflow` e clica **Save**.
3. **Conta de admin.** O teu email já tem conta no Supabase por causa do app antigo. Abre `supabase/admin.sql`, troca `MUDA_ESTA_SENHA` pela senha que queres, cola no SQL Editor e clica **Run**. Entras no app com `vassim` (ou o email) e essa senha.
4. Em **Authentication → Sign In / Providers**, **"Allow new users to sign up"** tem de estar ligado (é assim que o admin cria operadores). A confirmação por email pode ficar ligada: o app confirma sozinho as contas dos operadores.

> A chave `service_role` nunca é usada pelo app. Não a coloques no Vercel.

## 2. Publicar (Vercel)

1. No projecto do Vercel, vai a **Settings → Environment Variables** e cria:
   - `VITE_SUPABASE_URL` = o Project URL
   - `VITE_SUPABASE_ANON_KEY` = a chave anon public

   Como é o mesmo projecto Supabase, estas variáveis já existem no Vercel do app antigo e não precisam de mudar.
2. Faz **Redeploy**.

Para testar no teu computador: copia `.env.example` para `.env`, preenche, e corre `npm install` e `npm run dev`.

## 3. Primeiro arranque

1. Abre o app e entra com a conta de admin do passo 1.3.
2. Em **Configuração**:
   - **Empresa**: NUIT, contacto e dados bancários (aparecem nas faturas e extratos).
   - **Produtos e preços**: põe os preços da Gasolina e do Gasóleo e acrescenta lubrificantes, se venderes.
3. Em **Tanques e stock → Preparar Lado A / Lado B**: numa só folha, o nível de cada tanque (vareta), qual está a trabalhar e os contadores das mangueiras.
   Para registar tanques novos: **Tanques e stock → Novo tanque**: um por tanque, com o lado, a capacidade e o nível medido hoje. O primeiro tanque de cada produto num lado fica logo a trabalhar; os outros ficam parados até haver uma troca.
4. Em **Configuração → Bombas e mangueiras**: carrega em **Acertar contadores** em cada lado e escreve o número que cada bomba mostra agora.
5. Em **Configuração → Utilizadores → Novo operador**: nome, nome de utilizador e senha. O operador entra no telemóvel com esse nome de utilizador.
6. Em **Clientes → Novo cliente**: as empresas que abastecem a crédito, com o limite de crédito.

## Como funciona

**Apagar um turno**: no detalhe do turno, o admin carrega em Apagar turno (para turnos abertos por engano ou de teste). Apaga também o que o turno tem (leituras, crédito, valores, vendas, botijas). Se o turno já estava fechado, o stock dos tanques e os contadores voltam ao que eram. Não apaga turnos com trocas de tanque, com crédito já num resumo de consumo, ou com turnos depois dele nas mesmas mangueiras.

**Área Gás (botijas)**: cada tamanho de botija é um produto do tipo Gás, com preço da recarga (troca), preço da botija vazia (vasilhame) e preço de compra de vazia; o preço de compra da recarga ao fornecedor só o admin vê. O caixa da loja pode ter a Loja e o Gás abertos ao mesmo tempo (botões no topo do telemóvel) e cada área tem o seu fecho. No Gás regista trocas, cheias novas (recarga + vasilhame), vazias vendidas e vazias compradas (pagas com dinheiro da caixa). No fecho conta as cheias e as vazias sem ver o sistema; as diferenças aparecem no Painel e em Tanques e stock › Botijas de gás. As entradas do fornecedor (troca: entram cheias e saem vazias; ou botijas novas) são registadas pelo subgerente em Recepção › Gás ou pelo admin; o admin também faz ajustes de stock.

**Mapa mensal para as Finanças**: Relatórios › Mapa mensal para as Finanças. Escolhe o mês e carrega em Imprimir mapa (A4 deitado, uma página): uma linha por dia com diesel e gasolina (litros e valor), recauchutagem, lavagem, óleos, loja e total, e o total do mês de cada área. Também em CSV.

**Compras e margem do combustível**: o preço de compra define-se no produto (Configuração › Produtos e preços, só o admin). Cada recepção é uma compra e guarda sozinha o preço em vigor; o subgerente regista só o nº da factura da Petromoc, os litros e a vareta. Relatórios › Compras e margem do combustível mostra o custo médio, o custo das vendas e a margem bruta por produto.

**Leitura manual e electrónica**: o electrónico conta as vendas; o manual é pedido no fecho e na troca de tanque. Se os litros diferirem mais que a tolerância (Configuração › Empresa, 2 L), aparece um aviso no painel. Os contadores manuais acertam-se em Preparar lado ou em Mangueiras › Acertar contadores.

**Vareta no fecho**: nos lados das bombas o caixa mede os tanques ao fechar (obrigatório para os tanques a trabalhar) sem ver o nível do sistema. O admin vê a diferença no turno, a tendência de 7 e 30 dias em Tanques e stock › Medições e um aviso no painel quando passa a tolerância (Configuração › Empresa, 50 L por defeito).

**Mudança de preço com turnos abertos**: em Produtos e preços, ao mudar o preço de um combustível com turnos abertos, a app pede o contador de cada mangueira nesse momento; os litros até aí contam ao preço antigo e os seguintes ao novo.

**Cópia de segurança**: Configuração › Cópia de segurança descarrega todos os dados em Excel. Faz uma por semana.

**Clientes pré-pagos e pós-pagos**: no cliente escolhe o tipo. Pós-pago abastece e paga depois (com limite opcional). Pré-pago regista primeiro um carregamento e só abastece até ao saldo; o operador vê o saldo e o sistema recusa o que passar.

**Área Óleos**: vende os produtos do tipo Lubrificante (Configuração › Produtos e preços) por quantidade, com turno e fecho próprios.

**Subgerente e recepções**: em Configuração › Utilizadores escolhe a função Subgerente. O subgerente entra no login dos operadores em "Recepção de combustível" e regista cada descarga com a guia e a vareta antes e depois; o sistema mostra se faltam litros.

**Login por área**: o operador escolhe primeiro a área (o telemóvel lembra a última) e depois entra; o admin usa o link Administração.

**Áreas**: Lado A, Lado B e Posto AMAD (bombas), Loja, Lavagem e Recauchutagem. Cada área tem o seu turno e fecho de caixa, e cada operador só entra nas áreas autorizadas em Configuração → Utilizadores. Na Loja regista-se o total vendido; na Lavagem e Recauchutagem cada serviço (matrícula, tipo, quem fez, valor), com os preços em Configuração → Áreas e serviços.

**Lados**: a estação tem dois lados (Lado A: bombas 1–4, Lado B: bombas 5–6), cada um com os seus tanques e o seu fecho. Só pode haver um turno aberto por lado.

**Tanques e trocas**: em cada lado trabalha um tanque de cada produto de cada vez. Quando o tanque chega ao lastro (~200 L), o operador carrega em **Trocar tanque** no turno, escreve os contadores das mangueiras desse produto e a sobra medida na vareta, e escolhe o tanque que entra. Os litros do turno são divididos entre os dois tanques pelos contadores da troca.

**Perdas**: cada tanque tem ciclos (de quando é ligado até à troca). Em **Tanques e stock → Ciclos e perdas**: perda = nível ao ligar + recepções − litros tirados pelas bombas − sobra medida.

**Turno**: o operador escolhe o lado e o turno abre com todas as mangueiras activas desse lado. As leituras iniciais são as finais do turno anterior e não podem ser alteradas. No fecho escreve as leituras finais e os valores entregues (numerário, M-Pesa, e-Mola, POS e despesas). O app calcula:

> A entregar = vendas nas bombas + outras vendas − lançamentos a crédito de combustível
> Diferença = entregue − a entregar

Ao fechar, os contadores das mangueiras e o stock dos tanques são actualizados. O admin **valida** o turno ou **reabre-o** para corrigir. Só pode reabrir o último turno de cada mangueira.

**Crédito**: cada lançamento fica no extrato do cliente, com a **foto da requisição** (o operador tira-a com o telemóvel ao registar, ou junta-a depois na lista do turno). Em Lançamentos, "Só sem foto" mostra os que ainda não têm foto. Os pagamentos baixam o saldo. **Emitir resumo de consumo** junta os lançamentos de um período (numeração `RC 2027/0001`…). O resumo **não é uma fatura fiscal**: a fatura oficial é emitida no software certificado pela AT, e o resumo vai em anexo. Extratos e faturas imprimem-se ou guardam-se em PDF com o botão Imprimir.

**Stock**: o nível desce com cada turno fechado e sobe com cada recepção. As **medições** (vareta) mostram a diferença entre o tanque e o sistema e podem corrigir o nível.

**Senhas**: o admin define a senha de qualquer operador em Configuração → Utilizadores. Se o admin perder a própria senha, corre no SQL Editor do Supabase:

```sql
update auth.users
set encrypted_password = extensions.crypt('NOVA_SENHA', extensions.gen_salt('bf'))
where email = 'o-teu-email@gmail.com';
```

## Segurança

- Os operadores só vêem os seus turnos e só alteram o turno que têm aberto.
- O preço dos lançamentos do operador é sempre o preço actual do produto; só o admin o pode mudar.
- Novas contas criadas fora do app ficam inactivas até o admin as activar.

## Ficheiros

- `supabase/schema.sql`: base de dados completa (tabelas, regras de acesso, funções de turno e fatura).
- `supabase/test/`: testes locais do schema. **Não** correr `mock_supabase.sql` no Supabase real.
- `src/admin/`: ecrãs do administrador.
- `src/operator/`: app do operador.
