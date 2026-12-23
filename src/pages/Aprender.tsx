// Aprender: explicação em linguagem simples dos investimentos mais comuns, e onde acompanhar.
import { useState, type ReactNode } from "react";
import { useStore } from "../data/store.tsx";
import { Icon } from "../ui/icons.tsx";

interface Topic { id: string; icon: string; color: string; title: string; short: string; body: ReactNode }

const L = ({ href, children }: { href: string; children: ReactNode }) => <a href={href} target="_blank" rel="noopener noreferrer">{children}</a>;

const TOPICS: Topic[] = [
  {
    id: "cdi", icon: "Bank", color: "azul", title: "CDI e Selic", short: "A régua de quase toda a renda fixa",
    body: <>
      <p><b>Selic</b> é a taxa básica de juros do Brasil. O Copom, do Banco Central, decide o valor a cada 45 dias mais ou menos.</p>
      <p><b>CDI</b> é a taxa que os bancos usam para emprestar dinheiro entre si. Ela anda praticamente colada na Selic, um pouquinho abaixo.</p>
      <p>Quando um investimento diz <b>"100% do CDI"</b>, ele rende igual ao CDI. <b>110%</b> rende 10% a mais que o CDI; <b>115%</b>, 15% a mais. Se o CDI está em 14% ao ano, 110% do CDI dá cerca de 15,4% ao ano.</p>
      <p>O rendimento entra só em <b>dia útil</b> (fim de semana e feriado não rendem).</p>
    </>,
  },
  {
    id: "ipca", icon: "ShoppingCart", color: "salmao", title: "IPCA (inflação)", short: "Quanto os preços subiram",
    body: <>
      <p>O <b>IPCA</b> é a inflação oficial, medida pelo IBGE. Se o IPCA foi 5% em 12 meses, as coisas ficaram, em média, 5% mais caras.</p>
      <p>Por isso o que importa é o <b>ganho real</b>: render 12% com inflação de 5% é ganhar uns 7% de verdade. Render menos que a inflação é perder poder de compra, mesmo com o número subindo.</p>
    </>,
  },
  {
    id: "caixinha", icon: "PiggyBank", color: "menta", title: "Caixinhas do Nubank", short: "Renda fixa com resgate na hora",
    body: <>
      <p>As caixinhas são <b>RDB</b> (Recibo de Depósito Bancário): você empresta dinheiro ao banco e ele paga uma % do CDI.</p>
      <ul>
        <li><b>Proteção:</b> o FGC garante até R$ 250 mil por CPF por instituição se o banco quebrar.</li>
        <li><b>Resgate:</b> em geral na hora (liquidez diária).</li>
        <li><b>Imposto de renda</b> sobre o lucro, descontado no resgate: 22,5% até 180 dias, 20% até 360, 17,5% até 720 e 15% depois disso. Nos primeiros 30 dias também tem IOF.</li>
      </ul>
      <p>As condições de cada caixinha (como a % do CDI da Turbo) podem mudar: confira no app do banco.</p>
    </>,
  },
  {
    id: "prefixado", icon: "Scroll", color: "amarelo", title: "Tesouro Prefixado", short: "Taxa fixa, mas o preço oscila no caminho",
    body: <>
      <p>Você empresta para o governo e sabe a taxa no dia da compra (por exemplo, 13% ao ano). <b>Se ficar até o vencimento</b> (o seu é 2029), recebe exatamente o combinado.</p>
      <p>Até lá, o valor no app <b>sobe e desce todo dia</b>. Isso se chama marcação a mercado: quando os juros do país sobem, títulos antigos com taxa menor valem menos, e vice-versa. Por isso os seus R$ 146 mudam sem você fazer nada.</p>
      <p>Vender antes do vencimento pode dar lucro ou prejuízo, dependendo do momento. Tem o mesmo imposto regressivo das caixinhas.</p>
    </>,
  },
  {
    id: "ipcamais", icon: "GraduationCap", color: "lilas", title: "Tesouro IPCA+ e Educa+", short: "Inflação + um ganho fixo",
    body: <>
      <p>O <b>Tesouro IPCA+</b> rende a inflação <b>mais</b> uma taxa fixa (por exemplo, IPCA + 7% ao ano). Ou seja, protege o poder de compra e ainda ganha em cima.</p>
      <p>O <b>Educa+</b> é um IPCA+ feito para pagar estudos. Ele acumula até o ano do título e, a partir daí, paga <b>60 parcelas mensais</b> (5 anos) corrigidas pela inflação. No seu (2028), os pagamentos começam em 2028: confira as datas exatas no extrato do Tesouro.</p>
      <p>Também tem marcação a mercado: o valor no meio do caminho oscila.</p>
    </>,
  },
  {
    id: "bdr", icon: "ChartLineUp", color: "salmao", title: "Ações e BDRs", short: "Pedaços de empresas",
    body: <>
      <p>Uma <b>ação</b> é um pedaço de uma empresa. O preço muda todo dia com o que as pessoas acham que a empresa vale.</p>
      <p><b>BDR</b> é um recibo negociado na bolsa brasileira (B3) que representa ações de uma empresa de fora. Códigos que terminam em 34 (como AAPL34) normalmente são BDRs. O valor acompanha a ação lá fora <b>e o dólar</b>.</p>
      <p>Não tem garantia do FGC e pode cair bastante. Vale ver no app da corretora o que exatamente o papel representa.</p>
    </>,
  },
  {
    id: "cripto", icon: "CurrencyBtc", color: "laranja", title: "Bitcoin e cripto", short: "Pode subir muito e cair muito",
    body: <>
      <p>O Bitcoin não tem empresa, governo ou FGC por trás. O preço é só o que as pessoas pagam por ele, e por isso <b>quedas de 50% ou mais já aconteceram várias vezes</b>, assim como altas enormes.</p>
      <p>Princípios gerais que valem para qualquer investimento arriscado (não são uma recomendação para o seu caso):</p>
      <ul>
        <li>Colocar só o que você aguentaria ver cair pela metade sem afetar a vida.</li>
        <li>Decidir antes, com a cabeça fria, o que você faria numa queda forte, em vez de decidir no susto.</li>
        <li>Desconfiar de promessa de ganho garantido e de "dicas quentes".</li>
      </ul>
      <p>A aba <a href="#/mercado">Mercado</a> mostra o preço, a variação e o humor do mercado para você acompanhar.</p>
    </>,
  },
  {
    id: "reserva", icon: "Target", color: "verde", title: "Reserva de emergência", short: "O primeiro degrau",
    body: <>
      <p>É um dinheiro guardado para imprevistos (perder renda, conserto, saúde). A ideia comum é juntar de 3 a 6 meses dos seus gastos, num lugar com <b>resgate na hora e baixo risco</b>, como uma caixinha a 100% do CDI ou Tesouro Selic.</p>
      <p>Com a reserva pronta, dá para pensar em prazos mais longos sem precisar vender nada na hora errada.</p>
    </>,
  },
];

const SITES: [string, string, string][] = [
  ["Tesouro Direto", "https://www.tesourodireto.com.br", "preços e taxas dos títulos do dia"],
  ["Banco Central: Selic", "https://www.bcb.gov.br/controleinflacao/taxaselic", "decisões do Copom"],
  ["Boletim Focus", "https://www.bcb.gov.br/publicacoes/focus", "o que o mercado espera de juros e inflação"],
  ["IBGE: inflação", "https://www.ibge.gov.br/explica/inflacao.php", "IPCA explicado"],
  ["Calculadora do Cidadão", "https://www3.bcb.gov.br/CALCIDADAO/", "corrigir valores e simular"],
  ["Portal do Investidor (CVM)", "https://www.gov.br/investidor", "educação financeira oficial"],
  ["FGC", "https://www.fgc.org.br", "o que é garantido e até quanto"],
  ["B3", "https://www.b3.com.br", "a bolsa brasileira"],
  ["InfoMoney", "https://www.infomoney.com.br", "notícias de mercado"],
  ["Valor Investe", "https://valorinveste.globo.com", "notícias e guias"],
  ["Cointelegraph Brasil", "https://br.cointelegraph.com", "notícias de cripto"],
  ["Medo e Ganância (cripto)", "https://alternative.me/crypto/fear-and-greed-index/", "o termômetro da aba Mercado"],
];

const MINE: Record<string, string> = { caixinha: "caixinha", tesouro: "prefixado", acao: "bdr", cripto: "cripto" };

export default function Aprender() {
  const s = useStore();
  const [open, setOpen] = useState<string | null>("cdi");
  const mine = s.accounts.filter((a) => MINE[a.type] && !a.archived);

  return (
    <div className="stack">
      <h1 className="desk-only">Aprender</h1>
      <section className="card block c-amarelo">
        <h2>{mine.length ? "Os seus investimentos, explicados" : "Investimentos, explicados de um jeito simples"}</h2>
        <div className="chips" style={{ marginTop: 10 }}>
          {mine.map((a) => {
            const topic = a.name.toLowerCase().includes("educa") ? "ipcamais" : MINE[a.type];
            return <button key={a.id} className="chip" onClick={() => { setOpen(topic); document.getElementById(topic)?.scrollIntoView({ behavior: "smooth", block: "start" }); }}><Icon name={a.icon} size={15} /> {a.name}</button>;
          })}
        </div>
      </section>

      <div className="dash">
        <div className="s8 stack">
          {TOPICS.map((t) => (
            <section key={t.id} id={t.id} className="card">
              <button className="item" onClick={() => setOpen(open === t.id ? null : t.id)} aria-expanded={open === t.id} style={{ padding: 0 }}>
                <span className={`cat-dot lg c-${t.color}`}><Icon name={t.icon} size={22} /></span>
                <span className="name"><b style={{ fontFamily: "var(--head)", fontWeight: 400, fontSize: 17 }}>{t.title}</b><span>{t.short}</span></span>
                <Icon name={open === t.id ? "X" : "Plus"} size={18} />
              </button>
              {open === t.id && <div className="prose" style={{ marginTop: 12 }}>{t.body}</div>}
            </section>
          ))}
        </div>
        <section className="card s4">
          <h2 style={{ marginBottom: 8 }}>Para acompanhar</h2>
          <ul className="list">
            {SITES.map(([name, href, desc]) => (
              <li key={href}><L href={href}><span className="item" style={{ textDecoration: "none" }}><span className="name"><b>{name}</b><span>{desc}</span></span><Icon name="ArrowUpRight" size={16} /></span></L></li>
            ))}
          </ul>
        </section>
      </div>
      <p className="muted tiny">Conteúdo educativo e geral. Não é recomendação de investimento para o seu caso.</p>
    </div>
  );
}
