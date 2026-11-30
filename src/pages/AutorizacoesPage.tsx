import React, { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Clock,
  Lock,
  MessageCircle,
  ShieldCheck,
  X,
  XCircle,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import {
  buildWhatsAppUrl,
  formatCentavos,
  gerarMensagemWhatsAppSolicitacaoAutorizacao,
  motivoBloqueioWhatsApp,
  podeEnviarWhatsApp,
  type SolicitacaoAutorizacao,
} from '../lib/businessRules';
import {
  aprovarSolicitacaoAutorizacao,
  concluirCompraComAutorizacao,
  recusarSolicitacaoAutorizacao,
} from '../lib/firestoreService';
import { ComprovanteCard, type ComprovanteDados } from '../components/ComprovanteCard';

function formatarDataHoraBR(date?: Date | null): string {
  if (!date || Number.isNaN(date.getTime()) || date.getTime() === 0) return '—';
  return date.toLocaleString('pt-BR', {
    timeZone: 'America/Bahia',
    dateStyle: 'short',
    timeStyle: 'short',
  });
}

function labelStatus(status: SolicitacaoAutorizacao['status']): string {
  switch (status) {
    case 'pendente':
      return 'Aguardando autorização';
    case 'aprovada':
      return 'Autorizada pelo dono';
    case 'recusada':
      return 'Recusada pelo dono';
    case 'concluida':
      return 'Compra concluída';
  }
}

export const AutorizacoesPage: React.FC = () => {
  const { usuario, comercio, clientes, solicitacoesAutorizacao } = useAuth();
  const navigate = useNavigate();

  const [aba, setAba] = useState<'pendentes' | 'historico'>('pendentes');
  const [aprovandoAlvo, setAprovandoAlvo] = useState<SolicitacaoAutorizacao | null>(null);
  const [pinInput, setPinInput] = useState('');
  const [erroPin, setErroPin] = useState<string | null>(null);
  const [processandoPin, setProcessandoPin] = useState(false);

  const [recusandoAlvo, setRecusandoAlvo] = useState<SolicitacaoAutorizacao | null>(null);
  const [motivoRecusa, setMotivoRecusa] = useState('');
  const [processandoRecusa, setProcessandoRecusa] = useState(false);

  const [finalizandoId, setFinalizandoId] = useState<string | null>(null);
  const [erroGeral, setErroGeral] = useState<string | null>(null);
  const [msgSucesso, setMsgSucesso] = useState<string | null>(null);
  const [comprovante, setComprovante] = useState<ComprovanteDados | null>(null);

  const isDono = usuario?.perfil === 'dono';

  const pendentes = useMemo(
    () =>
      solicitacoesAutorizacao.filter((s) =>
        isDono ? s.status === 'pendente' : s.status === 'pendente' || (s.status === 'aprovada' && !s.usada)
      ),
    [solicitacoesAutorizacao, isDono]
  );

  const historico = useMemo(
    () =>
      solicitacoesAutorizacao.filter((s) =>
        isDono ? s.status !== 'pendente' : s.status === 'recusada' || s.status === 'concluida'
      ),
    [solicitacoesAutorizacao, isDono]
  );

  if (!usuario || !comercio) return null;

  const temWhatsAppDono = Boolean((comercio.whatsappContato || '').trim());

  const handleConfirmarAprovacaoPin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!aprovandoAlvo) return;
    setErroPin(null);
    setMsgSucesso(null);

    if (!/^\d{4}$/.test(pinInput)) {
      setErroPin('Digite o PIN de 4 dígitos do proprietário.');
      return;
    }

    setProcessandoPin(true);
    try {
      await aprovarSolicitacaoAutorizacao({
        solicitacaoId: aprovandoAlvo.id,
        comercioId: comercio.id,
        clienteId: aprovandoAlvo.clienteId,
        clienteNome: aprovandoAlvo.clienteNome,
        valorCompraCentavos: aprovandoAlvo.valorCompra,
        pin4: pinInput,
        donoNome: usuario.nome,
        uid: usuario.uid,
      });
      setMsgSucesso(
        `Compra de ${formatCentavos(aprovandoAlvo.valorCompra)} para ${aprovandoAlvo.clienteNome} autorizada. A atendente já pode finalizar somente esta compra.`
      );
      setPinInput('');
      setAprovandoAlvo(null);
    } catch (err) {
      setErroPin(err instanceof Error ? err.message : 'PIN incorreto ou erro ao autorizar.');
    } finally {
      setProcessandoPin(false);
    }
  };

  const handleConfirmarRecusa = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!recusandoAlvo) return;
    setErroGeral(null);
    setMsgSucesso(null);
    setProcessandoRecusa(true);
    try {
      await recusarSolicitacaoAutorizacao({
        solicitacaoId: recusandoAlvo.id,
        comercioId: comercio.id,
        clienteNome: recusandoAlvo.clienteNome,
        valorCompraCentavos: recusandoAlvo.valorCompra,
        motivoRecusa,
        donoNome: usuario.nome,
        uid: usuario.uid,
      });
      setMsgSucesso(`Solicitação de ${recusandoAlvo.clienteNome} recusada.`);
      setMotivoRecusa('');
      setRecusandoAlvo(null);
    } catch (err) {
      setErroGeral(err instanceof Error ? err.message : 'Não foi possível recusar a solicitação.');
    } finally {
      setProcessandoRecusa(false);
    }
  };

  const handleFinalizarCompraAutorizada = async (sol: SolicitacaoAutorizacao) => {
    setErroGeral(null);
    setMsgSucesso(null);
    setFinalizandoId(sol.id);
    try {
      const res = await concluirCompraComAutorizacao({
        solicitacaoId: sol.id,
        comercioId: comercio.id,
        comercioNome: comercio.nome.trim(),
        clienteId: sol.clienteId,
        valorCentavos: sol.valorCompra,
        itens: sol.itens,
        uid: usuario.uid,
      });
      const cli = clientes.find((c) => c.id === sol.clienteId);
      setComprovante({
        tipo: 'compra',
        comercioNome: comercio.nome.trim(),
        clienteNome: cli?.nome || sol.clienteNome,
        clienteWhatsapp: cli?.whatsapp || '',
        saldoAnterior: res.saldoAnterior,
        valor: sol.valorCompra,
        novoSaldo: res.novoSaldo,
        limiteCredito: res.limiteCredito,
        forma: 'fiado',
        formaLabel: 'Fiado (autorizada pelo dono)',
        itens: sol.itens || undefined,
        dataHora: new Date(),
        lancamentoId: res.lancamentoId,
        numero: res.numero,
        registradoPorNome: usuario.nome,
        offline: false,
        podeEnviarWhatsApp: cli ? podeEnviarWhatsApp(cli) : false,
        motivoBloqueioWhatsApp: cli ? motivoBloqueioWhatsApp(cli) : undefined,
      });
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Não foi possível finalizar a compra autorizada.';
      if (msg.includes('Missing or insufficient permissions') || msg.includes('PERMISSION_DENIED')) {
        setErroGeral(
          'Sem permissão no Firestore para finalizar a compra autorizada. Recarregue a página e tente novamente.'
        );
      } else if (msg.startsWith('{')) {
        try {
          const parsed = JSON.parse(msg);
          setErroGeral(String(parsed?.error || 'Não foi possível finalizar a compra autorizada.'));
        } catch {
          setErroGeral(msg);
        }
      } else {
        setErroGeral(msg);
      }
    } finally {
      setFinalizandoId(null);
    }
  };

  if (comprovante) {
    return (
      <ComprovanteCard
        dados={comprovante}
        acoesExtras={
          <>
            <button
              type="button"
              onClick={() => {
                setComprovante(null);
                navigate('/nova-compra');
              }}
              className="flex min-h-[52px] w-full items-center justify-center rounded-xl bg-teal-700 px-5 py-3 text-base font-semibold text-white hover:bg-teal-800"
            >
              Anotar outra compra
            </button>
            <button
              type="button"
              onClick={() => setComprovante(null)}
              className="flex min-h-[48px] w-full items-center justify-center rounded-xl border border-[#D4D4CE] bg-white px-5 py-3 text-base font-semibold text-[#14211E] hover:bg-slate-50"
            >
              Voltar para autorizações
            </button>
          </>
        }
      />
    );
  }

  const listaExibida = aba === 'pendentes' ? pendentes : historico;

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => navigate(-1)}
            className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-[#E4E4DF] bg-white text-[#14211E] hover:bg-slate-50"
            aria-label="Voltar"
          >
            <ArrowLeft className="h-5 w-5" />
          </button>
          <div>
            <h1 className="text-2xl font-bold text-[#14211E]">
              {isDono ? 'Autorizações acima do limite' : 'Minhas solicitações ao dono'}
            </h1>
            <p className="text-sm text-slate-600">
              {isDono
                ? 'Aprove com seu PIN ou recuse compras acima do limite solicitadas pelas atendentes.'
                : 'Acompanhe em tempo real o retorno do proprietário e finalize apenas a compra autorizada.'}
            </p>
          </div>
        </div>

        <Link
          to="/nova-compra"
          className="inline-flex min-h-[44px] items-center justify-center rounded-xl border border-[#D4D4CE] bg-white px-4 py-2 text-sm font-semibold text-[#14211E] hover:bg-slate-50"
        >
          Ir para Nova compra
        </Link>
      </div>

      {erroGeral && (
        <div className="rounded-xl bg-red-50 border border-red-200 p-4 text-sm font-medium text-red-900" role="alert">
          {erroGeral}
        </div>
      )}
      {msgSucesso && (
        <div className="rounded-xl bg-teal-50 border border-teal-200 p-4 text-sm font-medium text-teal-900">
          {msgSucesso}
        </div>
      )}

      {/* Abas Pendentes / Histórico */}
      <div className="flex border-b border-[#E4E4DF] gap-2">
        <button
          type="button"
          onClick={() => setAba('pendentes')}
          className={`min-h-[44px] px-4 py-2.5 text-base font-semibold border-b-2 transition-colors ${
            aba === 'pendentes'
              ? 'border-teal-700 text-teal-800'
              : 'border-transparent text-slate-600 hover:text-[#14211E]'
          }`}
        >
          {isDono ? 'Pendentes' : 'Em andamento'} ({pendentes.length})
        </button>
        <button
          type="button"
          onClick={() => setAba('historico')}
          className={`min-h-[44px] px-4 py-2.5 text-base font-semibold border-b-2 transition-colors ${
            aba === 'historico'
              ? 'border-teal-700 text-teal-800'
              : 'border-transparent text-slate-600 hover:text-[#14211E]'
          }`}
        >
          Histórico ({historico.length})
        </button>
      </div>

      {listaExibida.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[#D4D4CE] bg-white p-8 text-center space-y-2">
          <ShieldCheck className="mx-auto h-8 w-8 text-teal-700" />
          <p className="text-base font-semibold text-[#14211E]">
            {aba === 'pendentes'
              ? 'Nenhuma solicitação pendente no momento'
              : 'Nenhum registro no histórico de autorizações'}
          </p>
          <p className="text-sm text-slate-600">
            {aba === 'pendentes'
              ? 'Quando uma compra ultrapassar o limite do cliente, a solicitação aparecerá aqui.'
              : 'As aprovações, recusas e compras finalizadas ficam registradas aqui para consulta.'}
          </p>
        </div>
      ) : (
        <ul className="space-y-4">
          {listaExibida.map((sol) => {
            const whatsappMsg = gerarMensagemWhatsAppSolicitacaoAutorizacao({
              clienteNome: sol.clienteNome,
              valorCompraCentavos: sol.valorCompra,
              limiteDisponivelCentavos: sol.limiteDisponivel,
              excedenteCentavos: sol.excedente,
            });
            return (
              <li
                key={sol.id}
                className="rounded-2xl border border-[#E4E4DF] bg-white p-5 sm:p-6 space-y-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#ECECE7] pb-4">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      {sol.status === 'pendente' && <Clock className="h-4 w-4 text-amber-700" />}
                      {sol.status === 'aprovada' && <CheckCircle2 className="h-4 w-4 text-teal-700" />}
                      {sol.status === 'concluida' && <ShieldCheck className="h-4 w-4 text-teal-700" />}
                      {sol.status === 'recusada' && <XCircle className="h-4 w-4 text-red-700" />}
                      <span
                        className={`text-sm font-bold ${
                          sol.status === 'pendente'
                            ? 'text-amber-800'
                            : sol.status === 'recusada'
                            ? 'text-red-800'
                            : 'text-teal-800'
                        }`}
                      >
                        {labelStatus(sol.status)}
                      </span>
                      <span className="text-slate-400" aria-hidden="true">
                        ·
                      </span>
                      <span className="font-mono-nums text-xs text-slate-600">
                        {formatarDataHoraBR(sol.criadoEm)}
                      </span>
                    </div>
                    <h2 className="text-lg font-bold text-[#14211E]">{sol.clienteNome}</h2>
                    <p className="text-sm text-slate-600">
                      Solicitado por: <strong className="text-[#14211E]">{sol.atendenteNome}</strong>
                    </p>
                  </div>

                  <div className="text-left sm:text-right">
                    <p className="text-xs font-medium text-slate-500">Valor da compra</p>
                    <p className="font-mono-nums text-2xl font-extrabold text-[#14211E]">
                      {formatCentavos(sol.valorCompra)}
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 rounded-xl bg-[#F3F4F1] p-4 text-sm">
                  <div>
                    <p className="text-slate-600">Limite atual do cliente</p>
                    <p className="font-mono-nums font-bold text-[#14211E]">
                      {formatCentavos(sol.limiteCredito)}
                    </p>
                  </div>
                  <div>
                    <p className="text-slate-600">Limite disponível</p>
                    <p className="font-mono-nums font-bold text-[#14211E]">
                      {formatCentavos(sol.limiteDisponivel)}
                    </p>
                  </div>
                  <div>
                    <p className="text-slate-600">Valor excedente</p>
                    <p className="font-mono-nums font-bold text-red-700">
                      {formatCentavos(sol.excedente)}
                    </p>
                  </div>
                </div>

                {sol.itens && (
                  <p className="text-sm text-slate-700">
                    <span className="font-semibold text-[#14211E]">Itens:</span> {sol.itens}
                  </p>
                )}

                {sol.decididoEm && sol.donoNome && (
                  <p className="text-xs text-slate-600">
                    {sol.status === 'recusada' ? 'Recusada' : 'Autorizada'} por{' '}
                    <strong className="text-[#14211E]">{sol.donoNome}</strong> em{' '}
                    <span className="font-mono-nums">{formatarDataHoraBR(sol.decididoEm)}</span>
                    {sol.motivoRecusa ? ` · Motivo: ${sol.motivoRecusa}` : ''}
                  </p>
                )}

                {sol.concluidaEm && sol.status === 'concluida' && (
                  <p className="text-xs font-medium text-teal-800">
                    Compra finalizada em{' '}
                    <span className="font-mono-nums">{formatarDataHoraBR(sol.concluidaEm)}</span>
                  </p>
                )}

                {/* Ações exclusivas do Dono para solicitações pendentes */}
                {isDono && sol.status === 'pendente' && (
                  <div className="flex flex-col sm:flex-row gap-3 pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        setErroPin(null);
                        setPinInput('');
                        setAprovandoAlvo(sol);
                      }}
                      className="inline-flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-xl bg-teal-700 px-5 py-3 text-base font-semibold text-white hover:bg-teal-800"
                    >
                      <Lock className="h-4 w-4" />
                      <span>Aprovar compra com PIN</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setMotivoRecusa('');
                        setRecusandoAlvo(sol);
                      }}
                      className="inline-flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-xl border border-red-300 bg-red-50 px-5 py-3 text-base font-semibold text-red-800 hover:bg-red-100"
                    >
                      <XCircle className="h-4 w-4" />
                      <span>Recusar</span>
                    </button>
                  </div>
                )}

                {/* Ações da atendente */}
                {!isDono && sol.status === 'pendente' && (
                  <div className="space-y-2 pt-1">
                    {temWhatsAppDono && (
                      <a
                        href={buildWhatsAppUrl(comercio.whatsappContato || '', whatsappMsg)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-[#15803D] px-5 py-3 text-base font-semibold text-white hover:bg-[#166534]"
                      >
                        <MessageCircle className="h-5 w-5" />
                        <span>Avisar o dono</span>
                      </a>
                    )}
                    <p className="text-xs text-slate-500">
                      O WhatsApp envia apenas um aviso. A liberação oficial é feita pelo proprietário no sistema com PIN.
                    </p>
                  </div>
                )}

                {sol.status === 'aprovada' && !sol.usada && (
                  <div className="space-y-2 pt-1">
                    <button
                      type="button"
                      disabled={finalizandoId === sol.id}
                      onClick={() => void handleFinalizarCompraAutorizada(sol)}
                      className="inline-flex min-h-[52px] w-full items-center justify-center gap-2 rounded-xl bg-teal-700 px-5 py-3 text-base font-bold text-white hover:bg-teal-800 disabled:opacity-50"
                    >
                      <CheckCircle2 className="h-5 w-5" />
                      <span>
                        {finalizandoId === sol.id
                          ? 'Validando e finalizando...'
                          : 'Finalizar compra autorizada'}
                      </span>
                    </button>
                    <p className="text-xs text-slate-600">
                      Autorização vinculada somente a esta compra de{' '}
                      <strong className="font-mono-nums">{formatCentavos(sol.valorCompra)}</strong> para{' '}
                      <strong>{sol.clienteNome}</strong>.
                    </p>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {/* Modal de PIN exclusivo do Dono */}
      {isDono && aprovandoAlvo && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="autorizar-pin-titulo"
        >
          <div className="w-full max-w-md rounded-2xl border border-[#E4E4DF] bg-white p-6 shadow-2xl space-y-4">
            <div className="flex items-start justify-between gap-4">
              <div className="flex items-center gap-3">
                <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-amber-100 text-amber-900 shrink-0">
                  <Lock className="h-5 w-5" />
                </div>
                <div>
                  <h2 id="autorizar-pin-titulo" className="text-xl font-bold text-[#14211E]">
                    Confirmar com PIN do dono
                  </h2>
                  <p className="text-sm text-slate-600">{aprovandoAlvo.clienteNome}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setAprovandoAlvo(null)}
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100"
                aria-label="Fechar"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="rounded-xl bg-[#F3F4F1] p-4 space-y-1.5 text-sm">
              <div className="flex justify-between">
                <span className="text-slate-600">Atendente:</span>
                <strong className="text-[#14211E]">{aprovandoAlvo.atendenteNome}</strong>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-600">Valor da compra:</span>
                <strong className="font-mono-nums text-[#14211E]">
                  {formatCentavos(aprovandoAlvo.valorCompra)}
                </strong>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-600">Valor excedente:</span>
                <strong className="font-mono-nums text-red-700">
                  {formatCentavos(aprovandoAlvo.excedente)}
                </strong>
              </div>
            </div>

            {!comercio.pinHash && (
              <div className="flex items-start gap-2 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
                <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                <span>
                  Você ainda não definiu um PIN de 4 dígitos. Cadastre em{' '}
                  <Link to="/configuracoes" className="font-bold underline">
                    Configurações
                  </Link>
                  .
                </span>
              </div>
            )}

            <form onSubmit={handleConfirmarAprovacaoPin} className="space-y-4">
              <div>
                <label htmlFor="pin-aprovacao-dono" className="block text-base font-semibold text-[#14211E]">
                  PIN de 4 dígitos do proprietário
                </label>
                <input
                  id="pin-aprovacao-dono"
                  type="password"
                  inputMode="numeric"
                  maxLength={4}
                  autoFocus
                  value={pinInput}
                  onChange={(e) => setPinInput(e.target.value.replace(/\D/g, '').slice(0, 4))}
                  placeholder="••••"
                  className="mt-2 min-h-[52px] w-full rounded-xl border border-[#D4D4CE] bg-white px-4 text-center font-mono-nums text-2xl tracking-[0.6em] text-[#14211E] focus:border-teal-700 focus:outline-none"
                />
              </div>

              {erroPin && (
                <p className="rounded-xl bg-red-50 px-4 py-3 text-sm font-medium text-red-800" role="alert">
                  {erroPin}
                </p>
              )}

              <div className="flex flex-col-reverse sm:flex-row gap-3">
                <button
                  type="button"
                  onClick={() => setAprovandoAlvo(null)}
                  className="min-h-[48px] flex-1 rounded-xl border border-[#D4D4CE] bg-white px-4 py-3 text-base font-semibold text-[#14211E] hover:bg-slate-50"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={processandoPin || pinInput.length !== 4}
                  className="min-h-[48px] flex-1 rounded-xl bg-teal-700 px-4 py-3 text-base font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
                >
                  {processandoPin ? 'Validando PIN...' : 'Aprovar compra'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal de Recusa do Dono */}
      {isDono && recusandoAlvo && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="recusar-sol-titulo"
        >
          <div className="w-full max-w-md rounded-2xl border border-[#E4E4DF] bg-white p-6 shadow-2xl space-y-4">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 id="recusar-sol-titulo" className="text-xl font-bold text-[#14211E]">
                  Recusar solicitação
                </h2>
                <p className="text-sm text-slate-600">
                  {recusandoAlvo.clienteNome} · {formatCentavos(recusandoAlvo.valorCompra)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setRecusandoAlvo(null)}
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100"
                aria-label="Fechar"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleConfirmarRecusa} className="space-y-4">
              <div>
                <label htmlFor="motivo-recusa-input" className="block text-sm font-semibold text-[#14211E]">
                  Motivo da recusa (opcional)
                </label>
                <input
                  id="motivo-recusa-input"
                  type="text"
                  maxLength={300}
                  value={motivoRecusa}
                  onChange={(e) => setMotivoRecusa(e.target.value)}
                  placeholder="Ex: Aguardar pagamento da parcela em aberto"
                  className="mt-1.5 min-h-[48px] w-full rounded-xl border border-[#D4D4CE] px-4 text-base text-[#14211E] focus:border-teal-700 focus:outline-none"
                />
              </div>

              <div className="flex flex-col-reverse sm:flex-row gap-3">
                <button
                  type="button"
                  onClick={() => setRecusandoAlvo(null)}
                  className="min-h-[48px] flex-1 rounded-xl border border-[#D4D4CE] bg-white px-4 py-3 text-base font-semibold text-[#14211E] hover:bg-slate-50"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={processandoRecusa}
                  className="min-h-[48px] flex-1 rounded-xl bg-red-700 px-4 py-3 text-base font-semibold text-white hover:bg-red-800 disabled:opacity-50"
                >
                  {processandoRecusa ? 'Recusando...' : 'Confirmar recusa'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
