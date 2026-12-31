# Grana

Finanças pessoais iguais no celular (Android, instalado como app) e no computador. Funciona offline e sincroniza sozinho.

- **Cartão:** fatura fecha dia 7 e vence dia 14 (compra do dia 7 em diante vai para a próxima). Parcelas da fatura ("Parcela 2/5") viram parcelas futuras. Pagar a fatura sai da conta, com o valor que você escolher (parcial também). O gasto conta no mês do vencimento, nas categorias de verdade.
- **Jeito de usar** (Ajustes › Geral): *caseiro* mostra o essencial; *avançado* separa o dinheiro por banco e abre as tabelas de compras e vendas.
- **Só no teclado:** `L` abre Lançar, `C` abre compra ou venda, letras depois do valor já vão para o nome, setas trocam a opção e `Enter` salva em qualquer campo. O valor aceita conta (`50+12,90`, `30x2`).
- **Importar extrato** do Nubank (.csv/.ofx) ou de qualquer banco (.ofx): o app descobre se é fatura ou conta, não duplica, e pergunta a categoria do que não conhece. "Lembrar" vira regra.
- **Exportar despesas** por categoria (Lançamentos, Cartão ou Mais): escolha os meses e as contas, cartão também, e leve em texto (corrido, com cada gasto, ou em lista, só com os totais), planilha (.xlsx) ou PDF. Aqui o cartão conta no mês em que você comprou, não no da fatura. Em Moradia, condomínio e luz saem separados. O arquivo é montado no próprio aparelho.
- **Contas a pagar:** as fixas aparecem todo dia 1; marcar lança o gasto. Débito automático o robô lança no vencimento, se tiver saldo.
- **Investimentos:** caixinhas rendem o CDI todo dia útil (robô), Tesouro com "atualizar valor". Criptos, ações, fundos da bolsa e fundos de investimento (pelo CNPJ) têm cada compra, venda e dividendo lançados: o app calcula preço médio, lucro do que você tem e lucro já realizado. Cripto fica ao vivo; ações e fundos seguem o robô. Dá para colar uma planilha inteira e baixar tudo de volta.
- **Avisos dos bancos:** Ajustes › Geral › *Notificações do celular* monta a macro do MacroDroid pronta para importar. Cada aviso cai na conta do banco de onde veio; o que der dúvida fica em Importar.
- **Mercado** (só informação, não é recomendação), **Planejamento** (gráficos, limites por categoria com aviso em 80% e 100%) e **Aprender**.

## Onde ficam os seus dados

| O quê | Onde | Quem vê |
|---|---|---|
| Lançamentos, contas, saldos | Firestore (Google), `users/<UID da pessoa>` | só a própria pessoa: as regras do banco bloqueiam o resto |
| Valores iniciais | `C:\Financas-segredos\grana-inicio.json` | só nesta máquina. Importe uma vez em Ajustes › Geral |
| Senha do carteiro, chave do robô | `C:\Financas-segredos\` e Secrets do GitHub | ninguém mais |
| Código do site | GitHub (público) | todo mundo, mas **sem nenhum dado seu** |

O repositório é público porque o GitHub Pages grátis exige isso. Por isso nada pessoal vai para ele: o `.gitignore` bloqueia `docs/superpowers/`, `design/` e backups, e o código só tem exemplos inventados. A configuração do Firebase que fica no código (`src/data/firebase-config.ts`) é pública por natureza. A proteção vem das regras do banco (`firebase/firestore.rules`).

## Rodar no computador

Duplo clique em `Iniciar.cmd` (abre http://127.0.0.1:5173). Sem Firebase configurado, roda em **modo demonstração**: os dados ficam só naquele navegador.

```
deno task test     # 153 testes
deno task build    # monta o site em dist/
deno task icons    # refaz os ícones
```

## Configuração (uma vez só)

1. **Firebase** (console.firebase.google.com): criar o projeto (sem Analytics).
   - *Firestore Database* › criar em modo produção, local `southamerica-east1` (São Paulo).
   - *Authentication* › ativar **Google** e **E-mail/senha**. Em *Configurações* › *Domínios autorizados*, `grana-bdd9a.web.app` já vem liberado. Em *Ações do usuário*, desligar *Ativar criação* e *Ativar exclusão* (feito em 16/12/2026: ninguém novo cria conta).
   - *Configurações do projeto* › *Seus apps* › Web: copiar a configuração para `src/data/firebase-config.ts`.
   - *Cloud Messaging* › *Certificados push da Web* › gerar par de chaves: copiar para `vapidKey` no mesmo arquivo.
2. **Seu UID:** abra o app, entre com o Google, vá em Ajustes › Geral e copie o UID. Ali mesmo use **Importar arquivo** com `C:\Financas-segredos\grana-inicio.json`.
3. **Carteiro** (para a tarefa do Gmail): em *Authentication* › *Adicionar usuário*, crie um e-mail qualquer (ex.: `carteiro@grana.invalid`) com senha forte. Copie o UID dele. Crie `C:\Financas-segredos\carteiro.json`:
   ```json
   { "apiKey": "...", "projectId": "...", "ownerUid": "<seu UID>", "email": "carteiro@grana.invalid", "password": "..." }
   ```
4. **Regras:** cole `firebase/firestore.rules` em *Firestore* › *Regras*, troque os dois UIDs e os e-mails dos convidados (em minúsculas) e publique. **Não** salve UIDs nem e-mails no repositório.
5. **Chave da API (opcional, recomendado):** no Google Cloud Console › *Credenciais*, restrinja a chave do navegador aos sites `https://grana-bdd9a.web.app/*` e `https://grana-bdd9a.firebaseapp.com/*` (feito em 16/12/2026; `https://vivicius.github.io/*` fica só durante a mudança de endereço).
6. **GitHub:** repositório `vivicius/grana` público, com Pages ligado em *Settings* › *Pages* › *GitHub Actions*. Em *Settings* › *Secrets and variables* › *Actions*:
   - `OWNER_UID`: seu UID.
   - **Não há chave do Google guardada no GitHub.** O robô entra pela *federação de identidade*: a cada execução o
     Actions prova ao Google que é o repositório `vivicius/grana` (branch `main`) e recebe 15 min de acesso da conta
     `grana-robo`, que só tem os papéis *Usuário do Cloud Datastore* e *Administrador da API Firebase Cloud Messaging*.
     Configuração (Cloud Shell): pool `github`, provedor `grana` com condição no id do repositório e do dono, e o papel
     *Workload Identity User* da `grana-robo` liberado só para `attribute.repository/vivicius/grana`.
   - `BRAPI_TOKEN` (opcional): chave grátis de brapi.dev, para cotações de BDRs que o Yahoo não tem. Sem ela, atualize o valor à mão.
7. **Celular:** abra `https://grana-bdd9a.web.app` no Chrome do Android › menu › *Instalar app*. Depois Ajustes › Geral › *Ligar notificações neste aparelho*.

## Robô (GitHub Actions, `.github/workflows/robo.yml`)

O robô passa por todas as pessoas que usam o app, uma por vez: se der erro em uma, as outras seguem. Cada uma recebe só as cotações do que tem.

- **A cada 30 min:** Bitcoin e as outras criptos (CoinGecko), ações (Yahoo), cotas de fundos (CVM, a cada 12 h), dólar, CDI, Selic, IPCA (Banco Central), medo e ganância, cotações e manchetes. Avisa se o Bitcoin mexer mais que o limite escolhido.
- **23:40:** rendimento do CDI nas caixinhas (repõe até 10 dias se o GitHub pular algum), débito automático (ou aviso de saldo baixo), variação do Bitcoin e das ações, lembrete de conta que vence amanhã (ou hoje, se a rodada atrasou), limite de categoria.
- **Notificações do celular:** de 5 em 5 min no papel (o GitHub atrasa ou pula muito) e **na hora**, quando o MacroDroid chama o robô logo depois de mandar a notificação: `POST https://api.github.com/repos/vivicius/grana/actions/workflows/robo.yml/dispatches` com o corpo `{"ref":"main","inputs":{"job":"celular"}}` (resposta 204 = ok). A chave fica só no MacroDroid: token *fine-grained* do GitHub só deste repositório e só com *Actions: Read and write*. Ela só consegue mandar o robô rodar: não lê nem muda o código e não chega no Firebase. O GitHub avisa por e-mail antes de ela vencer; aí é gerar outra igual e trocar no MacroDroid.
- Para testar sem gravar nada: *Actions* › *Robô* › *Run workflow* › marque "Só mostrar".
- O GitHub desliga agendamentos de repositório parado há 60 dias. Se o painel parar, entre em *Actions* e reative.

## Mais gente usando

1. Ponha o e-mail Google da pessoa em `convidados()` nas regras preenchidas (`C:\Financas-segredos\firestore.rules`) e publique.
2. Em *Authentication* › *Configurações* › *Ações do usuário*, ligue *Ativar criação* só enquanto a pessoa entra pela primeira vez. Depois desligue.
3. A pessoa abre o app, entra com o Google e responde às três perguntas da primeira tela.

Cada pessoa só vê o que é dela, inclusive o dono. As partes que dependem do Gmail e do Claude só aparecem para o dono. Para tirar alguém, apague o e-mail da lista e publique de novo.

## Tarefa do Claude (Gmail, todo dia 3 às 9h)

Tarefa agendada no app do Claude: **Grana: contas e extratos do Gmail**. Ela segue `claude-task/PROMPT.md`: lê boletos e extratos do Nubank e entrega na caixa de entrada do app como "carteiro", que só pode criar itens ali. Você confere em *Contas a pagar* (boletos) e *Importar* (extratos). Roda com o app do Claude aberto. Se estiver fechado, roda quando abrir.

## Estrutura

- `src/domain/`: regras de dinheiro, sem tela (cartão, parcelas, saldos, contas, rendimentos, importação). Tudo testado em `tests/`.
- `src/data/`: Firestore com sincronização por diferença (só baixa o que mudou), modo local, backup.
- `src/ui/`, `src/pages/`: telas (estilo Zine, claro e escuro, ícones Phosphor).
- `robot/`: o robô do GitHub. `claude-task/`: a entrega do Gmail. `firebase/`: regras do banco.

## Endereço próprio (Firebase Hosting)

Desde 16/12/2026 o Grana mora em **https://grana-bdd9a.web.app**: endereço só dele (antes dividia `vivicius.github.io` com outros sites) e com cabeçalhos de segurança que o GitHub Pages não permite (não abre dentro de outro site, política de conteúdo no servidor).

- Cada `git push` publica nos dois lugares (`.github/workflows/pages.yml`). O Hosting é publicado por `deploy/hosting.ts`, com o mesmo acesso sem chave do robô (conta `grana-robo`, papel *Administrador do Firebase Hosting*). Liga e desliga pela variável do repositório `FIREBASE_HOSTING` = `on`.
- A cópia antiga (`vivicius.github.io/grana`) mostra um aviso com "Já mudei: apagar daqui", que apaga deste aparelho tudo o que o Grana guardava no endereço antigo.
