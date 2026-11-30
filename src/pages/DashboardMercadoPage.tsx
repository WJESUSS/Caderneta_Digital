import React, { useEffect, useMemo, useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowLeft,
  ArrowUpRight,
  BarChart3,
  Calendar,
  CheckCircle2,
  Clock,
  Minus,
  Package,
  TrendingUp,
  Users,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { formatCentavos, getBahiaDateString, type Lancamento } from '../lib/businessRules';
import { observarLancamentosComercio } from '../lib/firestoreService';
import {
  addDaysToDateStr,
  calcularDashboardMercado,
  type FiltroPeriodoDashboard,
  type GranularidadeGrafico,
} from '../lib/dashboardMercado';

const FILTROS_PERIODO: { id: FiltroPeriodoDashboard; label: string }[] = [
  { id: 'hoje', label: 'Hoje' },
  { id: '7d', label: 'Últimos 7 dias' },
  { id: '30d', label: 'Últimos 30 dias' },
  { id: 'este_mes', label: 'Este mês' },
  { id: 'mes_anterior', label: 'Mês anterior' },
  { id: 'personalizado', label: 'Personalizar período' },
];

export const DashboardMercadoPage: React.FC = () => {
  const { usuario, comercio, clientes, produtos } = useAuth();
  const navigate = useNavigate();

  const hojeBahia = useMemo(() => getBahiaDateString(), []);
  const [filtro, setFiltro] = useState<FiltroPeriodoDashboard>('30d');
  const [customInicio, setCustomInicio] = useState(() => addDaysToDateStr(hojeBahia, -13));
  const [customFim, setCustomFim] = useState(() => hojeBahia);
  const [granularidade, setGranularidade] = useState<GranularidadeGrafico>('dia');

  const [lancamentos, setLancamentos] = useState<Lancamento[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [erroCarga, setErroCarga] = useState<string | null>(null);

  // Índices ativos para inspeção interativa nos gráficos
  const [indiceSerieAtivo, setIndiceSerieAtivo] = useState<number | null>(null);
  const [indiceMesAtivo, setIndiceMesAtivo] = useState<number | null>(null);
  const [indiceDividaAtivo, setIndiceDividaAtivo] = useState<number | null>(null);

  useEffect(() => {
    if (!comercio || usuario?.perfil !== 'dono') return;
    setCarregando(true);
    setErroCarga(null);
    const unsub = observarLancamentosComercio(
      comercio.id,
      (lista) => {
        setLancamentos(lista);
        setCarregando(false);
      },
      (err) => {
        console.error('Erro ao carregar lançamentos no dashboard:', err);
        setErroCarga('Não foi possível carregar os lançamentos em tempo real.');
        setCarregando(false);
      }
    );
    return unsub;
  }, [comercio, usuario]);

  const dados = useMemo(
    () =>
      calcularDashboardMercado({
        lancamentos,
        clientes,
        produtos,
        filtro,
        customInicio,
        customFim,
      }),
    [lancamentos, clientes, produtos, filtro, customInicio, customFim]
  );

  // Reset seleções de tooltip ao trocar filtro/granularidade
  useEffect(() => {
    setIndiceSerieAtivo(null);
    setIndiceDividaAtivo(null);
  }, [filtro, customInicio, customFim, granularidade]);

  if (usuario && usuario.perfil !== 'dono') {
    return <Navigate to="/" replace />;
  }

  if (!comercio || !usuario) return null;

  const serieAtual = dados.serieVendas[granularidade];
  const maxValorSerie = Math.max(
    1,
    ...serieAtual.map((p) => Math.max(p.vendasCentavos, p.recebidoCentavos))
  );
  const pontoSerieSelecionado =
    indiceSerieAtivo !== null && serieAtual[indiceSerieAtivo]
      ? serieAtual[indiceSerieAtivo]
      : serieAtual[serieAtual.length - 1] ?? null;

  const maxValorMensal = Math.max(
    1,
    ...dados.comparativoMensal.map((m) => Math.max(m.faturamentoCentavos, m.recebidoCentavos))
  );
  const mesSelecionado =
    indiceMesAtivo !== null && dados.comparativoMensal[indiceMesAtivo]
      ? dados.comparativoMensal[indiceMesAtivo]
      : dados.comparativoMensal[dados.comparativoMensal.length - 1] ?? null;

  const maxDivida = Math.max(
    1,
    ...dados.evolucaoDividas.map((d) => d.saldoAcumuladoCentavos)
  );
  const pontoDividaSelecionado =
    indiceDividaAtivo !== null && dados.evolucaoDividas[indiceDividaAtivo]
      ? dados.evolucaoDividas[indiceDividaAtivo]
      : dados.evolucaoDividas[dados.evolucaoDividas.length - 1] ?? null;

  const maxQtdProduto = Math.max(
    1,
    ...dados.produtosMaisVendidos.map((p) => p.quantidadeVendida)
  );
  const maxDiaSemana = Math.max(
    1,
    ...dados.melhoresDiasSemana.map((d) => d.faturamentoCentavos)
  );
  const maxFaixaHorario = Math.max(
    1,
    ...dados.melhoresFaixasHorario.map((f) => f.faturamentoCentavos)
  );

  const totalPeriodoMovimento = Math.max(
    1,
    dados.kpis.faturamentoCentavos + dados.kpis.totalRecebidoCentavos
  );
  const pctRecebidoSobreMovimento = Math.round(
    (dados.kpis.totalRecebidoCentavos / totalPeriodoMovimento) * 100
  );

  const totalCarteira = Math.max(1, dados.kpis.totalPendenteCentavos);
  const pctVencidoCarteira =
    dados.kpis.totalPendenteCentavos > 0
      ? Math.round((dados.kpis.totalVencidoCentavos / totalCarteira) * 100)
      : 0;

  // Coordenadas do gráfico SVG de evolução da dívida
  const svgWidth = 640;
  const svgHeight = 200;
  const padX = 16;
  const padY = 18;
  const usableW = svgWidth - padX * 2;
  const usableH = svgHeight - padY * 2;
  const pontosDividaSvg = dados.evolucaoDividas.map((pt, idx) => {
    const x =
      dados.evolucaoDividas.length <= 1
        ? padX + usableW / 2
        : padX + (idx / (dados.evolucaoDividas.length - 1)) * usableW;
    const y = padY + usableH - (pt.saldoAcumuladoCentavos / maxDivida) * usableH;
    return { x, y, pt, idx };
  });
  const linePathDivida = pontosDividaSvg
    .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
    .join(' ');
  const areaPathDivida =
    pontosDividaSvg.length > 0
      ? `${linePathDivida} L ${pontosDividaSvg[pontosDividaSvg.length - 1].x.toFixed(1)} ${(
          padY + usableH
        ).toFixed(1)} L ${pontosDividaSvg[0].x.toFixed(1)} ${(padY + usableH).toFixed(1)} Z`
      : '';

  return (
    <div className="space-y-6">
      {/* Cabeçalho com navegação de volta para Configurações */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => navigate('/configuracoes')}
            className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-[#E4E4DF] bg-white text-[#14211E] hover:bg-slate-50 shrink-0"
            aria-label="Voltar para Configurações"
          >
            <ArrowLeft className="h-5 w-5" />
          </button>
          <div>
            <p className="text-xs font-medium text-slate-500">
              Configurações / Dashboard do Meu Mercado
            </p>
            <h1 className="text-2xl font-bold text-[#14211E]">Dashboard do Meu Mercado</h1>
          </div>
        </div>

        <div className="flex items-center gap-2 text-xs text-slate-600">
          <Calendar className="h-4 w-4 text-teal-700 shrink-0" />
          <span>Período:</span>
          <strong className="font-mono-nums text-[#14211E]">{dados.intervalo.rotulo}</strong>
          <span aria-hidden="true">·</span>
          <span>Atualização automática</span>
        </div>
      </div>

      {/* Filtros de acompanhamento */}
      <section className="rounded-2xl border border-[#E4E4DF] bg-white p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {FILTROS_PERIODO.map((item) => {
            const ativo = filtro === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setFiltro(item.id)}
                className={`min-h-[42px] rounded-xl px-3.5 py-2 text-sm font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  ativo
                    ? 'bg-teal-700 text-white'
                    : 'bg-[#F3F4F1] text-[#14211E] hover:bg-slate-200/70'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>

        {filtro === 'personalizado' && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 border-t border-[#ECECE7] pt-3">
            <div>
              <label htmlFor="dash-ini" className="block text-xs font-semibold text-slate-700">
                Data inicial
              </label>
              <input
                id="dash-ini"
                type="date"
                value={customInicio}
                max={hojeBahia}
                onChange={(e) => setCustomInicio(e.target.value)}
                className="mt-1 min-h-[44px] w-full rounded-xl border border-[#D4D4CE] bg-[#FAFAF8] px-3 font-mono-nums text-sm text-[#14211E] focus:border-teal-700 focus:bg-white focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="dash-fim" className="block text-xs font-semibold text-slate-700">
                Data final
              </label>
              <input
                id="dash-fim"
                type="date"
                value={customFim}
                max={hojeBahia}
                onChange={(e) => setCustomFim(e.target.value)}
                className="mt-1 min-h-[44px] w-full rounded-xl border border-[#D4D4CE] bg-[#FAFAF8] px-3 font-mono-nums text-sm text-[#14211E] focus:border-teal-700 focus:bg-white focus:outline-none"
              />
            </div>
          </div>
        )}
      </section>

      {erroCarga && (
        <p className="rounded-2xl bg-red-50 px-5 py-4 text-sm font-medium text-red-800" role="alert">
          {erroCarga}
        </p>
      )}

      {/* Indicadores Financeiros (8 cards principais) */}
      {carregando ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4" aria-busy="true">
          {[1, 2, 3, 4, 5, 6, 7, 8].map((idx) => (
            <div
              key={idx}
              className="h-28 rounded-2xl border border-[#E4E4DF] bg-white p-5 animate-pulse"
            >
              <div className="h-3 w-28 rounded bg-slate-200" />
              <div className="mt-4 h-7 w-36 rounded bg-slate-200" />
            </div>
          ))}
        </div>
      ) : (
        <section aria-label="Indicadores financeiros" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="rounded-2xl border border-[#E4E4DF] bg-white p-5">
            <p className="text-sm font-medium text-slate-600">Faturamento do período</p>
            <p className="mt-1.5 font-mono-nums text-2xl sm:text-3xl font-bold text-[#14211E]">
              {formatCentavos(dados.kpis.faturamentoCentavos)}
            </p>
            <p className="mt-2 text-xs text-slate-600">
              {dados.saude.comparacaoPeriodo.percentual !== null ? (
                <span
                  className={`font-mono-nums font-semibold ${
                    dados.saude.comparacaoPeriodo.direcao === 'crescimento'
                      ? 'text-teal-800'
                      : dados.saude.comparacaoPeriodo.direcao === 'queda'
                      ? 'text-red-700'
                      : 'text-slate-700'
                  }`}
                >
                  {dados.saude.comparacaoPeriodo.percentual >= 0
                    ? `+${dados.saude.comparacaoPeriodo.percentual}%`
                    : `${dados.saude.comparacaoPeriodo.percentual}%`}
                </span>
              ) : (
                <span>Sem base anterior</span>
              )}{' '}
              · vs período anterior
            </p>
          </div>

          <div className="rounded-2xl border border-[#E4E4DF] bg-white p-5">
            <p className="text-sm font-medium text-slate-600">Total de vendas</p>
            <p className="mt-1.5 font-mono-nums text-2xl sm:text-3xl font-bold text-[#14211E]">
              {dados.kpis.totalVendas}
            </p>
            <p className="mt-2 text-xs text-slate-600">
              Ticket médio:{' '}
              <span className="font-mono-nums font-semibold text-[#14211E]">
                {formatCentavos(dados.kpis.ticketMedioCentavos)}
              </span>
            </p>
          </div>

          <div className="rounded-2xl border border-[#E4E4DF] bg-white p-5">
            <p className="text-sm font-medium text-slate-600">Total recebido</p>
            <p className="mt-1.5 font-mono-nums text-2xl sm:text-3xl font-bold text-teal-800">
              {formatCentavos(dados.kpis.totalRecebidoCentavos)}
            </p>
            <p className="mt-2 text-xs text-slate-600 font-mono-nums">
              Din {formatCentavos(dados.kpis.recebidoDinheiroCentavos)} · Pix{' '}
              {formatCentavos(dados.kpis.recebidoPixCentavos)}
            </p>
          </div>

          <div className="rounded-2xl border border-[#E4E4DF] bg-white p-5">
            <p className="text-sm font-medium text-slate-600">Valores pendentes (fiado)</p>
            <p className="mt-1.5 font-mono-nums text-2xl sm:text-3xl font-bold text-[#14211E]">
              {formatCentavos(dados.kpis.totalPendenteCentavos)}
            </p>
            <p className="mt-2 text-xs text-slate-600">
              A vencer:{' '}
              <span className="font-mono-nums font-semibold text-[#14211E]">
                {formatCentavos(dados.kpis.totalAVencerCentavos)}
              </span>
            </p>
          </div>

          <div className="rounded-2xl border border-[#E4E4DF] bg-white p-5">
            <p className="text-sm font-medium text-slate-600">Dívidas vencidas</p>
            <p
              className={`mt-1.5 font-mono-nums text-2xl sm:text-3xl font-bold ${
                dados.kpis.totalVencidoCentavos > 0 ? 'text-red-700' : 'text-[#14211E]'
              }`}
            >
              {formatCentavos(dados.kpis.totalVencidoCentavos)}
            </p>
            <p className="mt-2 text-xs text-slate-600">
              <span className="font-mono-nums">{pctVencidoCarteira}%</span> do saldo pendente
            </p>
          </div>

          <div className="rounded-2xl border border-[#E4E4DF] bg-white p-5">
            <p className="text-sm font-medium text-slate-600">Lucro estimado</p>
            <p className="mt-1.5 text-xl sm:text-2xl font-bold text-slate-500">
              Sem custos
            </p>
            <p className="mt-2 text-xs text-slate-500">
              Cadastro atual não possui preço de custo nos produtos.
            </p>
          </div>

          <div className="rounded-2xl border border-[#E4E4DF] bg-white p-5">
            <p className="text-sm font-medium text-slate-600">Clientes ativos</p>
            <p className="mt-1.5 font-mono-nums text-2xl sm:text-3xl font-bold text-[#14211E]">
              {dados.kpis.clientesAtivos}
            </p>
            <p className="mt-2 text-xs text-slate-600">
              Com cadastro ativo no mercado
            </p>
          </div>

          <div className="rounded-2xl border border-[#E4E4DF] bg-white p-5">
            <p className="text-sm font-medium text-slate-600">Clientes atrasados</p>
            <p
              className={`mt-1.5 font-mono-nums text-2xl sm:text-3xl font-bold ${
                dados.kpis.clientesComAtraso > 0 ? 'text-red-700' : 'text-teal-800'
              }`}
            >
              {dados.kpis.clientesComAtraso}
            </p>
            <p className="mt-2 text-xs text-slate-600">
              {dados.kpis.clientesComAtraso > 0 ? (
                <Link to="/cobranca" className="font-semibold text-teal-800 hover:underline">
                  Abrir cobrança manual
                </Link>
              ) : (
                'Todos os clientes em dia'
              )}
            </p>
          </div>
        </section>
      )}

      {/* Resumo da Saúde Financeira: Como está meu mercado? */}
      <section className="rounded-2xl border border-[#E4E4DF] bg-white p-5 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#ECECE7] pb-3">
          <div>
            <h2 className="text-xl font-bold text-[#14211E]">Como está meu mercado?</h2>
            <p className="text-sm text-slate-600">
              Leitura direta da saúde das vendas, recebimentos e inadimplência com base nos seus lançamentos reais.
            </p>
          </div>
          {dados.saude.alertasVencidos.ativo && (
            <Link
              to="/cobranca"
              className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-xl bg-red-700 px-4 py-2 text-sm font-semibold text-white hover:bg-red-800 whitespace-nowrap shrink-0"
            >
              <AlertTriangle className="h-4 w-4" />
              <span>Cobrar atrasados</span>
            </Link>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-5 divide-y md:divide-y-0 md:divide-x divide-[#ECECE7]">
          {/* Situação das vendas */}
          <div className="pt-3 md:pt-0 md:pr-4 space-y-1.5">
            <p className="text-xs font-semibold text-slate-500">Situação das vendas</p>
            <p className="text-base font-bold text-[#14211E]">
              {dados.saude.situacaoVendas.titulo}
            </p>
            <p className="text-sm text-slate-600">{dados.saude.situacaoVendas.descricao}</p>
          </div>

          {/* Situação dos recebimentos */}
          <div className="pt-3 md:pt-0 md:px-4 space-y-1.5">
            <p className="text-xs font-semibold text-slate-500">Situação dos recebimentos</p>
            <p
              className={`text-base font-bold ${
                dados.saude.situacaoRecebimentos.nivel === 'positivo'
                  ? 'text-teal-800'
                  : dados.saude.situacaoRecebimentos.nivel === 'atencao'
                  ? 'text-amber-800'
                  : 'text-[#14211E]'
              }`}
            >
              {dados.saude.situacaoRecebimentos.titulo}
            </p>
            <p className="text-sm text-slate-600">{dados.saude.situacaoRecebimentos.descricao}</p>
          </div>

          {/* Nível de inadimplência */}
          <div className="pt-3 md:pt-0 md:px-4 space-y-1.5">
            <p className="text-xs font-semibold text-slate-500">Nível de inadimplência</p>
            <p
              className={`text-base font-bold ${
                dados.saude.inadimplencia.nivel === 'alto'
                  ? 'text-red-700'
                  : dados.saude.inadimplencia.nivel === 'atencao'
                  ? 'text-amber-800'
                  : 'text-teal-800'
              }`}
            >
              {dados.saude.inadimplencia.rotulo}
            </p>
            <p className="text-sm text-slate-600">{dados.saude.inadimplencia.descricao}</p>
          </div>

          {/* Comparativo com período anterior */}
          <div className="pt-3 md:pt-0 md:pl-4 space-y-1.5">
            <p className="text-xs font-semibold text-slate-500">Relação ao período anterior</p>
            <div className="flex items-center gap-1.5">
              {dados.saude.comparacaoPeriodo.direcao === 'crescimento' ? (
                <ArrowUpRight className="h-5 w-5 text-teal-700 shrink-0" />
              ) : dados.saude.comparacaoPeriodo.direcao === 'queda' ? (
                <ArrowDownRight className="h-5 w-5 text-red-700 shrink-0" />
              ) : (
                <Minus className="h-5 w-5 text-slate-500 shrink-0" />
              )}
              <p
                className={`text-base font-bold ${
                  dados.saude.comparacaoPeriodo.direcao === 'crescimento'
                    ? 'text-teal-800'
                    : dados.saude.comparacaoPeriodo.direcao === 'queda'
                    ? 'text-red-700'
                    : 'text-[#14211E]'
                }`}
              >
                {dados.saude.comparacaoPeriodo.direcao === 'crescimento'
                  ? 'Em alta'
                  : dados.saude.comparacaoPeriodo.direcao === 'queda'
                  ? 'Em queda'
                  : dados.saude.comparacaoPeriodo.direcao === 'estavel'
                  ? 'Estável'
                  : 'Sem base'}
              </p>
            </div>
            <p className="text-sm text-slate-600">{dados.saude.comparacaoPeriodo.descricao}</p>
          </div>
        </div>

        {/* Alertas de atenção para dívidas vencidas */}
        {dados.saude.alertasVencidos.ativo ? (
          <div className="border-t border-[#ECECE7] pt-4 space-y-2.5">
            <div className="flex items-start gap-2.5 text-red-800">
              <AlertTriangle className="h-5 w-5 shrink-0 mt-0.5" />
              <p className="text-sm font-semibold">{dados.saude.alertasVencidos.mensagem}</p>
            </div>
            <ul className="divide-y divide-[#F0F0EC]">
              {dados.saude.alertasVencidos.topClientesAtrasados.map((cli) => (
                <li
                  key={cli.id}
                  className="flex items-center justify-between gap-3 py-2 text-sm"
                >
                  <Link
                    to={`/clientes/${cli.id}`}
                    className="font-semibold text-[#14211E] hover:text-teal-800 hover:underline truncate"
                  >
                    {cli.nome}
                  </Link>
                  <span className="font-mono-nums font-bold text-red-700 shrink-0">
                    {formatCentavos(cli.valorVencidoCentavos)} vencido
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <div className="border-t border-[#ECECE7] pt-4 flex items-center gap-2 text-sm text-teal-800 font-medium">
            <CheckCircle2 className="h-5 w-5 shrink-0" />
            <span>{dados.saude.alertasVencidos.mensagem}</span>
          </div>
        )}
      </section>

      {/* Gráficos principais: Vendas por Dia/Semana/Mês + Recebido vs Pendente */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        {/* 1. Vendas por dia, semana e mês */}
        <section className="lg:col-span-7 rounded-2xl border border-[#E4E4DF] bg-white p-5 sm:p-6 flex flex-col justify-between space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <BarChart3 className="h-5 w-5 text-teal-700 shrink-0" />
              <div>
                <h2 className="text-lg font-bold text-[#14211E]">Vendas e recebimentos</h2>
                <p className="text-xs text-slate-600">Toque ou passe o mouse nas barras para ver os valores</p>
              </div>
            </div>

            <div className="flex items-center gap-1 rounded-xl bg-[#F3F4F1] p-1">
              {(
                [
                  { id: 'dia', label: 'Dia' },
                  { id: 'semana', label: 'Semana' },
                  { id: 'mes', label: 'Mês' },
                ] as const
              ).map((g) => (
                <button
                  key={g.id}
                  type="button"
                  onClick={() => setGranularidade(g.id)}
                  className={`min-h-[38px] rounded-lg px-3 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                    granularidade === g.id
                      ? 'bg-white text-[#14211E] shadow-xs'
                      : 'text-slate-600 hover:text-[#14211E]'
                  }`}
                >
                  {g.label}
                </button>
              ))}
            </div>
          </div>

          {serieAtual.length === 0 ? (
            <p className="py-10 text-center text-sm text-slate-600">
              Nenhuma venda ou pagamento registrado neste intervalo.
            </p>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 border-y border-[#ECECE7] py-2.5 text-xs">
                <div className="flex items-center gap-4">
                  <span className="inline-flex items-center gap-1.5 text-[#14211E] font-medium">
                    <span className="h-2.5 w-2.5 rounded-xs bg-teal-700 inline-block" />
                    Vendas
                  </span>
                  <span className="inline-flex items-center gap-1.5 text-[#14211E] font-medium">
                    <span className="h-2.5 w-2.5 rounded-xs bg-slate-400 inline-block" />
                    Recebido
                  </span>
                </div>
                {pontoSerieSelecionado && (
                  <p className="font-mono-nums text-xs text-[#14211E]">
                    <strong>{pontoSerieSelecionado.rotulo}</strong> · Vendas:{' '}
                    <strong>{formatCentavos(pontoSerieSelecionado.vendasCentavos)}</strong> (
                    {pontoSerieSelecionado.quantidadeVendas}) · Recebido:{' '}
                    <strong className="text-teal-800">
                      {formatCentavos(pontoSerieSelecionado.recebidoCentavos)}
                    </strong>
                  </p>
                )}
              </div>

              <div className="overflow-x-auto pb-1">
                <div
                  className="flex items-end gap-2 h-48 min-w-full"
                  style={{ minWidth: serieAtual.length > 14 ? `${serieAtual.length * 36}px` : undefined }}
                >
                  {serieAtual.map((pt, idx) => {
                    const hVendas = Math.max(
                      pt.vendasCentavos > 0 ? 6 : 2,
                      Math.round((pt.vendasCentavos / maxValorSerie) * 144)
                    );
                    const hRecebido = Math.max(
                      pt.recebidoCentavos > 0 ? 6 : 2,
                      Math.round((pt.recebidoCentavos / maxValorSerie) * 144)
                    );
                    const selecionado = indiceSerieAtivo === idx;
                    return (
                      <button
                        key={pt.chave}
                        type="button"
                        onClick={() => setIndiceSerieAtivo(idx)}
                        onMouseEnter={() => setIndiceSerieAtivo(idx)}
                        className={`flex-1 min-w-[28px] flex flex-col items-center justify-end gap-1.5 rounded-lg p-1 transition-colors ${
                          selecionado ? 'bg-teal-50/70' : 'hover:bg-[#FAFAF8]'
                        }`}
                        aria-label={`${pt.rotulo}: vendas ${formatCentavos(
                          pt.vendasCentavos
                        )}, recebido ${formatCentavos(pt.recebidoCentavos)}`}
                      >
                        <div className="flex items-end gap-1 h-36">
                          <div
                            className="w-2.5 sm:w-3 rounded-t bg-teal-700 transition-all"
                            style={{ height: `${hVendas}px` }}
                          />
                          <div
                            className="w-2.5 sm:w-3 rounded-t bg-slate-400 transition-all"
                            style={{ height: `${hRecebido}px` }}
                          />
                        </div>
                        <span className="font-mono-nums text-[10px] text-slate-500 whitespace-nowrap">
                          {pt.rotulo}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </>
          )}
        </section>

        {/* 2. Recebidos vs Pendentes e Meios de Pagamento */}
        <section className="lg:col-span-5 rounded-2xl border border-[#E4E4DF] bg-white p-5 sm:p-6 space-y-5">
          <div>
            <h2 className="text-lg font-bold text-[#14211E]">Recebido vs pendente</h2>
            <p className="text-xs text-slate-600">
              Proporção do caixa no período e situação da carteira em aberto
            </p>
          </div>

          {/* Barra 1: Movimento do período */}
          <div className="space-y-2">
            <div className="flex justify-between text-sm">
              <span className="font-medium text-slate-600">Movimento do período</span>
              <span className="font-mono-nums font-semibold text-[#14211E]">
                {pctRecebidoSobreMovimento}% recebido
              </span>
            </div>
            <div className="h-3.5 w-full overflow-hidden rounded-full bg-slate-200 flex">
              <div
                className="bg-teal-700 transition-all"
                style={{
                  width: `${
                    dados.kpis.totalRecebidoCentavos === 0 && dados.kpis.faturamentoCentavos === 0
                      ? 0
                      : pctRecebidoSobreMovimento
                  }%`,
                }}
              />
            </div>
            <div className="flex justify-between text-xs text-slate-600 font-mono-nums">
              <span>Recebido: {formatCentavos(dados.kpis.totalRecebidoCentavos)}</span>
              <span>Vendido: {formatCentavos(dados.kpis.faturamentoCentavos)}</span>
            </div>
          </div>

          {/* Barra 2: Carteira pendente atual */}
          <div className="space-y-2 border-t border-[#ECECE7] pt-4">
            <div className="flex justify-between text-sm">
              <span className="font-medium text-slate-600">Saldo fiado em aberto hoje</span>
              <span className="font-mono-nums font-semibold text-[#14211E]">
                {formatCentavos(dados.kpis.totalPendenteCentavos)}
              </span>
            </div>
            <div className="h-3.5 w-full overflow-hidden rounded-full bg-teal-100 flex">
              <div
                className="bg-red-600 transition-all"
                style={{ width: `${pctVencidoCarteira}%` }}
              />
            </div>
            <div className="flex justify-between text-xs font-mono-nums">
              <span className="text-red-700 font-semibold">
                Vencido: {formatCentavos(dados.kpis.totalVencidoCentavos)} ({pctVencidoCarteira}%)
              </span>
              <span className="text-teal-800">
                A vencer: {formatCentavos(dados.kpis.totalAVencerCentavos)}
              </span>
            </div>
          </div>

          {/* Formas de recebimento no período */}
          <div className="space-y-2 border-t border-[#ECECE7] pt-4">
            <p className="text-xs font-semibold text-slate-500">Recebimentos por forma</p>
            <ul className="divide-y divide-[#F0F0EC] text-sm">
              <li className="flex justify-between py-2">
                <span className="text-slate-700">Dinheiro</span>
                <span className="font-mono-nums font-semibold text-[#14211E]">
                  {formatCentavos(dados.kpis.recebidoDinheiroCentavos)}
                </span>
              </li>
              <li className="flex justify-between py-2">
                <span className="text-slate-700">Pix</span>
                <span className="font-mono-nums font-semibold text-teal-800">
                  {formatCentavos(dados.kpis.recebidoPixCentavos)}
                </span>
              </li>
              <li className="flex justify-between py-2">
                <span className="text-slate-700">Débito</span>
                <span className="font-mono-nums font-semibold text-[#14211E]">
                  {formatCentavos(dados.kpis.recebidoDebitoCentavos)}
                </span>
              </li>
            </ul>
          </div>
        </section>
      </div>

      {/* Comparativo Mensal (6 meses) + Evolução das Dívidas */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        {/* 3. Comparativo entre meses */}
        <section className="lg:col-span-6 rounded-2xl border border-[#E4E4DF] bg-white p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <TrendingUp className="h-5 w-5 text-teal-700 shrink-0" />
              <div>
                <h2 className="text-lg font-bold text-[#14211E]">Comparativo entre meses</h2>
                <p className="text-xs text-slate-600">Últimos 6 meses de faturamento vs recebido</p>
              </div>
            </div>
            {mesSelecionado && (
              <p className="font-mono-nums text-xs text-[#14211E]">
                <strong>{mesSelecionado.rotulo}</strong>: {formatCentavos(mesSelecionado.faturamentoCentavos)}
              </p>
            )}
          </div>

          <div className="flex items-end gap-3 h-48 pt-2">
            {dados.comparativoMensal.map((m, idx) => {
              const hFat = Math.max(
                m.faturamentoCentavos > 0 ? 6 : 2,
                Math.round((m.faturamentoCentavos / maxValorMensal) * 144)
              );
              const hRec = Math.max(
                m.recebidoCentavos > 0 ? 6 : 2,
                Math.round((m.recebidoCentavos / maxValorMensal) * 144)
              );
              const selecionado = indiceMesAtivo === idx;
              return (
                <button
                  key={m.mesChave}
                  type="button"
                  onClick={() => setIndiceMesAtivo(idx)}
                  onMouseEnter={() => setIndiceMesAtivo(idx)}
                  className={`flex-1 flex flex-col items-center justify-end gap-1.5 rounded-lg p-1.5 transition-colors ${
                    selecionado ? 'bg-teal-50/70' : 'hover:bg-[#FAFAF8]'
                  }`}
                >
                  <div className="flex items-end gap-1 h-36">
                    <div
                      className="w-3 sm:w-4 rounded-t bg-teal-700"
                      style={{ height: `${hFat}px` }}
                    />
                    <div
                      className="w-3 sm:w-4 rounded-t bg-slate-400"
                      style={{ height: `${hRec}px` }}
                    />
                  </div>
                  <span className="font-mono-nums text-[11px] font-medium text-slate-600 whitespace-nowrap">
                    {m.rotulo}
                  </span>
                </button>
              );
            })}
          </div>
        </section>

        {/* 4. Evolução das dívidas dos clientes */}
        <section className="lg:col-span-6 rounded-2xl border border-[#E4E4DF] bg-white p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Users className="h-5 w-5 text-teal-700 shrink-0" />
              <div>
                <h2 className="text-lg font-bold text-[#14211E]">Evolução das dívidas</h2>
                <p className="text-xs text-slate-600">Saldo líquido acumulado no fiado ao longo do período</p>
              </div>
            </div>
            {pontoDividaSelecionado && (
              <p className="font-mono-nums text-xs text-[#14211E]">
                <strong>{pontoDividaSelecionado.rotulo}</strong>:{' '}
                <strong>{formatCentavos(pontoDividaSelecionado.saldoAcumuladoCentavos)}</strong>
              </p>
            )}
          </div>

          {dados.evolucaoDividas.length === 0 ? (
            <p className="py-10 text-center text-sm text-slate-600">
              Sem histórico de movimentação para traçar evolução neste período.
            </p>
          ) : (
            <div className="space-y-2">
              <svg
                viewBox={`0 0 ${svgWidth} ${svgHeight}`}
                className="w-full h-44 overflow-visible"
                role="img"
                aria-label="Gráfico de evolução das dívidas dos clientes"
              >
                <defs>
                  <linearGradient id="gradDivida" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#0f766e" stopOpacity="0.22" />
                    <stop offset="100%" stopColor="#0f766e" stopOpacity="0.02" />
                  </linearGradient>
                </defs>
                {/* Linha base */}
                <line
                  x1={padX}
                  y1={padY + usableH}
                  x2={svgWidth - padX}
                  y2={padY + usableH}
                  stroke="#E4E4DF"
                  strokeWidth="1"
                />
                {areaPathDivida && <path d={areaPathDivida} fill="url(#gradDivida)" />}
                {linePathDivida && (
                  <path
                    d={linePathDivida}
                    fill="none"
                    stroke="#0f766e"
                    strokeWidth="2.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                )}
                {pontosDividaSvg.map((item) => {
                  const ativo =
                    indiceDividaAtivo === item.idx ||
                    (indiceDividaAtivo === null && item.idx === pontosDividaSvg.length - 1);
                  return (
                    <g key={item.pt.dataStr}>
                      <circle
                        cx={item.x}
                        cy={item.y}
                        r={ativo ? 5 : 3}
                        fill={ativo ? '#0f766e' : '#ffffff'}
                        stroke="#0f766e"
                        strokeWidth="2"
                      />
                      <circle
                        cx={item.x}
                        cy={item.y}
                        r={14}
                        fill="transparent"
                        className="cursor-pointer"
                        onClick={() => setIndiceDividaAtivo(item.idx)}
                        onMouseEnter={() => setIndiceDividaAtivo(item.idx)}
                      />
                    </g>
                  );
                })}
              </svg>
              <div className="flex justify-between font-mono-nums text-[11px] text-slate-500">
                <span>{dados.evolucaoDividas[0]?.rotulo}</span>
                <span>
                  {dados.evolucaoDividas[Math.floor(dados.evolucaoDividas.length / 2)]?.rotulo}
                </span>
                <span>{dados.evolucaoDividas[dados.evolucaoDividas.length - 1]?.rotulo}</span>
              </div>
            </div>
          )}
        </section>
      </div>

      {/* Produtos mais vendidos + Melhores períodos de vendas */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        {/* 5. Produtos mais vendidos */}
        <section className="lg:col-span-6 rounded-2xl border border-[#E4E4DF] bg-white p-5 sm:p-6 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Package className="h-5 w-5 text-teal-700 shrink-0" />
              <div>
                <h2 className="text-lg font-bold text-[#14211E]">Produtos mais vendidos</h2>
                <p className="text-xs text-slate-600">
                  Baseado nos itens anotados nas compras do período
                </p>
              </div>
            </div>
            <span className="font-mono-nums text-xs text-slate-500">
              {produtos.filter((p) => p.ativo).length} no catálogo
            </span>
          </div>

          {dados.produtosMaisVendidos.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[#D4D4CE] bg-[#FAFAF8] p-5 text-center space-y-2">
              <p className="text-sm text-slate-600">
                Nenhuma compra com produtos discriminados neste período.
              </p>
              <Link
                to="/nova-compra"
                className="inline-flex min-h-[42px] items-center justify-center rounded-xl bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800"
              >
                Registrar compra com produtos
              </Link>
            </div>
          ) : (
            <ul className="space-y-3">
              {dados.produtosMaisVendidos.map((prod) => {
                const larguraPct = Math.max(
                  8,
                  Math.round((prod.quantidadeVendida / maxQtdProduto) * 100)
                );
                return (
                  <li key={prod.nome} className="space-y-1">
                    <div className="flex items-baseline justify-between gap-3 text-sm">
                      <span className="font-semibold text-[#14211E] truncate">
                        {prod.nome}
                      </span>
                      <span className="font-mono-nums text-xs text-slate-600 shrink-0">
                        <strong className="text-[#14211E]">{prod.quantidadeVendida} un.</strong>
                        {prod.valorEstimadoCentavos
                          ? ` · ~${formatCentavos(prod.valorEstimadoCentavos)}`
                          : ''}
                      </span>
                    </div>
                    <div className="h-2.5 w-full rounded-full bg-[#F3F4F1] overflow-hidden">
                      <div
                        className="h-full rounded-full bg-teal-700"
                        style={{ width: `${larguraPct}%` }}
                      />
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {/* 6. Melhores períodos de vendas */}
        <section className="lg:col-span-6 rounded-2xl border border-[#E4E4DF] bg-white p-5 sm:p-6 space-y-4">
          <div className="flex items-center gap-2">
            <Clock className="h-5 w-5 text-teal-700 shrink-0" />
            <div>
              <h2 className="text-lg font-bold text-[#14211E]">Melhores períodos de vendas</h2>
              <p className="text-xs text-slate-600">
                Dias da semana e horários com maior movimento
              </p>
            </div>
          </div>

          {dados.kpis.totalVendas === 0 ? (
            <p className="py-10 text-center text-sm text-slate-600">
              Sem vendas no período selecionado para identificar horários de pico.
            </p>
          ) : (
            <div className="space-y-5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 border-y border-[#ECECE7] py-3">
                <div>
                  <p className="text-xs text-slate-500">Melhor dia da semana</p>
                  <p className="text-base font-bold text-[#14211E]">
                    {dados.melhorDiaSemana?.rotulo}{' '}
                    <span className="font-mono-nums text-sm font-semibold text-teal-800">
                      · {formatCentavos(dados.melhorDiaSemana?.faturamentoCentavos ?? 0)}
                    </span>
                  </p>
                </div>
                <div>
                  <p className="text-xs text-slate-500">Melhor turno</p>
                  <p className="text-base font-bold text-[#14211E]">
                    {dados.melhorFaixaHorario?.rotulo}{' '}
                    <span className="font-mono-nums text-sm font-semibold text-teal-800">
                      · {dados.melhorFaixaHorario?.quantidadeVendas ?? 0} venda(s)
                    </span>
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                <div className="space-y-2">
                  <p className="text-xs font-semibold text-slate-500">Por dia da semana</p>
                  <ul className="space-y-2">
                    {dados.melhoresDiasSemana.map((dia) => {
                      const pct = Math.round((dia.faturamentoCentavos / maxDiaSemana) * 100);
                      return (
                        <li key={dia.rotulo} className="flex items-center gap-2 text-xs">
                          <span className="w-8 font-semibold text-slate-700 shrink-0">
                            {dia.rotulo}
                          </span>
                          <div className="flex-1 h-2 rounded-full bg-[#F3F4F1] overflow-hidden">
                            <div
                              className="h-full rounded-full bg-teal-700"
                              style={{ width: `${dia.faturamentoCentavos > 0 ? Math.max(6, pct) : 0}%` }}
                            />
                          </div>
                          <span className="font-mono-nums text-slate-600 w-20 text-right shrink-0">
                            {formatCentavos(dia.faturamentoCentavos)}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                </div>

                <div className="space-y-2">
                  <p className="text-xs font-semibold text-slate-500">Por faixa de horário</p>
                  <ul className="space-y-2.5">
                    {dados.melhoresFaixasHorario.map((faixa) => {
                      const pct = Math.round((faixa.faturamentoCentavos / maxFaixaHorario) * 100);
                      return (
                        <li key={faixa.rotulo} className="space-y-1 text-xs">
                          <div className="flex justify-between gap-2">
                            <span className="font-medium text-slate-700">{faixa.rotulo}</span>
                            <span className="font-mono-nums font-semibold text-[#14211E]">
                              {faixa.quantidadeVendas} · {formatCentavos(faixa.faturamentoCentavos)}
                            </span>
                          </div>
                          <div className="h-2 rounded-full bg-[#F3F4F1] overflow-hidden">
                            <div
                              className="h-full rounded-full bg-teal-700"
                              style={{
                                width: `${faixa.faturamentoCentavos > 0 ? Math.max(6, pct) : 0}%`,
                              }}
                            />
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
