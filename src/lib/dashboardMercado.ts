import {
  getBahiaDateString,
  type Cliente,
  type Lancamento,
  type Produto,
} from './businessRules';
import { normalizarTextoBusca, parsearItensTexto } from './produtos';

export type FiltroPeriodoDashboard =
  | 'hoje'
  | '7d'
  | '30d'
  | 'este_mes'
  | 'mes_anterior'
  | 'personalizado';

export type GranularidadeGrafico = 'dia' | 'semana' | 'mes';

export interface IntervaloDatasDashboard {
  inicioStr: string; // YYYY-MM-DD (America/Bahia)
  fimStr: string; // YYYY-MM-DD (America/Bahia)
  anteriorInicioStr: string;
  anteriorFimStr: string;
  rotulo: string;
}

export interface PontoSerieVendas {
  chave: string;
  rotulo: string;
  vendasCentavos: number;
  quantidadeVendas: number;
  recebidoCentavos: number;
}

export interface PontoComparativoMensal {
  mesChave: string; // YYYY-MM
  rotulo: string; // ex: Nov/26
  faturamentoCentavos: number;
  recebidoCentavos: number;
  quantidadeVendas: number;
}

export interface PontoEvolucaoDivida {
  dataStr: string;
  rotulo: string;
  saldoAcumuladoCentavos: number;
}

export interface ProdutoMaisVendidoItem {
  nome: string;
  quantidadeVendida: number;
  ocorrencias: number;
  valorEstimadoCentavos: number | null;
  cadastradoNoCatalogo: boolean;
}

export interface MelhorPeriodoItem {
  rotulo: string;
  quantidadeVendas: number;
  faturamentoCentavos: number;
}

export interface SaudeFinanceiraMercado {
  situacaoVendas: {
    nivel: 'positivo' | 'neutro' | 'atencao';
    titulo: string;
    descricao: string;
  };
  situacaoRecebimentos: {
    nivel: 'positivo' | 'neutro' | 'atencao';
    titulo: string;
    descricao: string;
    taxaRecebimentoPct: number | null;
  };
  inadimplencia: {
    nivel: 'baixo' | 'atencao' | 'alto' | 'sem_dividas';
    rotulo: string;
    percentualVencido: number;
    descricao: string;
  };
  comparacaoPeriodo: {
    direcao: 'crescimento' | 'queda' | 'estavel' | 'sem_base';
    percentual: number | null;
    deltaCentavos: number;
    descricao: string;
  };
  alertasVencidos: {
    ativo: boolean;
    clientesEmAtraso: number;
    totalVencidoCentavos: number;
    mensagem: string;
    topClientesAtrasados: {
      id: string;
      nome: string;
      valorVencidoCentavos: number;
    }[];
  };
}

export interface DashboardMercadoDados {
  intervalo: IntervaloDatasDashboard;
  kpis: {
    faturamentoCentavos: number;
    totalVendas: number;
    ticketMedioCentavos: number;
    totalRecebidoCentavos: number;
    recebidoDinheiroCentavos: number;
    recebidoPixCentavos: number;
    recebidoDebitoCentavos: number;
    totalPendenteCentavos: number;
    totalVencidoCentavos: number;
    totalAVencerCentavos: number;
    clientesAtivos: number;
    clientesComAtraso: number;
    lucroEstimadoCentavos: number | null;
    temCustosCadastrados: boolean;
  };
  serieVendas: {
    dia: PontoSerieVendas[];
    semana: PontoSerieVendas[];
    mes: PontoSerieVendas[];
  };
  comparativoMensal: PontoComparativoMensal[];
  evolucaoDividas: PontoEvolucaoDivida[];
  produtosMaisVendidos: ProdutoMaisVendidoItem[];
  melhoresDiasSemana: MelhorPeriodoItem[];
  melhoresFaixasHorario: MelhorPeriodoItem[];
  melhorDiaSemana: MelhorPeriodoItem | null;
  melhorFaixaHorario: MelhorPeriodoItem | null;
  saude: SaudeFinanceiraMercado;
}

const MESES_CURTOS = [
  'Jan',
  'Fev',
  'Mar',
  'Abr',
  'Mai',
  'Jun',
  'Jul',
  'Ago',
  'Set',
  'Out',
  'Nov',
  'Dez',
];

const DIAS_SEMANA_PT = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

function parseDateStrToUtcNoon(dateStr: string): Date {
  const [y, m, d] = dateStr.split('-').map((n) => Number.parseInt(n, 10));
  return new Date(Date.UTC(y || 2026, (m || 1) - 1, d || 1, 12, 0, 0));
}

function formatUtcDateStr(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addDaysToDateStr(dateStr: string, days: number): string {
  const dt = parseDateStrToUtcNoon(dateStr);
  dt.setUTCDate(dt.getUTCDate() + days);
  return formatUtcDateStr(dt);
}

function diffDaysInclusive(inicioStr: string, fimStr: string): number {
  const a = parseDateStrToUtcNoon(inicioStr).getTime();
  const b = parseDateStrToUtcNoon(fimStr).getTime();
  const diff = Math.round((b - a) / 86400000);
  return Math.max(1, diff + 1);
}

function formatShortDateBR(dateStr: string): string {
  const [, m, d] = dateStr.split('-');
  return `${d}/${m}`;
}

function formatMonthLabel(mesChave: string): string {
  const [y, m] = mesChave.split('-');
  const idx = Math.max(0, Math.min(11, (Number.parseInt(m, 10) || 1) - 1));
  return `${MESES_CURTOS[idx]}/${y.slice(-2)}`;
}

function getBahiaHour(date: Date): number {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/Bahia',
      hour: '2-digit',
      hour12: false,
    }).formatToParts(date);
    const hourVal = parts.find((p) => p.type === 'hour')?.value ?? '12';
    const parsed = Number.parseInt(hourVal, 10);
    return Number.isFinite(parsed) ? parsed % 24 : 12;
  } catch {
    return date.getHours();
  }
}

function getWeekStartDateStr(dateStr: string): string {
  const dt = parseDateStrToUtcNoon(dateStr);
  const dow = dt.getUTCDay(); // 0=Dom..6=Sab
  const offsetToMonday = dow === 0 ? -6 : 1 - dow;
  dt.setUTCDate(dt.getUTCDate() + offsetToMonday);
  return formatUtcDateStr(dt);
}

export function resolverIntervaloPeriodo(
  filtro: FiltroPeriodoDashboard,
  hojeBahia: string,
  customInicio?: string,
  customFim?: string
): IntervaloDatasDashboard {
  let inicioStr = hojeBahia;
  let fimStr = hojeBahia;
  let rotulo = 'Hoje';

  if (filtro === 'hoje') {
    inicioStr = hojeBahia;
    fimStr = hojeBahia;
    rotulo = 'Hoje';
  } else if (filtro === '7d') {
    inicioStr = addDaysToDateStr(hojeBahia, -6);
    fimStr = hojeBahia;
    rotulo = 'Últimos 7 dias';
  } else if (filtro === '30d') {
    inicioStr = addDaysToDateStr(hojeBahia, -29);
    fimStr = hojeBahia;
    rotulo = 'Últimos 30 dias';
  } else if (filtro === 'este_mes') {
    inicioStr = `${hojeBahia.slice(0, 7)}-01`;
    fimStr = hojeBahia;
    rotulo = 'Este mês';
  } else if (filtro === 'mes_anterior') {
    const [yStr, mStr] = hojeBahia.split('-');
    const year = Number.parseInt(yStr, 10);
    const month = Number.parseInt(mStr, 10);
    const prevMonthEnd = new Date(Date.UTC(year, month - 1, 0, 12, 0, 0));
    const prevMonthStart = new Date(
      Date.UTC(prevMonthEnd.getUTCFullYear(), prevMonthEnd.getUTCMonth(), 1, 12, 0, 0)
    );
    inicioStr = formatUtcDateStr(prevMonthStart);
    fimStr = formatUtcDateStr(prevMonthEnd);
    rotulo = 'Mês anterior';
  } else {
    const rawIni = customInicio && /^\d{4}-\d{2}-\d{2}$/.test(customInicio) ? customInicio : addDaysToDateStr(hojeBahia, -13);
    const rawFim = customFim && /^\d{4}-\d{2}-\d{2}$/.test(customFim) ? customFim : hojeBahia;
    if (rawIni <= rawFim) {
      inicioStr = rawIni;
      fimStr = rawFim;
    } else {
      inicioStr = rawFim;
      fimStr = rawIni;
    }
    rotulo = `${formatShortDateBR(inicioStr)} a ${formatShortDateBR(fimStr)}`;
  }

  const dias = diffDaysInclusive(inicioStr, fimStr);
  const anteriorFimStr = addDaysToDateStr(inicioStr, -1);
  const anteriorInicioStr = addDaysToDateStr(anteriorFimStr, -(dias - 1));

  return {
    inicioStr,
    fimStr,
    anteriorInicioStr,
    anteriorFimStr,
    rotulo,
  };
}

function buildMonthsBack(anchorDateStr: string, totalMonths: number): string[] {
  const [yStr, mStr] = anchorDateStr.split('-');
  const y = Number.parseInt(yStr, 10);
  const m = Number.parseInt(mStr, 10);
  const out: string[] = [];
  for (let i = totalMonths - 1; i >= 0; i--) {
    const d = new Date(Date.UTC(y, m - 1 - i, 1, 12, 0, 0));
    const yy = d.getUTCFullYear();
    const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
    out.push(`${yy}-${mm}`);
  }
  return out;
}

export function calcularDashboardMercado(params: {
  lancamentos: ReadonlyArray<Lancamento>;
  clientes: ReadonlyArray<Cliente>;
  produtos: ReadonlyArray<Produto>;
  filtro: FiltroPeriodoDashboard;
  customInicio?: string;
  customFim?: string;
  agora?: Date;
}): DashboardMercadoDados {
  const agora = params.agora ?? new Date();
  const hojeBahia = getBahiaDateString(agora);
  const intervalo = resolverIntervaloPeriodo(
    params.filtro,
    hojeBahia,
    params.customInicio,
    params.customFim
  );

  // Ignora lançamentos estornados para evitar duplicidade ou valores irreais
  const estornadosIds = new Set(
    params.lancamentos
      .filter((l) => l.tipo === 'estorno' && l.estornoDe)
      .map((l) => l.estornoDe)
  );

  const lancamentosValidos = params.lancamentos
    .filter((l) => l.tipo === 'compra' || l.tipo === 'pagamento')
    .filter((l) => !estornadosIds.has(l.id))
    .map((l) => ({
      lancamento: l,
      dataStr: getBahiaDateString(l.criadoEm),
    }));

  const comprasPeriodo = lancamentosValidos.filter(
    (item) =>
      item.lancamento.tipo === 'compra' &&
      item.dataStr >= intervalo.inicioStr &&
      item.dataStr <= intervalo.fimStr
  );

  const pagamentosPeriodo = lancamentosValidos.filter(
    (item) =>
      item.lancamento.tipo === 'pagamento' &&
      item.dataStr >= intervalo.inicioStr &&
      item.dataStr <= intervalo.fimStr
  );

  const comprasAnterior = lancamentosValidos.filter(
    (item) =>
      item.lancamento.tipo === 'compra' &&
      item.dataStr >= intervalo.anteriorInicioStr &&
      item.dataStr <= intervalo.anteriorFimStr
  );

  const faturamentoCentavos = comprasPeriodo.reduce((acc, i) => acc + i.lancamento.valor, 0);
  const totalVendas = comprasPeriodo.length;
  const ticketMedioCentavos = totalVendas > 0 ? Math.round(faturamentoCentavos / totalVendas) : 0;

  let totalRecebidoCentavos = 0;
  let recebidoDinheiroCentavos = 0;
  let recebidoPixCentavos = 0;
  let recebidoDebitoCentavos = 0;

  for (const { lancamento: p } of pagamentosPeriodo) {
    totalRecebidoCentavos += p.valor;
    if (p.forma === 'dinheiro') recebidoDinheiroCentavos += p.valor;
    else if (p.forma === 'pix_manual') recebidoPixCentavos += p.valor;
    else if (p.forma === 'debito') recebidoDebitoCentavos += p.valor;
  }

  // Carteira atual dos clientes (dados reais em tempo real)
  const clientesNaoAnonimizados = params.clientes.filter((c) => !c.anonimizado);
  const clientesAtivosList = clientesNaoAnonimizados.filter((c) => c.ativo);
  const clientesAtivos = clientesAtivosList.length;

  let totalPendenteCentavos = 0;
  let totalVencidoCentavos = 0;
  let totalAVencerCentavos = 0;
  const clientesAtrasadosList: { id: string; nome: string; valorVencidoCentavos: number }[] = [];

  for (const c of clientesNaoAnonimizados) {
    totalPendenteCentavos += c.saldoDevedor;
    totalVencidoCentavos += c.valorVencido;
    totalAVencerCentavos += c.valorAVencer;
    if (c.ativo && c.valorVencido > 0) {
      clientesAtrasadosList.push({
        id: c.id,
        nome: c.nome,
        valorVencidoCentavos: c.valorVencido,
      });
    }
  }
  clientesAtrasadosList.sort((a, b) => b.valorVencidoCentavos - a.valorVencidoCentavos);
  const clientesComAtraso = clientesAtrasadosList.length;

  // --- Séries por dia, semana e mês dentro do período ---
  const totalDiasPeriodo = diffDaysInclusive(intervalo.inicioStr, intervalo.fimStr);
  const mapaDia = new Map<string, PontoSerieVendas>();
  const diasParaListar = Math.min(totalDiasPeriodo, 90);
  const inicioSerieDia =
    totalDiasPeriodo > 90 ? addDaysToDateStr(intervalo.fimStr, -89) : intervalo.inicioStr;
  for (let d = 0; d < diasParaListar; d++) {
    const dtStr = addDaysToDateStr(inicioSerieDia, d);
    mapaDia.set(dtStr, {
      chave: dtStr,
      rotulo: formatShortDateBR(dtStr),
      vendasCentavos: 0,
      quantidadeVendas: 0,
      recebidoCentavos: 0,
    });
  }

  const mapaSemana = new Map<string, PontoSerieVendas>();
  const mapaMes = new Map<string, PontoSerieVendas>();

  for (const { lancamento: l, dataStr } of [...comprasPeriodo, ...pagamentosPeriodo]) {
    if (mapaDia.has(dataStr)) {
      const entry = mapaDia.get(dataStr)!;
      if (l.tipo === 'compra') {
        entry.vendasCentavos += l.valor;
        entry.quantidadeVendas += 1;
      } else {
        entry.recebidoCentavos += l.valor;
      }
    }

    const weekStart = getWeekStartDateStr(dataStr);
    if (!mapaSemana.has(weekStart)) {
      mapaSemana.set(weekStart, {
        chave: weekStart,
        rotulo: `Sem ${formatShortDateBR(weekStart)}`,
        vendasCentavos: 0,
        quantidadeVendas: 0,
        recebidoCentavos: 0,
      });
    }
    const wEntry = mapaSemana.get(weekStart)!;
    if (l.tipo === 'compra') {
      wEntry.vendasCentavos += l.valor;
      wEntry.quantidadeVendas += 1;
    } else {
      wEntry.recebidoCentavos += l.valor;
    }

    const mesChave = dataStr.slice(0, 7);
    if (!mapaMes.has(mesChave)) {
      mapaMes.set(mesChave, {
        chave: mesChave,
        rotulo: formatMonthLabel(mesChave),
        vendasCentavos: 0,
        quantidadeVendas: 0,
        recebidoCentavos: 0,
      });
    }
    const mEntry = mapaMes.get(mesChave)!;
    if (l.tipo === 'compra') {
      mEntry.vendasCentavos += l.valor;
      mEntry.quantidadeVendas += 1;
    } else {
      mEntry.recebidoCentavos += l.valor;
    }
  }

  const serieDia = Array.from(mapaDia.values());
  const serieSemana = Array.from(mapaSemana.values()).sort((a, b) =>
    a.chave.localeCompare(b.chave)
  );
  const serieMes = Array.from(mapaMes.values()).sort((a, b) => a.chave.localeCompare(b.chave));

  // --- Comparativo de faturamento entre meses (últimos 6 meses reais) ---
  const mesesComparativo = buildMonthsBack(intervalo.fimStr, 6);
  const mapaComparativo = new Map<string, PontoComparativoMensal>();
  for (const mc of mesesComparativo) {
    mapaComparativo.set(mc, {
      mesChave: mc,
      rotulo: formatMonthLabel(mc),
      faturamentoCentavos: 0,
      recebidoCentavos: 0,
      quantidadeVendas: 0,
    });
  }
  for (const { lancamento: l, dataStr } of lancamentosValidos) {
    const mc = dataStr.slice(0, 7);
    const bucket = mapaComparativo.get(mc);
    if (!bucket) continue;
    if (l.tipo === 'compra') {
      bucket.faturamentoCentavos += l.valor;
      bucket.quantidadeVendas += 1;
    } else {
      bucket.recebidoCentavos += l.valor;
    }
  }
  const comparativoMensal = Array.from(mapaComparativo.values());

  // --- Evolução das dívidas no período (saldo líquido acumulado por dia) ---
  let saldoAntesDoInicio = 0;
  const deltaPorDia = new Map<string, number>();

  for (const { lancamento: l, dataStr } of lancamentosValidos) {
    const delta = l.tipo === 'compra' ? l.valor : -l.valor;
    if (dataStr < inicioSerieDia) {
      saldoAntesDoInicio += delta;
    } else if (dataStr <= intervalo.fimStr) {
      deltaPorDia.set(dataStr, (deltaPorDia.get(dataStr) ?? 0) + delta);
    }
  }

  const evolucaoDividas: PontoEvolucaoDivida[] = [];
  let acumulado = Math.max(0, saldoAntesDoInicio);
  for (let d = 0; d < diasParaListar; d++) {
    const dtStr = addDaysToDateStr(inicioSerieDia, d);
    acumulado = Math.max(0, acumulado + (deltaPorDia.get(dtStr) ?? 0));
    evolucaoDividas.push({
      dataStr: dtStr,
      rotulo: formatShortDateBR(dtStr),
      saldoAcumuladoCentavos: acumulado,
    });
  }

  // --- Produtos mais vendidos (integrado com catálogo de produtos + itens das compras) ---
  const catalogoPorNomeNorm = new Map<string, Produto>();
  for (const p of params.produtos) {
    catalogoPorNomeNorm.set(normalizarTextoBusca(p.nome), p);
  }

  const mapaProdutosVendidos = new Map<
    string,
    {
      nome: string;
      quantidadeVendida: number;
      ocorrencias: number;
      valorEstimadoCentavos: number | null;
      cadastradoNoCatalogo: boolean;
    }
  >();

  for (const { lancamento: compra } of comprasPeriodo) {
    const itensParsed = parsearItensTexto(compra.itens);
    for (const item of itensParsed) {
      const nomeNorm = normalizarTextoBusca(item.nome);
      if (!nomeNorm || nomeNorm === 'valor avulso' || nomeNorm === 'produto avulso') continue;
      const prodCat = catalogoPorNomeNorm.get(nomeNorm);
      const existente = mapaProdutosVendidos.get(nomeNorm);
      const precoUnit = prodCat?.valorCentavos ?? null;
      const addValor = precoUnit ? precoUnit * item.quantidade : null;

      if (!existente) {
        mapaProdutosVendidos.set(nomeNorm, {
          nome: prodCat?.nome || item.nome,
          quantidadeVendida: item.quantidade,
          ocorrencias: 1,
          valorEstimadoCentavos: addValor,
          cadastradoNoCatalogo: Boolean(prodCat),
        });
      } else {
        existente.quantidadeVendida += item.quantidade;
        existente.ocorrencias += 1;
        if (addValor !== null) {
          existente.valorEstimadoCentavos = (existente.valorEstimadoCentavos ?? 0) + addValor;
        }
      }
    }
  }

  const produtosMaisVendidos = Array.from(mapaProdutosVendidos.values())
    .sort((a, b) => {
      if (b.quantidadeVendida !== a.quantidadeVendida) {
        return b.quantidadeVendida - a.quantidadeVendida;
      }
      return (b.valorEstimadoCentavos ?? 0) - (a.valorEstimadoCentavos ?? 0);
    })
    .slice(0, 8);

  // --- Melhores períodos de vendas (dia da semana + faixa de horário) ---
  const diasSemanaBuckets: MelhorPeriodoItem[] = DIAS_SEMANA_PT.map((rotulo) => ({
    rotulo,
    quantidadeVendas: 0,
    faturamentoCentavos: 0,
  }));

  const faixasHorarioBuckets: MelhorPeriodoItem[] = [
    { rotulo: 'Manhã (06h–12h)', quantidadeVendas: 0, faturamentoCentavos: 0 },
    { rotulo: 'Tarde (12h–18h)', quantidadeVendas: 0, faturamentoCentavos: 0 },
    { rotulo: 'Noite (18h–00h)', quantidadeVendas: 0, faturamentoCentavos: 0 },
    { rotulo: 'Madrugada (00h–06h)', quantidadeVendas: 0, faturamentoCentavos: 0 },
  ];

  for (const { lancamento: compra, dataStr } of comprasPeriodo) {
    const dow = parseDateStrToUtcNoon(dataStr).getUTCDay();
    diasSemanaBuckets[dow].quantidadeVendas += 1;
    diasSemanaBuckets[dow].faturamentoCentavos += compra.valor;

    const hora = getBahiaHour(compra.criadoEm);
    const faixaIdx = hora >= 6 && hora < 12 ? 0 : hora >= 12 && hora < 18 ? 1 : hora >= 18 ? 2 : 3;
    faixasHorarioBuckets[faixaIdx].quantidadeVendas += 1;
    faixasHorarioBuckets[faixaIdx].faturamentoCentavos += compra.valor;
  }

  const melhorDiaSemana =
    totalVendas > 0
      ? [...diasSemanaBuckets].sort((a, b) => b.faturamentoCentavos - a.faturamentoCentavos)[0]
      : null;

  const melhorFaixaHorario =
    totalVendas > 0
      ? [...faixasHorarioBuckets].sort((a, b) => b.faturamentoCentavos - a.faturamentoCentavos)[0]
      : null;

  // --- Saúde financeira ("Como está meu mercado?") ---
  const faturamentoAnteriorCentavos = comprasAnterior.reduce(
    (acc, i) => acc + i.lancamento.valor,
    0
  );
  const deltaCentavos = faturamentoCentavos - faturamentoAnteriorCentavos;

  let comparacaoPeriodo: SaudeFinanceiraMercado['comparacaoPeriodo'];
  if (faturamentoAnteriorCentavos === 0 && faturamentoCentavos === 0) {
    comparacaoPeriodo = {
      direcao: 'sem_base',
      percentual: null,
      deltaCentavos: 0,
      descricao: 'Sem vendas registradas neste período nem no período anterior.',
    };
  } else if (faturamentoAnteriorCentavos === 0) {
    comparacaoPeriodo = {
      direcao: 'crescimento',
      percentual: null,
      deltaCentavos,
      descricao: 'Novas vendas no período (não houve vendas no período anterior para comparar %).',
    };
  } else {
    const pct = Math.round(((faturamentoCentavos - faturamentoAnteriorCentavos) / faturamentoAnteriorCentavos) * 100);
    if (pct > 3) {
      comparacaoPeriodo = {
        direcao: 'crescimento',
        percentual: pct,
        deltaCentavos,
        descricao: `Crescimento de +${pct}% no faturamento em comparação ao período anterior.`,
      };
    } else if (pct < -3) {
      comparacaoPeriodo = {
        direcao: 'queda',
        percentual: pct,
        deltaCentavos,
        descricao: `Queda de ${pct}% no faturamento em comparação ao período anterior.`,
      };
    } else {
      comparacaoPeriodo = {
        direcao: 'estavel',
        percentual: pct,
        deltaCentavos,
        descricao: `Faturamento estável (${pct >= 0 ? `+${pct}` : pct}%) em relação ao período anterior.`,
      };
    }
  }

  const situacaoVendas: SaudeFinanceiraMercado['situacaoVendas'] =
    totalVendas === 0
      ? {
          nivel: 'neutro',
          titulo: 'Sem vendas no período',
          descricao: 'Nenhuma compra fiado registrada dentro das datas selecionadas.',
        }
      : {
          nivel: comparacaoPeriodo.direcao === 'queda' ? 'atencao' : 'positivo',
          titulo: `${totalVendas} ${totalVendas === 1 ? 'venda realizada' : 'vendas realizadas'}`,
          descricao: `Ticket médio de ${(ticketMedioCentavos / 100).toLocaleString('pt-BR', {
            style: 'currency',
            currency: 'BRL',
          })} no período selecionado.`,
        };

  const taxaRecebimentoPct =
    faturamentoCentavos > 0
      ? Math.round((totalRecebidoCentavos / faturamentoCentavos) * 100)
      : null;

  const situacaoRecebimentos: SaudeFinanceiraMercado['situacaoRecebimentos'] =
    totalRecebidoCentavos === 0 && faturamentoCentavos === 0
      ? {
          nivel: 'neutro',
          titulo: 'Sem movimentação de caixa',
          descricao: 'Nenhum recebimento registrado no período selecionado.',
          taxaRecebimentoPct: null,
        }
      : totalRecebidoCentavos === 0
      ? {
          nivel: 'atencao',
          titulo: 'Nenhum pagamento recebido no período',
          descricao: 'Houve vendas no fiado, mas ainda sem entrada de pagamentos nestas datas.',
          taxaRecebimentoPct: 0,
        }
      : {
          nivel: taxaRecebimentoPct !== null && taxaRecebimentoPct < 50 ? 'atencao' : 'positivo',
          titulo:
            taxaRecebimentoPct !== null
              ? `${taxaRecebimentoPct}% do faturado já recebido`
              : 'Pagamentos recebidos em dia',
          descricao:
            totalRecebidoCentavos >= faturamentoCentavos && faturamentoCentavos > 0
              ? 'Os recebimentos superaram ou igualaram o volume vendido no período.'
              : 'Continue acompanhando os vencimentos para manter o caixa girando.',
          taxaRecebimentoPct,
        };

  const percentualVencido =
    totalPendenteCentavos > 0
      ? Math.round((totalVencidoCentavos / totalPendenteCentavos) * 100)
      : 0;

  let inadimplencia: SaudeFinanceiraMercado['inadimplencia'];
  if (totalPendenteCentavos === 0) {
    inadimplencia = {
      nivel: 'sem_dividas',
      rotulo: 'Sem dívidas em aberto',
      percentualVencido: 0,
      descricao: 'Nenhum cliente possui saldo devedor pendente neste momento.',
    };
  } else if (totalVencidoCentavos === 0) {
    inadimplencia = {
      nivel: 'baixo',
      rotulo: 'Inadimplência controlada (0%)',
      percentualVencido: 0,
      descricao: 'Todo o saldo em aberto está dentro do prazo de vencimento.',
    };
  } else if (percentualVencido <= 15) {
    inadimplencia = {
      nivel: 'baixo',
      rotulo: `Baixa (${percentualVencido}% vencido)`,
      percentualVencido,
      descricao: 'Pequena parcela do fiado está vencida. Bom momento para lembrete cordial.',
    };
  } else if (percentualVencido <= 35) {
    inadimplencia = {
      nivel: 'atencao',
      rotulo: `Atenção (${percentualVencido}% vencido)`,
      percentualVencido,
      descricao: 'Parte relevante das contas já venceu. Priorize cobranças pelo WhatsApp.',
    };
  } else {
    inadimplencia = {
      nivel: 'alto',
      rotulo: `Alta (${percentualVencido}% vencido)`,
      percentualVencido,
      descricao: 'Mais de um terço do fiado está vencido. Ação imediata de cobrança recomendada.',
    };
  }

  const alertasVencidos: SaudeFinanceiraMercado['alertasVencidos'] = {
    ativo: clientesComAtraso > 0 && totalVencidoCentavos > 0,
    clientesEmAtraso: clientesComAtraso,
    totalVencidoCentavos,
    mensagem:
      clientesComAtraso > 0
        ? `${clientesComAtraso} ${
            clientesComAtraso === 1 ? 'cliente está com pagamento atrasado' : 'clientes estão com pagamentos atrasados'
          }, somando ${(totalVencidoCentavos / 100).toLocaleString('pt-BR', {
            style: 'currency',
            currency: 'BRL',
          })}.`
        : 'Nenhuma dívida vencida no momento.',
    topClientesAtrasados: clientesAtrasadosList.slice(0, 3),
  };

  return {
    intervalo,
    kpis: {
      faturamentoCentavos,
      totalVendas,
      ticketMedioCentavos,
      totalRecebidoCentavos,
      recebidoDinheiroCentavos,
      recebidoPixCentavos,
      recebidoDebitoCentavos,
      totalPendenteCentavos,
      totalVencidoCentavos,
      totalAVencerCentavos,
      clientesAtivos,
      clientesComAtraso,
      lucroEstimadoCentavos: null,
      temCustosCadastrados: false,
    },
    serieVendas: {
      dia: serieDia,
      semana: serieSemana,
      mes: serieMes,
    },
    comparativoMensal,
    evolucaoDividas,
    produtosMaisVendidos,
    melhoresDiasSemana: diasSemanaBuckets,
    melhoresFaixasHorario: faixasHorarioBuckets,
    melhorDiaSemana,
    melhorFaixaHorario,
    saude: {
      situacaoVendas,
      situacaoRecebimentos,
      inadimplencia,
      comparacaoPeriodo,
      alertasVencidos,
    },
  };
}
