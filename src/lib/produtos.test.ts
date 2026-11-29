import { describe, expect, it } from 'vitest';
import type { Produto } from './businessRules';
import {
  calcularSubtotalItem,
  calcularTotalItensCompra,
  filtrarProdutosPorNome,
  formatarResumoItensCompra,
  formatCentavosInput,
  parsearItensTexto,
  PRODUTOS_PRE_CONFIGURADOS,
} from './produtos';

const makeProduto = (id: string, nome: string, valorCentavos: number, ativo = true): Produto => ({
  id,
  comercioId: 'com_1',
  nome,
  valorCentavos,
  ativo,
  criadoPor: 'uid_1',
  criadoEm: new Date('2026-01-01T00:00:00Z'),
  atualizadoEm: new Date('2026-01-01T00:00:00Z'),
});

describe('Produtos e cálculo de compra (src/lib/produtos.ts)', () => {
  it('filtra apenas produtos ativos ignorando acentos e maiúsculas/minúsculas', () => {
    const lista = [
      makeProduto('p1', 'Café 250g', 1450, true),
      makeProduto('p2', 'Pão Francês (kg)', 1600, true),
      makeProduto('p3', 'Açúcar Cristal', 520, true),
      makeProduto('p4', 'Café Antigo Inativo', 900, false),
    ];

    const resCafe = filtrarProdutosPorNome(lista, 'cafe');
    expect(resCafe.map((p) => p.id)).toEqual(['p1']);

    const resPao = filtrarProdutosPorNome(lista, 'PAO');
    expect(resPao.map((p) => p.id)).toEqual(['p2']);

    const todos = filtrarProdutosPorNome(lista, '');
    expect(todos.map((p) => p.nome)).toEqual(['Açúcar Cristal', 'Café 250g', 'Pão Francês (kg)']);
  });

  it('calcula subtotal por quantidade e total da compra corretamente', () => {
    expect(calcularSubtotalItem(1450, 1)).toBe(1450);
    expect(calcularSubtotalItem(1450, 3)).toBe(4350);
    expect(calcularSubtotalItem(0, 5)).toBe(0);

    const total = calcularTotalItensCompra([
      { valorUnitarioCentavos: 1450, quantidade: 2 },
      { valorUnitarioCentavos: 850, quantidade: 3 },
    ]);
    expect(total).toBe(2900 + 2550);
  });

  it('formata resumo legível dos itens respeitando limite de 240 caracteres', () => {
    const resumo = formatarResumoItensCompra([
      { nome: 'Café 250g', quantidade: 2, valorUnitarioCentavos: 1450 },
      { nome: 'Leite Integral', quantidade: 1, valorUnitarioCentavos: 600 },
    ]);
    expect(resumo).toBe('2x Café 250g, Leite Integral');

    const longo = formatarResumoItensCompra([
      { nome: 'A'.repeat(260), quantidade: 1, valorUnitarioCentavos: 100 },
    ]);
    expect(longo.length).toBeLessThanOrEqual(240);
    expect(longo.endsWith('...')).toBe(true);
  });

  it('formata centavos para input monetário', () => {
    expect(formatCentavosInput(1450)).toBe('14,50');
    expect(formatCentavosInput(0)).toBe('');
  });

  it('separa itens de texto em lista organizada preservando medidas com vírgula', () => {
    expect(parsearItensTexto('2x Café 250g, Água Mineral 1,5L, Pão Francês (un.)')).toEqual([
      { nome: 'Café 250g', quantidade: 2 },
      { nome: 'Água Mineral 1,5L', quantidade: 1 },
      { nome: 'Pão Francês (un.)', quantidade: 1 },
    ]);
    expect(parsearItensTexto('3× Leite Integral 1L\n2x Ovos')).toEqual([
      { nome: 'Leite Integral 1L', quantidade: 3 },
      { nome: 'Ovos', quantidade: 2 },
    ]);
    expect(parsearItensTexto('')).toEqual([]);
  });

  it('fornece lista válida de produtos pré-configurados com chaves únicas', () => {
    expect(PRODUTOS_PRE_CONFIGURADOS.length).toBeGreaterThanOrEqual(44);
    const chaves = new Set(PRODUTOS_PRE_CONFIGURADOS.map((p) => p.chave));
    const nomes = new Set(PRODUTOS_PRE_CONFIGURADOS.map((p) => p.nome.toLowerCase()));
    expect(chaves.size).toBe(PRODUTOS_PRE_CONFIGURADOS.length);
    expect(nomes.size).toBe(PRODUTOS_PRE_CONFIGURADOS.length);
    for (const p of PRODUTOS_PRE_CONFIGURADOS) {
      expect(p.nome.trim().length).toBeGreaterThanOrEqual(2);
      expect(Number.isInteger(p.valorCentavosSugerido)).toBe(true);
      expect(p.valorCentavosSugerido).toBeGreaterThan(0);
    }
  });
});
