// O que todo começo tem: categorias e algumas regras genéricas. Ids fixos "seed_*": semear duas vezes não duplica nada.
// IMPORTANTE: nada pessoal aqui (este código vai para um repositório público e para o site).
// Os valores do Vini ficam em C:\Financas-segredos\grana-inicio.json e entram pelo app em Ajustes > Seus dados.
import type { Category, Rule } from "../domain/types.ts";
import type { Col, Row } from "./repo.ts";

const cat = (id: string, name: string, icon: string, color: string, kind: Category["kind"] = "despesa"): Category =>
  ({ id: `seed_cat_${id}`, name, icon, color, kind, limit: null, order: 0 });

export const CATEGORIES: Category[] = [
  cat("alimentacao", "Alimentação", "ForkKnife", "salmao"),
  cat("delivery", "Delivery", "Moped", "laranja"),
  cat("mercado", "Mercado", "ShoppingCart", "menta"),
  cat("transporte", "Transporte", "Bus", "amarelo"),
  cat("uber", "Uber e táxi", "Car", "azul"),
  cat("bares", "Bares e saídas", "BeerStein", "lilas"),
  cat("lazer", "Lazer", "Popcorn", "rosa"),
  cat("roupas", "Roupas", "TShirt", "areia"),
  cat("moradia", "Moradia", "House", "areia"),
  cat("energia", "Energia", "Lightning", "amarelo"),
  cat("agua", "Água", "Drop", "azul"),
  cat("internet", "Internet e celular", "WifiHigh", "lilas"),
  cat("assinaturas", "Assinaturas", "Television", "roxo"),
  cat("saude", "Saúde", "FirstAidKit", "menta"),
  cat("educacao", "Educação", "GraduationCap", "azul"),
  cat("presentes", "Presentes", "Gift", "rosa"),
  cat("taxas", "Taxas e juros", "Receipt", "cinza"),
  cat("outros", "Outros gastos", "DotsThreeCircle", "cinza"),
  cat("salario", "Salário", "Briefcase", "verde", "receita"),
  cat("pix", "Pix recebido", "ArrowDownLeft", "menta", "receita"),
  cat("outras_receitas", "Outras receitas", "PlusCircle", "verde", "receita"),
].map((c, i) => ({ ...c, order: i }));

const C = (id: string) => `seed_cat_${id}`;

const rule = (id: string, pattern: string, name: string, c: string): Rule =>
  ({ id: `seed_rule_${id}`, pattern, amount: null, name, categoryId: C(c) });

export const RULES: Rule[] = [
  rule("ifood", "IFOOD", "iFood", "delivery"),
  rule("uber", "UBER", "Uber", "uber"),
  rule("99", "99APP", "99", "uber"),
  rule("netflix", "NETFLIX", "Netflix", "assinaturas"),
  rule("spotify", "SPOTIFY", "Spotify", "assinaturas"),
];

export function seedRows(): Partial<Record<Col, Row[]>> {
  const r = <T extends { id: string }>(xs: T[]) => xs as unknown as Row[];
  return { categories: r(CATEGORIES), rules: r(RULES) };
}
