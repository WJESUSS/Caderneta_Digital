import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import QRCode from 'qrcode';
import { ArrowLeft, Check, CheckCircle2, Copy, QrCode, Search } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { formatCentavos, formatWhatsAppDisplay, validarPagamento } from '../lib/businessRules';
import { registrarPagamento } from '../lib/firestoreService';
import { generateIdempotencyKey } from '../lib/offlineQueue';
import { gerarPayloadPixEstatico } from '../lib/pix';

const VALORES_RAPIDOS_CENTAVOS = [500, 1000, 2000, 5000] as const;

interface PagamentoConfirmadoInfo {
  clienteNome: string;
  valorCentavos: number;
  dataHora: Date;
  novoSaldo: number;
  numero?: string;
}

export const PagamentoPixRapidoPage: React.FC = () => {
  const { clientes, comercio, usuario } = useAuth();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();

  const initialClientId = searchParams.get('clienteId') || '';
  const [clienteId, setClienteId] = useState(initialClientId);
  const [busca, setBusca] = useState('');
  const [valorSelecionado, setValorSelecionado] = useState<number | null>(null);
  const [copiaColaCopiado, setCopiaColaCopiado] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [confirmado, setConfirmado] = useState<PagamentoConfirmadoInfo | null>(null);
  const [idempotencyKey, setIdempotencyKey] = useState(() => generateIdempotencyKey('pag'));

  const qrCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const podeConfirmarRecebimento =
    usuario?.perfil === 'dono' || usuario?.perfil === 'atendente';

  const clientesComSaldo = useMemo(() => {
    const q = busca.trim().toLowerCase();
    return clientes
      .filter((c) => !c.anonimizado && c.ativo && c.saldoDevedor > 0)
      .filter((c) => {
        if (!q) return true;
        return c.nome.toLowerCase().includes(q) || c.whatsapp.includes(q);
      })
      .sort((a, b) => b.saldoDevedor - a.saldoDevedor);
  }, [clientes, busca]);

  const clienteSelecionado = useMemo(
    () => clientes.find((c) => c.id === clienteId) || null,
    [clientes, clienteId]
  );

  const pixChave = comercio?.pixChave?.trim() || '';
  const pixRecebedor = comercio?.pixRecebedor?.trim() || comercio?.nome?.trim() || 'Comércio';

  const pixPayload = useMemo(() => {
    if (!pixChave || !valorSelecionado || valorSelecionado <= 0) return '';
    return gerarPayloadPixEstatico({
      chavePix: pixChave,
      nomeRecebedor: pixRecebedor,
      valorCentavos: valorSelecionado,
    });
  }, [pixChave, pixRecebedor, valorSelecionado]);

  useEffect(() => {
    if (!pixPayload || !qrCanvasRef.current) return;
    void QRCode.toCanvas(qrCanvasRef.current, pixPayload, {
      width: 240,
      margin: 4,
      errorCorrectionLevel: 'M',
      color: {
        dark: '#000000',
        light: '#FFFFFF',
      },
    });
  }, [pixPayload]);

  const validacaoValor = useMemo(() => {
    if (!clienteSelecionado || !valorSelecionado) return null;
    return validarPagamento(clienteSelecionado.saldoDevedor, valorSelecionado);
  }, [clienteSelecionado, valorSelecionado]);

  const handleSelecionarValor = (centavos: number) => {
    setErro(null);
    setCopiaColaCopiado(false);
    setValorSelecionado(centavos);
    setIdempotencyKey(generateIdempotencyKey('pag'));
  };

  const handleCopiarPix = async () => {
    if (!pixPayload) return;
    try {
      await navigator.clipboard.writeText(pixPayload);
      setCopiaColaCopiado(true);
      setTimeout(() => setCopiaColaCopiado(false), 2500);
    } catch {
      setCopiaColaCopiado(false);
    }
  };

  const handleConfirmarRecebimento = async () => {
    if (!comercio || !usuario || !clienteSelecionado || !valorSelecionado) return;
    if (!podeConfirmarRecebimento) return;

    setErro(null);
    const check = validarPagamento(clienteSelecionado.saldoDevedor, valorSelecionado);
    if (!check.permitido) {
      setErro(
        check.motivo ||
          `O valor selecionado (${formatCentavos(
            valorSelecionado
          )}) excede o saldo devedor atual (${formatCentavos(clienteSelecionado.saldoDevedor)}).`
      );
      return;
    }

    setSalvando(true);
    try {
      const res = await registrarPagamento({
        comercioId: comercio.id,
        comercioNome: comercio.nome.trim(),
        clienteId: clienteSelecionado.id,
        valorCentavos: valorSelecionado,
        forma: 'pix_manual',
        uid: usuario.uid,
        idempotencyKey,
      });

      setConfirmado({
        clienteNome: clienteSelecionado.nome,
        valorCentavos: valorSelecionado,
        dataHora: new Date(),
        novoSaldo: res.novoSaldo,
        numero: res.numero,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Não foi possível confirmar o recebimento.';
      if (msg.includes('Missing or insufficient permissions') || msg.includes('PERMISSION_DENIED')) {
        setErro('Sem permissão no Firestore para gravar este lançamento.');
      } else {
        setErro(msg);
      }
    } finally {
      setSalvando(false);
    }
  };

  const handleNovoPagamento = () => {
    setConfirmado(null);
    setValorSelecionado(null);
    setCopiaColaCopiado(false);
    setErro(null);
    setIdempotencyKey(generateIdempotencyKey('pag'));
  };

  if (confirmado) {
    const dataHoraFormatada = confirmado.dataHora.toLocaleString('pt-BR', {
      timeZone: 'America/Bahia',
      dateStyle: 'short',
      timeStyle: 'short',
    });

    return (
      <div className="mx-auto max-w-lg space-y-4">
        <div className="rounded-2xl border border-[#E4E4DF] bg-white p-6 sm:p-8 text-center space-y-5">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-teal-50 text-teal-700">
            <CheckCircle2 className="h-8 w-8" />
          </div>

          <div>
            <p className="text-sm font-medium text-slate-500">{comercio?.nome?.trim() || 'Comércio'}</p>
            <h1 className="mt-1 text-2xl font-bold text-[#14211E]">Pagamento confirmado ✅</h1>
          </div>

          <dl className="border-t border-b border-dashed border-[#D4D4CE] py-4 space-y-2.5 text-sm sm:text-base text-left">
            <div className="flex justify-between gap-4">
              <dt className="text-slate-600">Cliente</dt>
              <dd className="font-semibold text-[#14211E] text-right">{confirmado.clienteNome}</dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-slate-600">Valor pago</dt>
              <dd className="font-mono-nums text-lg font-bold text-teal-800 text-right">
                {formatCentavos(confirmado.valorCentavos)}
              </dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-slate-600">Data e hora</dt>
              <dd className="font-mono-nums text-[#14211E] text-right">{dataHoraFormatada}</dd>
            </div>
            {confirmado.numero && (
              <div className="flex justify-between gap-4">
                <dt className="text-slate-600">Lançamento</dt>
                <dd className="font-mono-nums font-semibold text-[#14211E] text-right">
                  {confirmado.numero}
                </dd>
              </div>
            )}
            <div className="flex justify-between gap-4 border-t border-[#ECECE7] pt-2">
              <dt className="text-slate-600">Novo saldo</dt>
              <dd className="font-mono-nums font-bold text-[#14211E] text-right">
                {formatCentavos(confirmado.novoSaldo)}
              </dd>
            </div>
          </dl>

          <div className="space-y-2.5">
            <button
              type="button"
              onClick={() => {
                handleNovoPagamento();
                setClienteId('');
              }}
              className="flex min-h-[52px] w-full items-center justify-center rounded-xl bg-teal-700 px-5 py-3 text-base font-semibold text-white hover:bg-teal-800"
            >
              Receber outro Pix
            </button>
            <button
              type="button"
              onClick={() => navigate('/')}
              className="flex min-h-[48px] w-full items-center justify-center rounded-xl border border-[#D4D4CE] bg-white px-5 py-3 text-base font-semibold text-[#14211E] hover:bg-slate-50"
            >
              Voltar ao início
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={() => (clienteSelecionado && !initialClientId ? setClienteId('') : navigate(-1))}
          className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-[#E4E4DF] bg-white text-[#14211E] hover:bg-slate-50"
          aria-label="Voltar"
        >
          <ArrowLeft className="h-5 w-5" />
        </button>
        <div>
          <h1 className="text-2xl font-bold text-[#14211E]">Pagamento via Pix</h1>
          <p className="text-sm text-slate-600">
            Escolha o valor rápido para gerar o QR Code e o Pix Copia e Cola
          </p>
        </div>
      </div>

      {!pixChave ? (
        <div className="rounded-2xl border border-[#E4E4DF] bg-white p-6 space-y-3">
          <p className="text-base font-semibold text-[#14211E]">
            Nenhuma chave Pix cadastrada para este comércio.
          </p>
          <p className="text-sm text-slate-600">
            Cadastre a chave Pix em Configurações para gerar cobranças com QR Code e Copia e Cola.
          </p>
          <Link
            to="/configuracoes"
            className="inline-flex min-h-[44px] items-center justify-center rounded-xl bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800"
          >
            Ir para Configurações
          </Link>
        </div>
      ) : !clienteSelecionado ? (
        <div className="rounded-2xl border border-[#E4E4DF] bg-white p-4 sm:p-6">
          <div className="relative">
            <Search className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              autoFocus
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
              placeholder="Buscar cliente com saldo em aberto..."
              className="min-h-[48px] w-full rounded-xl border border-[#D4D4CE] bg-[#FAFAF8] pl-11 pr-4 text-base text-[#14211E] focus:border-teal-700 focus:bg-white focus:outline-none"
            />
          </div>

          {clientesComSaldo.length === 0 ? (
            <p className="mt-6 text-center text-base text-slate-600 py-6">
              Nenhum cliente com saldo em aberto no momento.
            </p>
          ) : (
            <ul className="mt-4 divide-y divide-[#ECECE7]">
              {clientesComSaldo.map((c) => (
                <li key={c.id}>
                  <button
                    type="button"
                    onClick={() => {
                      setClienteId(c.id);
                      setValorSelecionado(null);
                      setErro(null);
                      setCopiaColaCopiado(false);
                      setIdempotencyKey(generateIdempotencyKey('pag'));
                    }}
                    className="flex min-h-[64px] w-full items-center justify-between gap-4 py-3 px-2 text-left hover:bg-[#FAFAF8] rounded-xl transition-colors"
                  >
                    <div>
                      <p className="text-base font-bold text-[#14211E]">{c.nome}</p>
                      <p className="text-sm text-slate-600">{formatWhatsAppDisplay(c.whatsapp)}</p>
                    </div>
                    <span className="font-mono-nums text-lg font-bold text-[#14211E] shrink-0">
                      {formatCentavos(c.saldoDevedor)}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : (
        <div className="rounded-2xl border border-[#E4E4DF] bg-white p-5 sm:p-6 space-y-5">
          {/* Cliente e saldo */}
          <div className="flex items-center justify-between gap-3 border-b border-[#ECECE7] pb-4">
            <div className="min-w-0">
              <p className="text-xs font-medium text-slate-500">Cliente</p>
              <p className="text-lg font-bold text-[#14211E] truncate">{clienteSelecionado.nome}</p>
              <p className="text-sm text-slate-600">
                Saldo em aberto:{' '}
                <strong className="font-mono-nums text-[#14211E]">
                  {formatCentavos(clienteSelecionado.saldoDevedor)}
                </strong>
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setClienteId('');
                setValorSelecionado(null);
                setErro(null);
              }}
              className="min-h-[44px] rounded-xl border border-[#D4D4CE] px-3.5 text-sm font-semibold text-[#14211E] hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              Trocar
            </button>
          </div>

          {/* Valores rápidos pré-definidos (sem campo digitável) */}
          <div className="space-y-2.5">
            <p className="text-base font-semibold text-[#14211E]">Selecione o valor para pagar</p>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              {VALORES_RAPIDOS_CENTAVOS.map((centavos) => {
                const ativo = valorSelecionado === centavos;
                return (
                  <button
                    key={centavos}
                    type="button"
                    onClick={() => handleSelecionarValor(centavos)}
                    className={`min-h-[54px] rounded-xl border px-4 py-3 font-mono-nums text-lg font-bold transition-colors whitespace-nowrap ${
                      ativo
                        ? 'border-teal-700 bg-teal-700 text-white'
                        : 'border-[#D4D4CE] bg-[#FAFAF8] text-[#14211E] hover:bg-slate-100'
                    }`}
                  >
                    {formatCentavos(centavos)}
                  </button>
                );
              })}
            </div>
          </div>

          {/* QR Code + Pix Copia e Cola */}
          {valorSelecionado && pixPayload && (
            <div className="border-t border-[#ECECE7] pt-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-[#14211E]">
                  <QrCode className="h-5 w-5 text-teal-700 shrink-0" />
                  <span className="text-base font-bold">Pix de {formatCentavos(valorSelecionado)}</span>
                </div>
                <span className="text-xs text-slate-500 truncate">Recebedor: {pixRecebedor}</span>
              </div>

              <div className="flex flex-col items-center rounded-xl border border-[#ECECE7] bg-[#FAFAF8] p-5 space-y-4">
                <div className="rounded-xl bg-white p-2 border border-[#ECECE7]">
                  <canvas
                    ref={qrCanvasRef}
                    aria-label={`QR Code Pix de ${formatCentavos(valorSelecionado)}`}
                    className="max-w-full h-auto block"
                  />
                </div>

                <div className="w-full space-y-2">
                  <p className="text-xs font-medium text-slate-500 text-center">Pix Copia e Cola</p>
                  <p className="rounded-xl border border-[#E4E4DF] bg-white px-3 py-2.5 font-mono-nums text-xs text-slate-700 break-all select-all">
                    {pixPayload}
                  </p>
                  <button
                    type="button"
                    onClick={handleCopiarPix}
                    className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl border border-[#D4D4CE] bg-white px-4 py-2.5 text-sm font-semibold text-[#14211E] hover:bg-slate-50"
                  >
                    {copiaColaCopiado ? (
                      <Check className="h-4 w-4 text-teal-700" />
                    ) : (
                      <Copy className="h-4 w-4" />
                    )}
                    <span>{copiaColaCopiado ? 'Código Pix copiado!' : 'Copiar código Pix'}</span>
                  </button>
                </div>
              </div>

              {validacaoValor && !validacaoValor.permitido && (
                <p className="rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-950" role="alert">
                  {validacaoValor.motivo ||
                    `O valor selecionado excede o saldo em aberto (${formatCentavos(
                      clienteSelecionado.saldoDevedor
                    )}).`}
                </p>
              )}

              {erro && (
                <p className="rounded-xl bg-red-50 px-4 py-3 text-sm font-medium text-red-800" role="alert">
                  {erro}
                </p>
              )}

              {podeConfirmarRecebimento && (
                <button
                  type="button"
                  disabled={salvando || (validacaoValor !== null && !validacaoValor.permitido)}
                  onClick={() => void handleConfirmarRecebimento()}
                  className="min-h-[56px] w-full rounded-2xl bg-teal-700 px-6 py-4 text-lg font-bold text-white hover:bg-teal-800 disabled:opacity-50"
                >
                  {salvando ? 'Confirmando...' : 'Confirmar recebimento'}
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
