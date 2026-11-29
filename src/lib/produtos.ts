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
  { chave: 'sal_1kg', nome: 'Sal Refinado 1kg', valorCentavosSugerido: 280, categoria: 'Mercearia' },
  { chave: 'farinha_trigo_1kg', nome: 'Farinha de Trigo 1kg', valorCentavosSugerido: 590, categoria: 'Mercearia' },
  { chave: 'fuba_500g', nome: 'Fubá Mimoso 500g', valorCentavosSugerido: 390, categoria: 'Mercearia' },
  { chave: 'molho_tomate_340g', nome: 'Molho de Tomate 340g', valorCentavosSugerido: 320, categoria: 'Mercearia' },
  { chave: 'extrato_tomate_300g', nome: 'Extrato de Tomate 300g', valorCentavosSugerido: 480, categoria: 'Mercearia' },
  { chave: 'milho_verde_lata', nome: 'Milho Verde Lata 170g', valorCentavosSugerido: 450, categoria: 'Mercearia' },
  { chave: 'sardinha_lata', nome: 'Sardinha em Lata 125g', valorCentavosSugerido: 650, categoria: 'Mercearia' },
  { chave: 'vinagre_750ml', nome: 'Vinagre 750ml', valorCentavosSugerido: 380, categoria: 'Mercearia' },
  { chave: 'biscoito_cream_cracker', nome: 'Biscoito Cream Cracker 350g', valorCentavosSugerido: 550, categoria: 'Mercearia' },
  { chave: 'biscoito_recheado', nome: 'Biscoito Recheado 130g', valorCentavosSugerido: 320, categoria: 'Mercearia' },
  { chave: 'pao_forma', nome: 'Pão de Forma 450g', valorCentavosSugerido: 890, categoria: 'Padaria' },
  { chave: 'achocolatado_400g', nome: 'Achocolatado em Pó 400g', valorCentavosSugerido: 990, categoria: 'Padaria' },
  { chave: 'leite_po_400g', nome: 'Leite em Pó 400g', valorCentavosSugerido: 1790, categoria: 'Laticínios' },
  { chave: 'leite_condensado_395g', nome: 'Leite Condensado 395g', valorCentavosSugerido: 690, categoria: 'Laticínios' },
  { chave: 'creme_leite_200g', nome: 'Creme de Leite 200g', valorCentavosSugerido: 390, categoria: 'Laticínios' },
  { chave: 'margarina_500g', nome: 'Margarina 500g', valorCentavosSugerido: 790, categoria: 'Laticínios' },
  { chave: 'queijo_mussarela_200g', nome: 'Queijo Mussarela 200g', valorCentavosSugerido: 1190, categoria: 'Frios e Ovos' },
  { chave: 'presunto_200g', nome: 'Presunto Cozido 200g', valorCentavosSugerido: 890, categoria: 'Frios e Ovos' },
  { chave: 'requeijao_200g', nome: 'Requeijão Cremoso 200g', valorCentavosSugerido: 850, categoria: 'Laticínios' },
  { chave: 'iogurte_170g', nome: 'Iogurte Natural 170g', valorCentavosSugerido: 420, categoria: 'Laticínios' },
  { chave: 'suco_caixinha_1l', nome: 'Suco em Caixa 1L', valorCentavosSugerido: 750, categoria: 'Bebidas' },
  { chave: 'refresco_po', nome: 'Refresco em Pó 25g', valorCentavosSugerido: 150, categoria: 'Bebidas' },
  { chave: 'cerveja_lata_350ml', nome: 'Cerveja Lata 350ml', valorCentavosSugerido: 450, categoria: 'Bebidas' },
  { chave: 'agua_500ml', nome: 'Água Mineral 500ml', valorCentavosSugerido: 250, categoria: 'Bebidas' },
  { chave: 'detergente_500ml', nome: 'Detergente Líquido 500ml', valorCentavosSugerido: 290, categoria: 'Limpeza' },
  { chave: 'agua_sanitaria_1l', nome: 'Água Sanitária 1L', valorCentavosSugerido: 450, categoria: 'Limpeza' },
  { chave: 'desinfetante_2l', nome: 'Desinfetante 2L', valorCentavosSugerido: 890, categoria: 'Limpeza' },
  { chave: 'papel_higienico_4un', nome: 'Papel Higiênico (4 rolos)', valorCentavosSugerido: 790, categoria: 'Higiene' },
  { chave: 'sabonete_90g', nome: 'Sabonete 90g', valorCentavosSugerido: 290, categoria: 'Higiene' },
  { chave: 'creme_dental_90g', nome: 'Creme Dental 90g', valorCentavosSugerido: 490, categoria: 'Higiene' },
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

export interface ItemComprovante {
  nome: string;
  quantidade: number;
  valorUnitarioCentavos?: number;
  subtotalCentavos?: number;
}

export function parsearItensTexto(itens?: string): ItemComprovante[] {
  if (!itens) return [];
  const bruto = itens.trim();
  if (!bruto) return [];

  const partes = bruto
    .split(/\r?\n|;\s*|,\s+/)
    .map((p) => p.trim())
    .filter(Boolean);

  return partes.map((parte) => {
    const match = parte.match(/^(\d+)\s*[x×]\s+(.+)$/i);
    if (match) {
      const qtd = Math.max(1, Math.min(999, Number.parseInt(match[1], 10) || 1));
      return {
        nome: match[2].trim(),
        quantidade: qtd,
      };
    }
    return {
      nome: parte,
      quantidade: 1,
    };
  });
}
