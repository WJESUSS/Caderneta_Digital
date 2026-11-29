import type { Produto } from './businessRules';

export interface ItemCompraRascunho {
  id: string;
  produtoId?: string;
  nome: string;
  valorUnitarioCentavos: number;
  quantidade: number;
}

export interface ProdutoPreConfigurado {
  chave: string;
  nome: string;
  valorCentavosSugerido: number;
  categoria: string;
}

export const PRODUTOS_PRE_CONFIGURADOS: ProdutoPreConfigurado[] = [
  { chave: 'arroz_5kg', nome: 'Arroz 5kg', valorCentavosSugerido: 2890, categoria: 'Mercearia' },
  { chave: 'feijao_1kg', nome: 'Feijão Carioca 1kg', valorCentavosSugerido: 850, categoria: 'Mercearia' },
  { chave: 'acucar_1kg', nome: 'Açúcar Cristal 1kg', valorCentavosSugerido: 490, categoria: 'Mercearia' },
  { chave: 'cafe_250g', nome: 'Café 250g', valorCentavosSugerido: 1450, categoria: 'Mercearia' },
  { chave: 'oleo_900ml', nome: 'Óleo de Soja 900ml', valorCentavosSugerido: 790, categoria: 'Mercearia' },
  { chave: 'macarrao_500g', nome: 'Macarrão 500g', valorCentavosSugerido: 420, categoria: 'Mercearia' },
  { chave: 'farinha_1kg', nome: 'Farinha de Mandioca 1kg', valorCentavosSugerido: 750, categoria: 'Mercearia' },
  { chave: 'pao_frances', nome: 'Pão Francês (un.)', valorCentavosSugerido: 80, categoria: 'Padaria' },
  { chave: 'leite_1l', nome: 'Leite Integral 1L', valorCentavosSugerido: 580, categoria: 'Laticínios' },
  { chave: 'manteiga_200g', nome: 'Manteiga 200g', valorCentavosSugerido: 990, categoria: 'Laticínios' },
  { chave: 'ovos_duzia', nome: 'Ovos (dúzia)', valorCentavosSugerido: 1200, categoria: 'Frios e Ovos' },
  { chave: 'agua_15l', nome: 'Água Mineral 1,5L', valorCentavosSugerido: 350, categoria: 'Bebidas' },
  { chave: 'refri_2l', nome: 'Refrigerante 2L', valorCentavosSugerido: 950, categoria: 'Bebidas' },
  { chave: 'sabao_po_800g', nome: 'Sabão em Pó 800g', valorCentavosSugerido: 1190, categoria: 'Limpeza' },
];

export function normalizarTextoBusca(texto: string): string {
  return texto
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

export function filtrarProdutosPorNome(
  produtos: ReadonlyArray<Produto>,
  busca: string
): Produto[] {
  const termo = normalizarTextoBusca(busca);
  return produtos
    .filter((p) => p.ativo)
    .filter((p) => {
      if (!termo) return true;
      return normalizarTextoBusca(p.nome).includes(termo);
    })
    .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
}

export function calcularSubtotalItem(
  valorUnitarioCentavos: number,
  quantidade: number
): number {
  const valor = Number.isFinite(valorUnitarioCentavos)
    ? Math.max(0, Math.round(valorUnitarioCentavos))
    : 0;
  const qtd = Number.isFinite(quantidade)
    ? Math.max(1, Math.min(999, Math.round(quantidade)))
    : 1;
  return valor * qtd;
}

export function calcularTotalItensCompra(
  itens: ReadonlyArray<Pick<ItemCompraRascunho, 'valorUnitarioCentavos' | 'quantidade'>>
): number {
  let total = 0;
  for (const item of itens) {
    total += calcularSubtotalItem(item.valorUnitarioCentavos, item.quantidade);
  }
  return total;
}

export function formatarResumoItensCompra(
  itens: ReadonlyArray<Pick<ItemCompraRascunho, 'nome' | 'quantidade' | 'valorUnitarioCentavos'>>,
  maxLength: number = 240
): string {
  const partes: string[] = [];
  for (const item of itens) {
    const nomeLimpo = item.nome.trim();
    if (!nomeLimpo) continue;
    const qtd = Math.max(1, Math.min(999, Math.round(item.quantidade || 1)));
    partes.push(qtd > 1 ? `${qtd}x ${nomeLimpo}` : nomeLimpo);
  }
  const texto = partes.join(', ');
  if (texto.length <= maxLength) return texto;
  return `${texto.slice(0, Math.max(0, maxLength - 3)).trimEnd()}...`;
}

export function formatCentavosInput(centavos: number): string {
  if (!Number.isFinite(centavos) || centavos <= 0) return '';
  return (Math.round(centavos) / 100).toFixed(2).replace('.', ',');
}
