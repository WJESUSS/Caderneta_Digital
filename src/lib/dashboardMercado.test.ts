import { describe, expect, it } from 'vitest';
import type { Cliente, Lancamento, Produto } from './businessRules';
import { calcularDashboardMercado, resolverIntervaloPeriodo } from './dashboardMercado';

const makeCliente = (overrides: Partial<Cliente> = {}): Cliente => ({
  id: 'cli_1',
  comercioId: 'com_1',
  nome: 'Maria Silva',
  whatsapp: '+5571999990001',
  consentimentoWhatsapp: true,
  consentimentoEm: new Date('2026-10-01T12:00:00Z'),
  limiteCredito: 30000,
  diaVencimento: 10,
  ativo: true,
  anonimizado: false,
  saldoDevedor: 10000,
  valorVencido: 4000,
  valorAVencer: 6000,
  proximoVencimento: '2026-11-10',
  criadoEm: new Date('2026-10-01T12:00:00Z'),
  atualizadoEm: new Date('2026-11-20T12:00:00Z'),
  ...overrides,
});

const makeLancamento = (overrides: Partial<Lancamento> = {}): Lancamento => ({
  id: 'lnc_1',
  comercioId: 'com_1',
  clienteId: 'cli_1',
  tipo: 'compra',
  valor: 5000,
  forma: 'fiado',
  itens: '2x Café 250g, Leite Integral 1L',
  vencimento: '2026-12-10',
  valorEmAberto: 5000,
  autorizadoExcecaoPor: '',
  estornoDe: '',
  justificativa: '',
  idempotencyKey: 'idem_1',
  criadoPor: 'uid_1',
  criadoEm: new Date('2026-11-28T15:00:00Z'), // 12:00 America/Bahia
  ...overrides,
});

const makeProduto = (overrides: Partial<Produto> = {}): Produto => ({
  id: 'prd_1',
  comercioId: 'com_1',
  nome: 'Café 250g',
  valorCentavos: 1450,
  ativo: true,
  criadoPor: 'uid_1',
  criadoEm: new Date('2026-10-01T12:00:00Z'),
  atualizadoEm: new Date('2026-10-01T12:00:00Z'),
  ...overrides,
});

describe('Dashboard do Meu Mercado (src/lib/dashboardMercado.ts)', () => {
  it('resolve corretamente os filtros de período', () => {
    const hoje = resolverIntervaloPeriodo('hoje', '2026-11-29');
    expect(hoje.inicioStr).toBe('2026-11-29');
    expect(hoje.fimStr).toBe('2026-11-29');
    expect(hoje.anteriorInicioStr).toBe('2026-11-28');

    const sete = resolverIntervaloPeriodo('7d', '2026-11-29');
    expect(sete.inicioStr).toBe('2026-11-23');
    expect(sete.fimStr).toBe('2026-11-29');
    expect(sete.anteriorInicioStr).toBe('2026-11-16');
    expect(sete.anteriorFimStr).toBe('2026-11-22');

    const esteMes = resolverIntervaloPeriodo('este_mes', '2026-11-29');
    expect(esteMes.inicioStr).toBe('2026-11-01');
    expect(esteMes.fimStr).toBe('2026-11-29');

    const mesAnt = resolverIntervaloPeriodo('mes_anterior', '2026-11-29');
    expect(mesAnt.inicioStr).toBe('2026-10-01');
    expect(mesAnt.fimStr).toBe('2026-10-31');
  });

  it('calcula indicadores reais ignorando lançamentos estornados e sem inventar lucro', () => {
    const agora = new Date('2026-11-29T15:00:00Z'); // 12:00 Bahia
    const clientes: Cliente[] = [
      makeCliente({ id: 'c1', saldoDevedor: 12000, valorVencido: 5000, valorAVencer: 7000 }),
      makeCliente({ id: 'c2', nome: 'João', saldoDevedor: 3000, valorVencido: 0, valorAVencer: 3000 }),
      makeCliente({ id: 'c3', ativo: false, saldoDevedor: 0, valorVencido: 0, valorAVencer: 0 }),
    ];
    const lancamentos: Lancamento[] = [
      makeLancamento({
        id: 'l1',
        valor: 8000,
        itens: '2x Café 250g, Leite Integral 1L',
        criadoEm: new Date('2026-11-29T14:00:00Z'),
      }),
      makeLancamento({
        id: 'l2',
        valor: 9999,
        itens: 'Produto Estornado',
        criadoEm: new Date('2026-11-29T14:30:00Z'),
      }),
      makeLancamento({
        id: 'est2',
        tipo: 'estorno',
        valor: 9999,
        estornoDe: 'l2',
        criadoEm: new Date('2026-11-29T14:35:00Z'),
      }),
      makeLancamento({
        id: 'pag1',
        tipo: 'pagamento',
        forma: 'pix_manual',
        valor: 3000,
        itens: '',
        criadoEm: new Date('2026-11-29T14:40:00Z'),
      }),
      // Período anterior (ontem)
      makeLancamento({
        id: 'l_prev',
        valor: 4000,
        itens: 'Café 250g',
        criadoEm: new Date('2026-11-28T14:00:00Z'),
      }),
    ];

    const res = calcularDashboardMercado({
      lancamentos,
      clientes,
      produtos: [makeProduto()],
      filtro: 'hoje',
      agora,
    });

    expect(res.kpis.faturamentoCentavos).toBe(8000);
    expect(res.kpis.totalVendas).toBe(1);
    expect(res.kpis.totalRecebidoCentavos).toBe(3000);
    expect(res.kpis.recebidoPixCentavos).toBe(3000);
    expect(res.kpis.totalPendenteCentavos).toBe(15000);
    expect(res.kpis.totalVencidoCentavos).toBe(5000);
    expect(res.kpis.clientesAtivos).toBe(2);
    expect(res.kpis.clientesComAtraso).toBe(1);
    expect(res.kpis.temCustosCadastrados).toBe(false);
    expect(res.kpis.lucroEstimadoCentavos).toBeNull();

    // Crescimento de 4000 -> 8000 = +100%
    expect(res.saude.comparacaoPeriodo.direcao).toBe('crescimento');
    expect(res.saude.comparacaoPeriodo.percentual).toBe(100);

    // Produtos mais vendidos: Café 250g (2x), Leite Integral 1L (1x)
    expect(res.produtosMaisVendidos[0]).toMatchObject({
      nome: 'Café 250g',
      quantidadeVendida: 2,
      cadastradoNoCatalogo: true,
      valorEstimadoCentavos: 2900,
    });
    expect(res.produtosMaisVendidos[1]).toMatchObject({
      nome: 'Leite Integral 1L',
      quantidadeVendida: 1,
      cadastradoNoCatalogo: false,
    });

    // Saúde financeira e alerta
    expect(res.saude.alertasVencidos.ativo).toBe(true);
    expect(res.saude.alertasVencidos.clientesEmAtraso).toBe(1);
    expect(res.saude.inadimplencia.nivel).toBe('atencao'); // 5000/15000 = 33%
  });

  it('retorna estados vazios honestos quando não há lançamentos nem clientes', () => {
    const res = calcularDashboardMercado({
      lancamentos: [],
      clientes: [],
      produtos: [],
      filtro: '30d',
      agora: new Date('2026-11-29T15:00:00Z'),
    });

    expect(res.kpis.faturamentoCentavos).toBe(0);
    expect(res.kpis.totalVendas).toBe(0);
    expect(res.kpis.totalRecebidoCentavos).toBe(0);
    expect(res.produtosMaisVendidos).toEqual([]);
    expect(res.melhorDiaSemana).toBeNull();
    expect(res.melhorFaixaHorario).toBeNull();
    expect(res.saude.inadimplencia.nivel).toBe('sem_dividas');
    expect(res.saude.alertasVencidos.ativo).toBe(false);
  });
});
