// Tipos do Grana 2. Dinheiro sempre em CENTAVOS inteiros; datas "AAAA-MM-DD"; meses "AAAA-MM".

export type AccountType = "conta" | "carteira" | "cartao" | "caixinha" | "tesouro" | "acao" | "fundo" | "cripto";

/** Uma compra ou venda de cripto, ação, FII ou fundo. */
export interface Trade {
  id: string;
  side: "compra" | "venda" | "rendimento" | "ganho"; // rendimento = dividendo/aluguel em dinheiro; ganho = recebeu unidades (staking, bônus)
  date: string;
  qty: number; // unidades (0 no rendimento)
  total: number; // centavos de real: quanto pagou ou recebeu, sem a taxa
  fee?: number; // centavos: taxa ou corretagem
  usd?: number; // quando pagou em dólar: total em US$
  rate?: number; // e a cotação do dólar usada
  note?: string;
  transferId?: string; // o dinheiro saiu de (ou voltou para) uma conta daqui
  txId?: string; // rendimento lançado como entrada numa conta
  base?: number; // só na posição que já existia: o valor que ela tinha no saldo (mantém o histórico)
}

export interface Account {
  id: string;
  name: string;
  type: AccountType;
  icon: string; // chave de ícone (src/ui/icons.tsx)
  color: string; // chave de cor ("amarelo", "azul"...)
  initial: number; // saldo/valor na data inicial, em centavos
  initialDate: string;
  order: number;
  archived?: boolean;
  bank?: string; // de que banco ou corretora é (id de src/domain/banks.ts, ou um nome digitado)
  // cartão
  closingDay?: number;
  dueDay?: number;
  limit?: number | null;
  // caixinha
  cdiPct?: number; // 110 = 110% do CDI
  goal?: number | null;
  // ação / cripto / fundo / tesouro
  trades?: Trade[]; // compras e vendas, uma por uma: a quantidade e o preço médio saem daqui
  ticker?: string; // BTC, PETR4... no fundo é o CNPJ (só números)
  qty?: number | null; // quantas unidades tem hoje
  bond?: string;
  invested?: number | null; // quanto você colocou ao todo até a data inicial (para o lucro de verdade); sem ele, conta desde o começo do app
}

export type TxKind = "despesa" | "receita" | "transferencia" | "rendimento" | "ajuste";
export type TxStatus = "ok" | "previsto";
export type TxSource = "manual" | "atalho" | "importacao" | "conta" | "robo" | "claude" | "inicial" | "notificacao";

export interface Tx {
  id: string;
  date: string;
  amount: number; // centavos, com sinal do ponto de vista da conta (negativo = saiu)
  accountId: string;
  kind: TxKind;
  categoryId: string | null;
  description: string; // como veio do banco (ou digitado)
  name: string; // nome limpo
  status: TxStatus;
  source: TxSource;
  transferId?: string; // as duas pontas de uma transferência compartilham isso
  peerAccountId?: string;
  invoiceMonth?: string; // pagamento de fatura: qual fatura (mês de vencimento) está sendo paga
  installment?: { group: string; n: number; total: number };
  billInstanceId?: string;
  note?: string;
  createdAt: number;
}

export interface Category {
  id: string;
  name: string;
  icon: string;
  color: string;
  kind: "despesa" | "receita";
  limit: number | null; // limite mensal em centavos
  order: number;
}

export interface Bill {
  id: string;
  name: string;
  amount: number | null; // null = valor variável
  dueDay: number;
  accountId: string; // de onde sai (conta ou cartão)
  categoryId: string | null;
  autoDebit: boolean;
  active: boolean;
  icon: string;
  aliases?: string[]; // quem cobra, como o banco escreve (aprendido quando você escolhe a conta de um boleto)
}

export interface BillInstance {
  id: string; // `${billId}_${month}` ou `avulsa_${uuid}`
  billId: string | null;
  month: string;
  name?: string; // avulsa
  amount?: number | null; // valor do mês (sobrepõe o da conta fixa)
  dueDate?: string;
  accountId?: string;
  categoryId?: string | null;
  paid?: boolean;
  txId?: string;
  paidBy?: "pai" | "fora" | null; // pago sem sair do seu saldo: pelo pai, ou antes/por outro lugar (sem lançamento)
  barcode?: string;
  pix?: string;
  codeFrom?: string; // e-mail de quem mandou o código de pagamento acima
  source?: "claude" | "manual" | "celular";
  boletoAt?: string; // dia em que o boleto chegou (para reconhecer o mesmo boleto vindo por outro caminho)
  dueReal?: boolean; // vencimento lido do boleto, não o dia padrão da conta
  autoDebitFailed?: boolean;
}

export interface Rule {
  id: string;
  pattern: string;
  amount: number | null;
  name: string;
  categoryId: string | null;
}

export interface Shortcut {
  id: string;
  label: string;
  icon: string;
  color: string;
  amount: number | null; // null = pergunta o valor
  accountId: string;
  categoryId: string | null;
  order: number;
}

export interface InboxItem {
  id: string;
  type: "boleto" | "extrato" | "notificacao";
  createdAt: number; // na notificação: a hora em que chegou no servidor
  // notificação do celular (MacroDroid)
  title?: string;
  text?: string;
  chave?: string;
  app?: string; // de qual aplicativo veio (diz o banco)
  // boleto
  payee?: string;
  amount?: number | null;
  dueDate?: string | null;
  barcode?: string | null;
  pix?: string | null;
  // extrato
  fileName?: string;
  content?: string;
  // origem
  emailSubject?: string;
  emailDate?: string;
}

export interface NewsItem {
  title: string;
  link: string;
  source: string;
  date: string;
  topic: "cripto" | "mercado";
}

export interface Market {
  updatedAt: number;
  usdbrl?: number;
  btc?: { usd: number; brl: number; ch24: number; ch7d?: number; ch30d?: number };
  cdi?: { date: string; dailyPct: number; annualPct: number };
  selic?: number;
  ipca12m?: number;
  fng?: { value: number; label: string };
  coins?: Record<string, { usd: number; brl: number; ch24: number; at: number }>; // as outras criptos que a pessoa tem
  quotes?: Record<string, { price: number; ch: number; at: number; date?: string }>; // ações, FIIs, ETFs (código) e fundos (CNPJ)
  news?: NewsItem[];
}

/** Limite do dia: quanto pode gastar e desde quando conta (null = o dia todo). */
export interface DayLimit {
  cents: number;
  from: number | null; // ms: só conta o que foi gasto depois de ligar o limite
}

export interface Settings {
  mode?: "caseiro" | "avancado"; // caseiro = o essencial; avançado = bancos separados, tabela de compras e todos os detalhes
  gmail?: boolean; // tem a tarefa do Claude que lê boletos e extratos no Gmail (o robô liga só para o dono)
  theme: "auto" | "light" | "dark";
  fcmTokens?: string[]; // aparelhos que recebem notificação
  notify?: {
    bills: boolean; // conta vencendo amanhã/hoje, débito automático sem saldo
    limits: boolean; // categoria em 80% e 100% do limite
    btcMovePct: number | null; // avisa se o Bitcoin variar mais que isso em 24h
  };
  notified?: Record<string, number>; // o robô marca o que já avisou (não repete)
  seededAt?: number;
  notifKey?: string;
  dayLimits?: Record<string, number | DayLimit>; // limite do dia (data -> limite), em Mais › Limite do dia; número = formato antigo (o dia todo)
  homeShortcuts?: boolean; // mostra "Lançar rápido" no Início (Ajustes › Atalhos) // chave do celular: deixa o MacroDroid pôr notificações na caixa de entrada (e nada mais)
}
