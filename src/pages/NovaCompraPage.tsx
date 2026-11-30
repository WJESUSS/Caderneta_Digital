import React, { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  BookmarkPlus,
  Check,
  CheckCircle2,
  Clock,
  Delete,
  ListPlus,
  MessageCircle,
  Minus,
  Package,
  Pencil,
  Plus,
  Search,
  ShieldAlert,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import {
  buildWhatsAppUrl,
  calcularExcedenteLimite,
  formatCentavos,
  formatWhatsAppDisplay,
  gerarMensagemWhatsAppSolicitacaoAutorizacao,
  motivoBloqueioWhatsApp,
  parseBRLToCentavos,
  podeEnviarWhatsApp,
  validarCompra,
  type Produto,
  type SolicitacaoAutorizacao,
} from '../lib/businessRules';
import {
  cadastrarProduto,
  cadastrarProdutosEmLote,
  concluirCompraComAutorizacao,
  criarSolicitacaoAutorizacao,
  desativarProduto,
  editarProduto,
  observarSolicitacaoAutorizacaoPorId,
  registrarCompra,
} from '../lib/firestoreService';
import { enqueueOfflineLancamento, generateIdempotencyKey } from '../lib/offlineQueue';
import { useOnlineStatus } from '../hooks/usePWAInstall';
import { PinModal } from '../components/PinModal';
import { ComprovanteCard, type ComprovanteDados } from '../components/ComprovanteCard';
import {
  calcularSubtotalItem,
  calcularTotalItensCompra,
  filtrarProdutosPorNome,
  formatarResumoItensCompra,
  formatCentavosInput,
  normalizarTextoBusca,
  PRODUTOS_PRE_CONFIGURADOS,
  type ItemCompraRascunho,
  type ItemComprovante,
} from '../lib/produtos';

interface SugestaoRascunho {
  chave: string;
  categoria: string;
  selecionado: boolean;
  nome: string;
  valorStr: string;
}

export const NovaCompraPage: React.FC = () => {
  const { clientes, produtos, comercio, usuario, solicitacoesAutorizacao, refreshOfflineQueueCount } =
    useAuth();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const isOnline = useOnlineStatus();
  const isDono = usuario?.perfil === 'dono';

  const initialClientId = searchParams.get('clienteId') || '';
  const [clienteId, setClienteId] = useState(initialClientId);
  const [busca, setBusca] = useState('');

  // Catálogo e lançamento de produtos
  const [buscaProduto, setBuscaProduto] = useState('');
  const [itensLista, setItensLista] = useState<ItemCompraRascunho[]>([]);
  const [itemProdutoId, setItemProdutoId] = useState<string | null>(null);
  const [itemNome, setItemNome] = useState('');
  const [itemValorStr, setItemValorStr] = useState('');
  const [itemQtd, setItemQtd] = useState(1);

  // Cadastro / edição rápida de produto no catálogo
  const [formProdutoAberto, setFormProdutoAberto] = useState(false);
  const [produtoEditandoId, setProdutoEditandoId] = useState<string | null>(null);
  const [catNome, setCatNome] = useState('');
  const [catValorStr, setCatValorStr] = useState('');
  const [salvandoProduto, setSalvandoProduto] = useState(false);
  const [erroProduto, setErroProduto] = useState<string | null>(null);
  const [msgProduto, setMsgProduto] = useState<string | null>(null);

  // Produtos pré-configurados (sugestões editáveis)
  const [sugestoesAbertas, setSugestoesAbertas] = useState(false);
  const [buscaSugestao, setBuscaSugestao] = useState('');
  const [sugestoesRascunho, setSugestoesRascunho] = useState<SugestaoRascunho[]>([]);
  const [salvandoLote, setSalvandoLote] = useState(false);
  const [salvandoChaveUnica, setSalvandoChaveUnica] = useState<string | null>(null);

  // Valor manual no teclado numérico (valor avulso)
  const [centavosDigits, setCentavosDigits] = useState('');
  const [itens, setItens] = useState('');
  const [itensEditadoManualmente, setItensEditadoManualmente] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [pinModalOpen, setPinModalOpen] = useState(false);
  const [bloqueioLimiteAberto, setBloqueioLimiteAberto] = useState(false);
  const [solicitandoAuth, setSolicitandoAuth] = useState(false);
  const [solicitacaoIdAtiva, setSolicitacaoIdAtiva] = useState<string | null>(null);
  const [solicitacaoAtiva, setSolicitacaoAtiva] = useState<SolicitacaoAutorizacao | null>(null);
  const [concluido, setConcluido] = useState<ComprovanteDados | null>(null);

  const clientesAtivos = useMemo(() => {
    const q = busca.trim().toLowerCase();
    return clientes
      .filter((c) => c.ativo && !c.anonimizado)
      .filter((c) => {
        if (!q) return true;
        return c.nome.toLowerCase().includes(q) || c.whatsapp.includes(q);
      });
  }, [clientes, busca]);

  const clienteSelecionado = useMemo(
    () => clientes.find((c) => c.id === clienteId) || null,
    [clientes, clienteId]
  );

  const produtosAtivosCatalogo = useMemo(
    () => produtos.filter((p) => p.ativo),
    [produtos]
  );

  const nomesCatalogoNormalizados = useMemo(
    () => new Set(produtosAtivosCatalogo.map((p) => normalizarTextoBusca(p.nome))),
    [produtosAtivosCatalogo]
  );

  const produtosFiltrados = useMemo(
    () => filtrarProdutosPorNome(produtos, buscaProduto),
    [produtos, buscaProduto]
  );

  const itemValorUnitarioCentavos = useMemo(
    () => parseBRLToCentavos(itemValorStr),
    [itemValorStr]
  );

  const itemAtualSubtotalCentavos = useMemo(
    () => calcularSubtotalItem(itemValorUnitarioCentavos, itemQtd),
    [itemValorUnitarioCentavos, itemQtd]
  );

  const totalListaCentavos = useMemo(
    () => calcularTotalItensCompra(itensLista),
    [itensLista]
  );

  const totalItensCentavos = totalListaCentavos + itemAtualSubtotalCentavos;
  const valorTecladoCentavos = Number.parseInt(centavosDigits || '0', 10);
  const valorCentavos = totalItensCentavos + valorTecladoCentavos;

  const itensCombinadosParaResumo = useMemo(() => {
    const lista = [...itensLista];
    if (itemNome.trim() || itemValorUnitarioCentavos > 0) {
      lista.push({
        id: 'atual',
        produtoId: itemProdutoId || undefined,
        nome: itemNome.trim() || 'Produto',
        valorUnitarioCentavos: itemValorUnitarioCentavos,
        quantidade: itemQtd,
      });
    }
    return lista;
  }, [itensLista, itemNome, itemValorUnitarioCentavos, itemProdutoId, itemQtd]);

  const resumoAutomaticoItens = useMemo(
    () => formatarResumoItensCompra(itensCombinadosParaResumo),
    [itensCombinadosParaResumo]
  );

  useEffect(() => {
    if (!itensEditadoManualmente) {
      setItens(resumoAutomaticoItens);
    }
  }, [resumoAutomaticoItens, itensEditadoManualmente]);

  const validacao = useMemo(() => {
    if (!clienteSelecionado) return null;
    return validarCompra(
      clienteSelecionado.saldoDevedor,
      valorCentavos,
      clienteSelecionado.limiteCredito,
      false
    );
  }, [clienteSelecionado, valorCentavos]);

  const excedenteInfo = useMemo(() => {
    if (!clienteSelecionado) return null;
    return calcularExcedenteLimite(
      clienteSelecionado.saldoDevedor,
      valorCentavos,
      clienteSelecionado.limiteCredito
    );
  }, [clienteSelecionado, valorCentavos]);

  useEffect(() => {
    if (!solicitacaoIdAtiva) {
      setSolicitacaoAtiva(null);
      return;
    }
    return observarSolicitacaoAutorizacaoPorId(
      solicitacaoIdAtiva,
      setSolicitacaoAtiva,
      (err) => {
        console.warn('Aviso ao acompanhar solicitação:', err);
      }
    );
  }, [solicitacaoIdAtiva]);

  // Se já existe solicitação correspondente para este cliente e valor exato, vincula automaticamente
  const solicitacaoCorrespondente = useMemo(() => {
    if (!clienteSelecionado || valorCentavos <= 0) return null;
    if (
      solicitacaoAtiva &&
      solicitacaoAtiva.clienteId === clienteSelecionado.id &&
      solicitacaoAtiva.valorCompra === valorCentavos &&
      !solicitacaoAtiva.usada
    ) {
      return solicitacaoAtiva;
    }
    return (
      solicitacoesAutorizacao.find(
        (s) =>
          s.clienteId === clienteSelecionado.id &&
          s.valorCompra === valorCentavos &&
          !s.usada &&
          (s.status === 'aprovada' || s.status === 'pendente')
      ) || null
    );
  }, [clienteSelecionado, valorCentavos, solicitacaoAtiva, solicitacoesAutorizacao]);

  useEffect(() => {
    setBloqueioLimiteAberto(false);
  }, [clienteId, valorCentavos]);

  const appendDigit = (d: string) => {
    setErro(null);
    setCentavosDigits((prev) => {
      const next = (prev + d).replace(/^0+/, '');
      if (next.length > 8) return prev;
      return next;
    });
  };

  const handleBackspace = () => {
    setErro(null);
    setCentavosDigits((prev) => prev.slice(0, -1));
  };

  const limparItemAtual = () => {
    setItemProdutoId(null);
    setItemNome('');
    setItemValorStr('');
    setItemQtd(1);
    setErro(null);
  };

  const handleSelecionarProduto = (produto: Produto) => {
    setErro(null);
    setItemProdutoId(produto.id);
    setItemNome(produto.nome);
    setItemValorStr(formatCentavosInput(produto.valorCentavos));
    setItemQtd(1);
  };

  const handleAdicionarItemNaLista = () => {
    if (itemValorUnitarioCentavos <= 0) {
      setErro('Informe o valor do produto antes de adicionar à lista.');
      return;
    }
    const novoItem: ItemCompraRascunho = {
      id: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      produtoId: itemProdutoId || undefined,
      nome: itemNome.trim() || 'Produto avulso',
      valorUnitarioCentavos: itemValorUnitarioCentavos,
      quantidade: itemQtd,
    };
    setItensLista((prev) => [...prev, novoItem]);
    limparItemAtual();
  };

  const handleAlterarQtdLista = (id: string, delta: number) => {
    setItensLista((prev) =>
      prev.map((item) =>
        item.id === id
          ? { ...item, quantidade: Math.max(1, Math.min(999, item.quantidade + delta)) }
          : item
      )
    );
  };

  const handleRemoverItemLista = (id: string) => {
    setItensLista((prev) => prev.filter((item) => item.id !== id));
  };

  const abrirNovoProduto = () => {
    setErroProduto(null);
    setMsgProduto(null);
    setSugestoesAbertas(false);
    setProdutoEditandoId(null);
    setCatNome(buscaProduto.trim());
    setCatValorStr('');
    setFormProdutoAberto(true);
  };

  const abrirEditarProduto = (produto: Produto) => {
    setErroProduto(null);
    setMsgProduto(null);
    setSugestoesAbertas(false);
    setProdutoEditandoId(produto.id);
    setCatNome(produto.nome);
    setCatValorStr(formatCentavosInput(produto.valorCentavos));
    setFormProdutoAberto(true);
  };

  const abrirSugestoes = () => {
    setErroProduto(null);
    setMsgProduto(null);
    setFormProdutoAberto(false);
    setProdutoEditandoId(null);
    setBuscaSugestao('');
    setSugestoesRascunho(
      PRODUTOS_PRE_CONFIGURADOS.map((p) => ({
        chave: p.chave,
        categoria: p.categoria,
        selecionado: false,
        nome: p.nome,
        valorStr: formatCentavosInput(p.valorCentavosSugerido),
      }))
    );
    setSugestoesAbertas(true);
  };

  const atualizarSugestao = (
    chave: string,
    patch: Partial<Pick<SugestaoRascunho, 'selecionado' | 'nome' | 'valorStr'>>
  ) => {
    setSugestoesRascunho((prev) =>
      prev.map((item) => (item.chave === chave ? { ...item, ...patch } : item))
    );
  };

  const handleToggleTodasSugestoes = () => {
    const todasSelecionadas =
      sugestoesRascunho.length > 0 && sugestoesRascunho.every((item) => item.selecionado);
    setSugestoesRascunho((prev) =>
      prev.map((item) => ({ ...item, selecionado: !todasSelecionadas }))
    );
  };

  const handleAdicionarSugestaoUnica = async (item: SugestaoRascunho) => {
    if (!comercio || !usuario) return;
    setErroProduto(null);
    setMsgProduto(null);

    const nomeLimpo = item.nome.trim();
    const valor = parseBRLToCentavos(item.valorStr);
    if (nomeLimpo.length < 2) {
      setErroProduto('Informe o nome do produto (pelo menos 2 letras).');
      return;
    }
    if (valor <= 0) {
      setErroProduto(`Informe um valor maior que R$ 0,00 para "${nomeLimpo}".`);
      return;
    }

    setSalvandoChaveUnica(item.chave);
    try {
      const novoId = await cadastrarProduto({
        comercioId: comercio.id,
        nome: nomeLimpo,
        valorCentavos: valor,
        uid: usuario.uid,
      });
      atualizarSugestao(item.chave, { selecionado: false });
      setItemProdutoId(novoId);
      setItemNome(nomeLimpo);
      setItemValorStr(formatCentavosInput(valor));
      setItemQtd(1);
      setMsgProduto(`Produto "${nomeLimpo}" adicionado ao catálogo e selecionado.`);
    } catch (err) {
      setErroProduto(err instanceof Error ? err.message : 'Não foi possível salvar o produto.');
    } finally {
      setSalvandoChaveUnica(null);
    }
  };

  const handleSalvarSugestoesLote = async () => {
    if (!comercio || !usuario) return;
    setErroProduto(null);
    setMsgProduto(null);

    const escolhidos = sugestoesRascunho.filter((item) => item.selecionado);
    if (escolhidos.length === 0) {
      setErroProduto('Selecione pelo menos um produto pré-configurado para adicionar.');
      return;
    }

    const itensValidos: { nome: string; valorCentavos: number }[] = [];
    for (const item of escolhidos) {
      const nomeLimpo = item.nome.trim();
      const valor = parseBRLToCentavos(item.valorStr);
      if (nomeLimpo.length < 2) {
        setErroProduto('Todos os produtos selecionados precisam ter nome com pelo menos 2 letras.');
        return;
      }
      if (valor <= 0) {
        setErroProduto(`Informe um valor maior que R$ 0,00 para "${nomeLimpo}".`);
        return;
      }
      itensValidos.push({ nome: nomeLimpo, valorCentavos: valor });
    }

    setSalvandoLote(true);
    try {
      const { adicionados: qtd } = await cadastrarProdutosEmLote({
        comercioId: comercio.id,
        itens: itensValidos,
        uid: usuario.uid,
      });
      setSugestoesAbertas(false);
      setMsgProduto(
        qtd === 1
          ? '1 produto pré-configurado adicionado ao catálogo.'
          : `${qtd} produtos pré-configurados adicionados ao catálogo.`
      );
    } catch (err) {
      setErroProduto(
        err instanceof Error ? err.message : 'Não foi possível adicionar os produtos selecionados.'
      );
    } finally {
      setSalvandoLote(false);
    }
  };

  const handleSalvarCatalogo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!comercio || !usuario) return;
    setErroProduto(null);
    setMsgProduto(null);

    const nomeLimpo = catNome.trim();
    const valor = parseBRLToCentavos(catValorStr);
    if (nomeLimpo.length < 2) {
      setErroProduto('Informe o nome do produto (pelo menos 2 letras).');
      return;
    }
    if (valor <= 0) {
      setErroProduto('Informe um valor válido maior que R$ 0,00.');
      return;
    }

    setSalvandoProduto(true);
    try {
      if (produtoEditandoId) {
        await editarProduto({
          produtoId: produtoEditandoId,
          comercioId: comercio.id,
          nome: nomeLimpo,
          valorCentavos: valor,
          ativo: true,
          uid: usuario.uid,
        });
        if (itemProdutoId === produtoEditandoId) {
          setItemNome(nomeLimpo);
          setItemValorStr(formatCentavosInput(valor));
        }
        setMsgProduto(`Produto "${nomeLimpo}" atualizado.`);
      } else {
        const novoId = await cadastrarProduto({
          comercioId: comercio.id,
          nome: nomeLimpo,
          valorCentavos: valor,
          uid: usuario.uid,
        });
        setItemProdutoId(novoId);
        setItemNome(nomeLimpo);
        setItemValorStr(formatCentavosInput(valor));
        setItemQtd(1);
        setMsgProduto(`Produto "${nomeLimpo}" salvo e selecionado.`);
      }
      setFormProdutoAberto(false);
      setProdutoEditandoId(null);
      setCatNome('');
      setCatValorStr('');
    } catch (err) {
      setErroProduto(err instanceof Error ? err.message : 'Não foi possível salvar o produto.');
    } finally {
      setSalvandoProduto(false);
    }
  };

  const handleSalvarItemManualNoCatalogo = async () => {
    if (!comercio || !usuario) return;
    const nomeLimpo = itemNome.trim();
    if (nomeLimpo.length < 2 || itemValorUnitarioCentavos <= 0) return;

    setErroProduto(null);
    setMsgProduto(null);
    setSalvandoProduto(true);
    try {
      const novoId = await cadastrarProduto({
        comercioId: comercio.id,
        nome: nomeLimpo,
        valorCentavos: itemValorUnitarioCentavos,
        uid: usuario.uid,
      });
      setItemProdutoId(novoId);
      setMsgProduto(`"${nomeLimpo}" salvo na lista de produtos.`);
    } catch (err) {
      setErroProduto(err instanceof Error ? err.message : 'Não foi possível salvar o produto.');
    } finally {
      setSalvandoProduto(false);
    }
  };

  const handleDesativarProduto = async (produto: Produto) => {
    if (!comercio || !usuario) return;
    setErroProduto(null);
    setMsgProduto(null);
    try {
      await desativarProduto({
        produtoId: produto.id,
        comercioId: comercio.id,
        nome: produto.nome,
        uid: usuario.uid,
      });
      if (itemProdutoId === produto.id) {
        setItemProdutoId(null);
      }
      setMsgProduto(`"${produto.nome}" removido do catálogo.`);
    } catch (err) {
      setErroProduto(err instanceof Error ? err.message : 'Não foi possível remover o produto.');
    }
  };

  const resetarCompraForm = () => {
    setConcluido(null);
    setCentavosDigits('');
    setItens('');
    setItensEditadoManualmente(false);
    setItensLista([]);
    limparItemAtual();
    setBuscaProduto('');
    setMsgProduto(null);
    setErroProduto(null);
    setBloqueioLimiteAberto(false);
    setSolicitacaoIdAtiva(null);
    setSolicitacaoAtiva(null);
    setClienteId('');
  };

  const executarCompra = async (autorizadoExcecaoPor?: string) => {
    if (!comercio || !usuario || !clienteSelecionado) return;
    setErro(null);
    setSalvando(true);
    const idempotencyKey = generateIdempotencyKey('cmp');
    const agora = new Date();
    const itensLimpos = (itens.trim() || resumoAutomaticoItens).slice(0, 240);
    const itensDetalhadosComprovante: ItemComprovante[] | undefined =
      !itensEditadoManualmente && itensCombinadosParaResumo.length > 0
        ? [
            ...itensCombinadosParaResumo.map((item, idx) => {
              const usarTecladoComoSubtotal =
                itensCombinadosParaResumo.length === 1 &&
                idx === 0 &&
                item.valorUnitarioCentavos <= 0 &&
                valorTecladoCentavos > 0 &&
                item.quantidade === 1;
              const unitario = usarTecladoComoSubtotal
                ? valorTecladoCentavos
                : item.valorUnitarioCentavos;
              return {
                nome: item.nome,
                quantidade: item.quantidade,
                valorUnitarioCentavos: unitario > 0 ? unitario : undefined,
                subtotalCentavos:
                  unitario > 0 ? calcularSubtotalItem(unitario, item.quantidade) : undefined,
              };
            }),
            ...(valorTecladoCentavos > 0 &&
            itensCombinadosParaResumo.some((item) => item.valorUnitarioCentavos > 0)
              ? [
                  {
                    nome: 'Valor avulso',
                    quantidade: 1,
                    valorUnitarioCentavos: valorTecladoCentavos,
                    subtotalCentavos: valorTecladoCentavos,
                  },
                ]
              : []),
          ]
        : undefined;

    try {
      if (!isOnline) {
        enqueueOfflineLancamento({
          idempotencyKey,
          comercioId: comercio.id,
          clienteId: clienteSelecionado.id,
          clienteNome: clienteSelecionado.nome,
          tipo: 'compra',
          valor: valorCentavos,
          forma: 'fiado',
          itens: itensLimpos,
          autorizadoExcecaoPor: autorizadoExcecaoPor || '',
          enqueuedAt: agora.getTime(),
        });
        refreshOfflineQueueCount();
        setConcluido({
          tipo: 'compra',
          comercioNome: comercio.nome.trim(),
          clienteNome: clienteSelecionado.nome,
          clienteWhatsapp: clienteSelecionado.whatsapp,
          saldoAnterior: clienteSelecionado.saldoDevedor,
          valor: valorCentavos,
          novoSaldo: clienteSelecionado.saldoDevedor + valorCentavos,
          limiteCredito: clienteSelecionado.limiteCredito,
          forma: 'fiado',
          formaLabel: 'Fiado',
          itens: itensLimpos || undefined,
          itensDetalhados: itensDetalhadosComprovante,
          dataHora: agora,
          lancamentoId: idempotencyKey,
          registradoPorNome: usuario.nome,
          offline: true,
          podeEnviarWhatsApp: podeEnviarWhatsApp(clienteSelecionado),
          motivoBloqueioWhatsApp: motivoBloqueioWhatsApp(clienteSelecionado),
        });
        return;
      }

      const res = await registrarCompra({
        comercioId: comercio.id,
        comercioNome: comercio.nome.trim(),
        clienteId: clienteSelecionado.id,
        valorCentavos,
        itens: itensLimpos,
        autorizadoExcecaoPor,
        uid: usuario.uid,
        idempotencyKey,
      });

      setConcluido({
        tipo: 'compra',
        comercioNome: comercio.nome.trim(),
        clienteNome: clienteSelecionado.nome,
        clienteWhatsapp: clienteSelecionado.whatsapp,
        saldoAnterior: res.saldoAnterior,
        valor: valorCentavos,
        novoSaldo: res.novoSaldo,
        limiteCredito: res.limiteCredito,
        forma: 'fiado',
        formaLabel: 'Fiado',
        itens: itensLimpos || undefined,
        itensDetalhados: itensDetalhadosComprovante,
        dataHora: agora,
        lancamentoId: res.lancamentoId,
        numero: res.numero,
        registradoPorNome: usuario.nome,
        offline: false,
        podeEnviarWhatsApp: podeEnviarWhatsApp(clienteSelecionado),
        motivoBloqueioWhatsApp: motivoBloqueioWhatsApp(clienteSelecionado),
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erro ao registrar compra.';
      if (msg.includes('offline') || msg.includes('network')) {
        enqueueOfflineLancamento({
          idempotencyKey,
          comercioId: comercio.id,
          clienteId: clienteSelecionado.id,
          clienteNome: clienteSelecionado.nome,
          tipo: 'compra',
          valor: valorCentavos,
          forma: 'fiado',
          itens: itensLimpos,
          autorizadoExcecaoPor: autorizadoExcecaoPor || '',
          enqueuedAt: agora.getTime(),
        });
        refreshOfflineQueueCount();
        setConcluido({
          tipo: 'compra',
          comercioNome: comercio.nome.trim(),
          clienteNome: clienteSelecionado.nome,
          clienteWhatsapp: clienteSelecionado.whatsapp,
          saldoAnterior: clienteSelecionado.saldoDevedor,
          valor: valorCentavos,
          novoSaldo: clienteSelecionado.saldoDevedor + valorCentavos,
          limiteCredito: clienteSelecionado.limiteCredito,
          forma: 'fiado',
          formaLabel: 'Fiado',
          itens: itensLimpos || undefined,
          itensDetalhados: itensDetalhadosComprovante,
          dataHora: agora,
          lancamentoId: idempotencyKey,
          registradoPorNome: usuario.nome,
          offline: true,
          podeEnviarWhatsApp: podeEnviarWhatsApp(clienteSelecionado),
          motivoBloqueioWhatsApp: motivoBloqueioWhatsApp(clienteSelecionado),
        });
      } else {
        if (msg.includes('Missing or insufficient permissions') || msg.includes('PERMISSION_DENIED')) {
          setErro(
            'Sem permissão no Firestore para gravar este lançamento. Confira se as regras completas de firestore.rules estão publicadas no Firebase Console.'
          );
        } else if (msg.startsWith('{')) {
          try {
            const parsed = JSON.parse(msg);
            setErro(String(parsed?.error || 'Erro ao registrar compra.'));
          } catch {
            setErro(msg);
          }
        } else {
          setErro(msg);
        }
      }
    } finally {
      setSalvando(false);
    }
  };

  const executarCompraComAutorizacao = async (solicitacaoId: string) => {
    if (!comercio || !usuario || !clienteSelecionado) return;
    setErro(null);
    setSalvando(true);
    const idempotencyKey = generateIdempotencyKey('cmp');
    const agora = new Date();
    const itensLimpos = (itens.trim() || resumoAutomaticoItens).slice(0, 240);
    const itensDetalhadosComprovante: ItemComprovante[] | undefined =
      !itensEditadoManualmente && itensCombinadosParaResumo.length > 0
        ? [
            ...itensCombinadosParaResumo.map((item, idx) => {
              const usarTecladoComoSubtotal =
                itensCombinadosParaResumo.length === 1 &&
                idx === 0 &&
                item.valorUnitarioCentavos <= 0 &&
                valorTecladoCentavos > 0 &&
                item.quantidade === 1;
              const unitario = usarTecladoComoSubtotal
                ? valorTecladoCentavos
                : item.valorUnitarioCentavos;
              return {
                nome: item.nome,
                quantidade: item.quantidade,
                valorUnitarioCentavos: unitario > 0 ? unitario : undefined,
                subtotalCentavos:
                  unitario > 0 ? calcularSubtotalItem(unitario, item.quantidade) : undefined,
              };
            }),
            ...(valorTecladoCentavos > 0 &&
            itensCombinadosParaResumo.some((item) => item.valorUnitarioCentavos > 0)
              ? [
                  {
                    nome: 'Valor avulso',
                    quantidade: 1,
                    valorUnitarioCentavos: valorTecladoCentavos,
                    subtotalCentavos: valorTecladoCentavos,
                  },
                ]
              : []),
          ]
        : undefined;

    try {
      const res = await concluirCompraComAutorizacao({
        solicitacaoId,
        comercioId: comercio.id,
        comercioNome: comercio.nome.trim(),
        clienteId: clienteSelecionado.id,
        valorCentavos,
        itens: itensLimpos,
        uid: usuario.uid,
        idempotencyKey,
      });

      setBloqueioLimiteAberto(false);
      setSolicitacaoIdAtiva(null);
      setSolicitacaoAtiva(null);
      setConcluido({
        tipo: 'compra',
        comercioNome: comercio.nome.trim(),
        clienteNome: clienteSelecionado.nome,
        clienteWhatsapp: clienteSelecionado.whatsapp,
        saldoAnterior: res.saldoAnterior,
        valor: valorCentavos,
        novoSaldo: res.novoSaldo,
        limiteCredito: res.limiteCredito,
        forma: 'fiado',
        formaLabel: 'Fiado (autorizada pelo dono)',
        itens: itensLimpos || undefined,
        itensDetalhados: itensDetalhadosComprovante,
        dataHora: agora,
        lancamentoId: res.lancamentoId,
        numero: res.numero,
        registradoPorNome: usuario.nome,
        offline: false,
        podeEnviarWhatsApp: podeEnviarWhatsApp(clienteSelecionado),
        motivoBloqueioWhatsApp: motivoBloqueioWhatsApp(clienteSelecionado),
      });
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Não foi possível concluir a compra com a autorização.';
      if (msg.includes('Missing or insufficient permissions') || msg.includes('PERMISSION_DENIED')) {
        setErro(
          'Sem permissão no Firestore para finalizar a compra autorizada. Recarregue a página e tente novamente.'
        );
      } else if (msg.startsWith('{')) {
        try {
          const parsed = JSON.parse(msg);
          setErro(String(parsed?.error || 'Não foi possível concluir a compra com a autorização.'));
        } catch {
          setErro(msg);
        }
      } else {
        setErro(msg);
      }
    } finally {
      setSalvando(false);
    }
  };

  const handleSolicitarAutorizacaoDono = async () => {
    if (!comercio || !usuario || !clienteSelecionado) return;
    if (!isOnline) {
      setErro('Sem internet: conecte-se para enviar a solicitação de autorização ao dono.');
      return;
    }
    setErro(null);
    setSolicitandoAuth(true);
    try {
      const itensLimpos = (itens.trim() || resumoAutomaticoItens).slice(0, 240);
      const { solicitacaoId } = await criarSolicitacaoAutorizacao({
        comercioId: comercio.id,
        clienteId: clienteSelecionado.id,
        clienteNome: clienteSelecionado.nome,
        valorCompraCentavos: valorCentavos,
        itens: itensLimpos,
        atendenteUid: usuario.uid,
        atendenteNome: usuario.nome,
      });
      setSolicitacaoIdAtiva(solicitacaoId);
      setBloqueioLimiteAberto(false);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Não foi possível registrar a solicitação.';
      if (msg.includes('Missing or insufficient permissions') || msg.includes('PERMISSION_DENIED')) {
        setErro(
          'Sem permissão no Firestore para consultar ou criar a solicitação de autorização. Recarregue a página e tente novamente.'
        );
      } else if (msg.startsWith('{')) {
        try {
          const parsed = JSON.parse(msg);
          setErro(String(parsed?.error || 'Não foi possível registrar a solicitação.'));
        } catch {
          setErro(msg);
        }
      } else {
        setErro(msg);
      }
    } finally {
      setSolicitandoAuth(false);
    }
  };

  const handleConfirmar = async () => {
    if (!clienteSelecionado || valorCentavos <= 0) {
      setErro('Informe um valor maior que R$ 0,00.');
      return;
    }
    const check = validarCompra(
      clienteSelecionado.saldoDevedor,
      valorCentavos,
      clienteSelecionado.limiteCredito,
      false
    );
    if (!check.permitida && check.exigePinDono) {
      if (isDono) {
        setPinModalOpen(true);
        return;
      }
      if (solicitacaoCorrespondente?.status === 'aprovada' && !solicitacaoCorrespondente.usada) {
        await executarCompraComAutorizacao(solicitacaoCorrespondente.id);
        return;
      }
      setErro(null);
      setBloqueioLimiteAberto(true);
      return;
    }
    await executarCompra();
  };

  if (concluido) {
    return (
      <ComprovanteCard
        dados={concluido}
        acoesExtras={
          <>
            <button
              type="button"
              onClick={resetarCompraForm}
              className="flex min-h-[52px] w-full items-center justify-center rounded-xl bg-teal-700 px-5 py-3 text-base font-semibold text-white hover:bg-teal-800"
            >
              Anotar outra compra
            </button>
            <button
              type="button"
              onClick={() => navigate('/')}
              className="flex min-h-[48px] w-full items-center justify-center rounded-xl border border-[#D4D4CE] bg-white px-5 py-3 text-base font-semibold text-[#14211E] hover:bg-slate-50"
            >
              Voltar ao início
            </button>
          </>
        }
      />
    );
  }

  return (
    <div className={`mx-auto space-y-5 ${clienteSelecionado ? 'max-w-5xl' : 'max-w-2xl'}`}>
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
          <h1 className="text-2xl font-bold text-[#14211E]">Nova compra fiado</h1>
          <p className="text-sm text-slate-600">
            {!clienteSelecionado
              ? 'Toque 1: escolha o cliente'
              : 'Selecione produtos cadastrados ou informe o valor manual'}
          </p>
        </div>
      </div>

      {/* Passo 1: Escolher cliente */}
      {!clienteSelecionado ? (
        <div className="rounded-2xl border border-[#E4E4DF] bg-white p-4 sm:p-6">
          <div className="relative">
            <Search className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              autoFocus
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
              placeholder="Buscar cliente..."
              className="min-h-[48px] w-full rounded-xl border border-[#D4D4CE] bg-[#FAFAF8] pl-11 pr-4 text-base text-[#14211E] focus:border-teal-700 focus:bg-white focus:outline-none"
            />
          </div>

          {clientesAtivos.length === 0 ? (
            <div className="mt-6 text-center py-6">
              <p className="text-base text-slate-600">Nenhum cliente ativo encontrado.</p>
              <Link
                to="/clientes/novo"
                className="mt-3 inline-flex min-h-[48px] items-center justify-center rounded-xl bg-teal-700 px-5 py-3 text-base font-semibold text-white"
              >
                Cadastrar cliente
              </Link>
            </div>
          ) : (
            <ul className="mt-4 divide-y divide-[#ECECE7]">
              {clientesAtivos.map((c) => (
                <li key={c.id}>
                  <button
                    type="button"
                    onClick={() => setClienteId(c.id)}
                    className="flex min-h-[64px] w-full items-center justify-between gap-4 py-3 px-2 text-left hover:bg-[#FAFAF8] rounded-xl transition-colors"
                  >
                    <div>
                      <p className="text-base font-bold text-[#14211E]">{c.nome}</p>
                      <p className="text-sm text-slate-600">
                        {formatWhatsAppDisplay(c.whatsapp)} · Disponível{' '}
                        <span className="font-mono-nums">
                          {formatCentavos(Math.max(0, c.limiteCredito - c.saldoDevedor))}
                        </span>
                      </p>
                    </div>
                    <span className="font-mono-nums text-base font-bold text-[#14211E] shrink-0">
                      {formatCentavos(c.saldoDevedor)}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : (
        /* Passo 2 e 3: Catálogo de produtos + Item manual + Teclado numérico e confirmação */
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Coluna esquerda: Cliente, Produtos cadastrados e Lançamento de produto/quantidade */}
          <div className="lg:col-span-7 space-y-5">
            {/* Cliente selecionado */}
            <div className="flex items-center justify-between gap-3 rounded-2xl border border-[#E4E4DF] bg-white p-4 sm:px-6">
              <div className="min-w-0">
                <p className="text-xs font-medium text-slate-500">Cliente selecionado</p>
                <p className="text-lg font-bold text-[#14211E] truncate">
                  {clienteSelecionado.nome}
                </p>
                <p className="text-xs text-slate-600">
                  Disponível:{' '}
                  <span className="font-mono-nums font-semibold text-[#14211E]">
                    {formatCentavos(
                      Math.max(0, clienteSelecionado.limiteCredito - clienteSelecionado.saldoDevedor)
                    )}
                  </span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setClienteId('')}
                className="min-h-[44px] rounded-xl border border-[#D4D4CE] px-4 text-sm font-semibold text-[#14211E] hover:bg-slate-50 whitespace-nowrap shrink-0"
              >
                Trocar
              </button>
            </div>

            {/* Produtos cadastrados + busca */}
            <section className="rounded-2xl border border-[#E4E4DF] bg-white p-4 sm:p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Package className="h-5 w-5 text-teal-700 shrink-0" />
                  <h2 className="text-lg font-bold text-[#14211E]">Produtos cadastrados</h2>
                  <span className="text-sm text-slate-500 font-mono-nums">
                    · {produtosAtivosCatalogo.length}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => (sugestoesAbertas ? setSugestoesAbertas(false) : abrirSugestoes())}
                    className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-[#D4D4CE] bg-[#FAFAF8] px-3.5 py-2 text-sm font-semibold text-[#14211E] hover:bg-slate-100 whitespace-nowrap shrink-0"
                  >
                    {sugestoesAbertas ? (
                      <>
                        <X className="h-4 w-4" />
                        <span>Fechar</span>
                      </>
                    ) : (
                      <>
                        <ListPlus className="h-4 w-4 text-teal-700" />
                        <span>Sugestões prontas</span>
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={formProdutoAberto ? () => setFormProdutoAberto(false) : abrirNovoProduto}
                    className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-[#D4D4CE] bg-[#FAFAF8] px-3.5 py-2 text-sm font-semibold text-[#14211E] hover:bg-slate-100 whitespace-nowrap shrink-0"
                  >
                    {formProdutoAberto ? (
                      <>
                        <X className="h-4 w-4" />
                        <span>Fechar</span>
                      </>
                    ) : (
                      <>
                        <Plus className="h-4 w-4 text-teal-700" />
                        <span>Novo produto</span>
                      </>
                    )}
                  </button>
                </div>
              </div>

              {/* Painel de produtos pré-configurados (nome e valor editáveis) */}
              {sugestoesAbertas && (
                <div className="rounded-xl border border-[#D4D4CE] bg-[#FAFAF8] p-4 space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <p className="text-sm font-bold text-[#14211E]">
                        Produtos pré-configurados · {sugestoesRascunho.length}
                      </p>
                      <p className="text-xs text-slate-600">
                        Ajuste o nome e o valor (R$) e adicione um por vez ou vários juntos.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={handleToggleTodasSugestoes}
                      className="min-h-[38px] rounded-lg px-2.5 text-xs font-semibold text-teal-800 hover:bg-teal-50 whitespace-nowrap shrink-0"
                    >
                      {sugestoesRascunho.length > 0 &&
                      sugestoesRascunho.every((item) => item.selecionado)
                        ? 'Desmarcar todos'
                        : 'Selecionar todos'}
                    </button>
                  </div>

                  <div className="relative">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <input
                      type="search"
                      value={buscaSugestao}
                      onChange={(e) => setBuscaSugestao(e.target.value)}
                      placeholder="Filtrar sugestões por nome ou categoria..."
                      aria-label="Filtrar sugestões por nome ou categoria"
                      className="min-h-[42px] w-full rounded-xl border border-[#D4D4CE] bg-white pl-9 pr-3 text-sm text-[#14211E] focus:border-teal-700 focus:outline-none"
                    />
                  </div>

                  <ul className="max-h-80 overflow-y-auto space-y-2.5 pr-0.5">
                    {sugestoesRascunho
                      .filter((item) => {
                        const termo = normalizarTextoBusca(buscaSugestao);
                        if (!termo) return true;
                        return (
                          normalizarTextoBusca(item.nome).includes(termo) ||
                          normalizarTextoBusca(item.categoria).includes(termo)
                        );
                      })
                      .map((item) => {
                      const jaNoCatalogo = nomesCatalogoNormalizados.has(
                        normalizarTextoBusca(item.nome)
                      );
                      const salvandoEste = salvandoChaveUnica === item.chave;
                      return (
                        <li
                          key={item.chave}
                          className={`rounded-xl border p-3 space-y-2 transition-colors ${
                            item.selecionado
                              ? 'border-teal-700/60 bg-teal-50/40'
                              : 'border-[#E4E4DF] bg-white'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <label className="flex items-center gap-2.5 cursor-pointer min-w-0">
                              <input
                                type="checkbox"
                                checked={item.selecionado}
                                onChange={(e) =>
                                  atualizarSugestao(item.chave, { selecionado: e.target.checked })
                                }
                                className="h-5 w-5 rounded border-[#D4D4CE] accent-teal-700 shrink-0"
                              />
                              <span className="text-xs font-medium text-slate-500 truncate">
                                {item.categoria}
                                {jaNoCatalogo && (
                                  <span className="text-teal-800"> · Já no catálogo</span>
                                )}
                              </span>
                            </label>
                            <button
                              type="button"
                              disabled={salvandoEste || salvandoLote}
                              onClick={() => void handleAdicionarSugestaoUnica(item)}
                              className="min-h-[38px] rounded-lg border border-[#D4D4CE] bg-white px-3 text-xs font-semibold text-[#14211E] hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0"
                            >
                              {salvandoEste ? 'Adicionando...' : 'Adicionar'}
                            </button>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                            <div className="sm:col-span-7">
                              <label
                                htmlFor={`sug-nome-${item.chave}`}
                                className="sr-only"
                              >
                                Nome do produto
                              </label>
                              <input
                                id={`sug-nome-${item.chave}`}
                                type="text"
                                maxLength={100}
                                value={item.nome}
                                onChange={(e) =>
                                  atualizarSugestao(item.chave, {
                                    nome: e.target.value,
                                    selecionado: true,
                                  })
                                }
                                placeholder="Nome do produto"
                                className="min-h-[44px] w-full rounded-xl border border-[#D4D4CE] bg-white px-3 text-sm font-medium text-[#14211E] focus:border-teal-700 focus:outline-none"
                              />
                            </div>
                            <div className="sm:col-span-5">
                              <label
                                htmlFor={`sug-valor-${item.chave}`}
                                className="sr-only"
                              >
                                Valor em reais
                              </label>
                              <input
                                id={`sug-valor-${item.chave}`}
                                type="text"
                                inputMode="decimal"
                                value={item.valorStr}
                                onChange={(e) =>
                                  atualizarSugestao(item.chave, {
                                    valorStr: e.target.value,
                                    selecionado: true,
                                  })
                                }
                                placeholder="0,00"
                                className="min-h-[44px] w-full rounded-xl border border-[#D4D4CE] bg-white px-3 font-mono-nums text-sm font-semibold text-[#14211E] focus:border-teal-700 focus:outline-none"
                              />
                            </div>
                          </div>
                        </li>
                      );
                    })}
                  </ul>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <span className="font-mono-nums text-xs text-slate-600">
                      {sugestoesRascunho.filter((i) => i.selecionado).length} selecionado(s)
                    </span>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setSugestoesAbertas(false)}
                        className="min-h-[44px] rounded-xl border border-[#D4D4CE] bg-white px-4 text-sm font-semibold text-[#14211E] hover:bg-slate-50 whitespace-nowrap"
                      >
                        Cancelar
                      </button>
                      <button
                        type="button"
                        disabled={
                          salvandoLote ||
                          sugestoesRascunho.every((item) => !item.selecionado)
                        }
                        onClick={() => void handleSalvarSugestoesLote()}
                        className="min-h-[44px] rounded-xl bg-teal-700 px-4 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-50 whitespace-nowrap"
                      >
                        {salvandoLote
                          ? 'Salvando...'
                          : `Adicionar ${
                              sugestoesRascunho.filter((i) => i.selecionado).length || ''
                            } selecionado(s)`.trim()}
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* Formulário inline rápido de cadastro/edição no catálogo */}
              {formProdutoAberto && (
                <form
                  onSubmit={handleSalvarCatalogo}
                  className="rounded-xl border border-[#D4D4CE] bg-[#FAFAF8] p-4 space-y-3"
                >
                  <p className="text-sm font-bold text-[#14211E]">
                    {produtoEditandoId ? 'Editar produto do catálogo' : 'Cadastrar produto rápido'}
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                    <div className="sm:col-span-7">
                      <label htmlFor="cat-nome" className="block text-xs font-semibold text-slate-700">
                        Nome do produto
                      </label>
                      <input
                        id="cat-nome"
                        type="text"
                        required
                        maxLength={100}
                        value={catNome}
                        onChange={(e) => setCatNome(e.target.value)}
                        placeholder="Ex: Café 250g"
                        className="mt-1 min-h-[44px] w-full rounded-xl border border-[#D4D4CE] bg-white px-3 text-base text-[#14211E] focus:border-teal-700 focus:outline-none"
                      />
                    </div>
                    <div className="sm:col-span-5">
                      <label htmlFor="cat-valor" className="block text-xs font-semibold text-slate-700">
                        Valor (R$)
                      </label>
                      <input
                        id="cat-valor"
                        type="text"
                        inputMode="decimal"
                        required
                        value={catValorStr}
                        onChange={(e) => setCatValorStr(e.target.value)}
                        placeholder="0,00"
                        className="mt-1 min-h-[44px] w-full rounded-xl border border-[#D4D4CE] bg-white px-3 font-mono-nums text-base text-[#14211E] focus:border-teal-700 focus:outline-none"
                      />
                    </div>
                  </div>
                  <div className="flex flex-wrap justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setFormProdutoAberto(false);
                        setProdutoEditandoId(null);
                      }}
                      className="min-h-[44px] rounded-xl border border-[#D4D4CE] bg-white px-4 text-sm font-semibold text-[#14211E] hover:bg-slate-50"
                    >
                      Cancelar
                    </button>
                    <button
                      type="submit"
                      disabled={salvandoProduto}
                      className="min-h-[44px] rounded-xl bg-teal-700 px-4 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
                    >
                      {salvandoProduto ? 'Salvando...' : 'Salvar produto'}
                    </button>
                  </div>
                </form>
              )}

              {erroProduto && (
                <p className="rounded-xl bg-red-50 px-3.5 py-2.5 text-sm text-red-800" role="alert">
                  {erroProduto}
                </p>
              )}
              {msgProduto && (
                <p className="rounded-xl bg-teal-50 px-3.5 py-2.5 text-sm font-medium text-teal-900">
                  {msgProduto}
                </p>
              )}

              {/* Barra de pesquisa de produtos */}
              <div className="relative">
                <Search className="pointer-events-none absolute left-3.5 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-400" />
                <input
                  type="search"
                  value={buscaProduto}
                  onChange={(e) => setBuscaProduto(e.target.value)}
                  placeholder="Buscar produto pelo nome..."
                  aria-label="Buscar produto pelo nome"
                  className="min-h-[46px] w-full rounded-xl border border-[#D4D4CE] bg-[#FAFAF8] pl-10 pr-4 text-base text-[#14211E] focus:border-teal-700 focus:bg-white focus:outline-none"
                />
              </div>

              {/* Lista de produtos */}
              {produtosAtivosCatalogo.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[#D4D4CE] bg-[#FAFAF8] p-5 text-center space-y-3">
                  <p className="text-sm text-slate-600">
                    Nenhum produto cadastrado ainda. Cadastre seus itens mais vendidos ou comece com a lista pré-configurada.
                  </p>
                  {!formProdutoAberto && !sugestoesAbertas && (
                    <div className="flex flex-wrap items-center justify-center gap-2">
                      <button
                        type="button"
                        onClick={abrirSugestoes}
                        className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800 whitespace-nowrap"
                      >
                        <ListPlus className="h-4 w-4" />
                        <span>Usar produtos pré-configurados</span>
                      </button>
                      <button
                        type="button"
                        onClick={abrirNovoProduto}
                        className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-[#D4D4CE] bg-white px-4 py-2 text-sm font-semibold text-[#14211E] hover:bg-slate-50 whitespace-nowrap"
                      >
                        <Plus className="h-4 w-4 text-teal-700" />
                        <span>Cadastrar primeiro produto</span>
                      </button>
                    </div>
                  )}
                </div>
              ) : produtosFiltrados.length === 0 ? (
                <div className="rounded-xl border border-[#ECECE7] bg-[#FAFAF8] p-4 text-center space-y-2">
                  <p className="text-sm text-slate-600">
                    Nenhum produto encontrado para &ldquo;{buscaProduto.trim()}&rdquo;.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setItemProdutoId(null);
                      setItemNome(buscaProduto.trim());
                    }}
                    className="inline-flex min-h-[42px] items-center justify-center rounded-xl border border-[#D4D4CE] bg-white px-4 py-2 text-sm font-semibold text-[#14211E] hover:bg-slate-50"
                  >
                    Lançar &ldquo;{buscaProduto.trim()}&rdquo; manualmente abaixo
                  </button>
                </div>
              ) : (
                <ul className="max-h-60 overflow-y-auto divide-y divide-[#ECECE7] rounded-xl border border-[#ECECE7]">
                  {produtosFiltrados.map((p) => {
                    const selecionado = itemProdutoId === p.id;
                    return (
                      <li
                        key={p.id}
                        className={`flex items-center justify-between gap-2 px-3 py-2 transition-colors ${
                          selecionado ? 'bg-teal-50/80' : 'hover:bg-[#FAFAF8]'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => handleSelecionarProduto(p)}
                          className="flex min-h-[44px] flex-1 items-center justify-between gap-3 text-left min-w-0"
                        >
                          <span className="flex items-center gap-2 min-w-0">
                            {selecionado && (
                              <Check className="h-4 w-4 text-teal-700 shrink-0" />
                            )}
                            <span className="text-base font-semibold text-[#14211E] truncate">
                              {p.nome}
                            </span>
                          </span>
                          <span className="font-mono-nums text-base font-bold text-teal-800 shrink-0">
                            {formatCentavos(p.valorCentavos)}
                          </span>
                        </button>

                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => abrirEditarProduto(p)}
                            aria-label={`Editar ${p.nome}`}
                            title="Editar produto"
                            className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg text-slate-500 hover:bg-slate-200/70 hover:text-[#14211E]"
                          >
                            <Pencil className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDesativarProduto(p)}
                            aria-label={`Remover ${p.nome}`}
                            title="Remover produto do catálogo"
                            className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg text-slate-500 hover:bg-red-50 hover:text-red-700"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>

            {/* Produto selecionado / Lançamento manual com quantidade */}
            <section className="rounded-2xl border border-[#E4E4DF] bg-white p-4 sm:p-6 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-lg font-bold text-[#14211E]">
                  {itemProdutoId ? 'Produto selecionado' : 'Adicionar produto manual ou item'}
                </h2>
                {(itemNome || itemValorStr || itemQtd > 1) && (
                  <button
                    type="button"
                    onClick={limparItemAtual}
                    className="min-h-[38px] rounded-lg px-2.5 text-sm font-semibold text-slate-600 hover:bg-slate-100 hover:text-[#14211E]"
                  >
                    Limpar
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                <div className="sm:col-span-6">
                  <label htmlFor="item-nome" className="block text-sm font-semibold text-slate-700">
                    Nome do produto
                  </label>
                  <input
                    id="item-nome"
                    type="text"
                    maxLength={100}
                    value={itemNome}
                    onChange={(e) => {
                      setItemNome(e.target.value);
                      if (itemProdutoId) setItemProdutoId(null);
                    }}
                    placeholder="Ex: Café, Pão, Queijo..."
                    className="mt-1 min-h-[48px] w-full rounded-xl border border-[#D4D4CE] px-3.5 text-base text-[#14211E] focus:border-teal-700 focus:outline-none"
                  />
                </div>

                <div className="sm:col-span-3">
                  <label htmlFor="item-valor" className="block text-sm font-semibold text-slate-700">
                    Valor (R$)
                  </label>
                  <input
                    id="item-valor"
                    type="text"
                    inputMode="decimal"
                    value={itemValorStr}
                    onChange={(e) => {
                      setErro(null);
                      setItemValorStr(e.target.value);
                    }}
                    placeholder="0,00"
                    className="mt-1 min-h-[48px] w-full rounded-xl border border-[#D4D4CE] px-3 font-mono-nums text-base text-[#14211E] focus:border-teal-700 focus:outline-none"
                  />
                </div>

                <div className="sm:col-span-3">
                  <label htmlFor="item-qtd" className="block text-sm font-semibold text-slate-700">
                    Quantidade
                  </label>
                  <div className="mt-1 flex items-center rounded-xl border border-[#D4D4CE] bg-white">
                    <button
                      type="button"
                      onClick={() => setItemQtd((q) => Math.max(1, q - 1))}
                      aria-label="Diminuir quantidade"
                      className="flex min-h-[46px] min-w-[44px] items-center justify-center text-[#14211E] hover:bg-slate-50 rounded-l-xl"
                    >
                      <Minus className="h-4 w-4" />
                    </button>
                    <input
                      id="item-qtd"
                      type="number"
                      min={1}
                      max={999}
                      value={itemQtd}
                      onChange={(e) =>
                        setItemQtd(Math.max(1, Math.min(999, Number.parseInt(e.target.value, 10) || 1)))
                      }
                      className="min-h-[46px] w-full min-w-[36px] text-center font-mono-nums text-base font-bold text-[#14211E] focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setItemQtd((q) => Math.min(999, q + 1))}
                      aria-label="Aumentar quantidade"
                      className="flex min-h-[46px] min-w-[44px] items-center justify-center text-[#14211E] hover:bg-slate-50 rounded-r-xl"
                    >
                      <Plus className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#ECECE7] pt-3">
                <div className="text-sm text-slate-700">
                  Subtotal do item:{' '}
                  <strong className="font-mono-nums text-base font-bold text-[#14211E]">
                    {formatCentavos(itemAtualSubtotalCentavos)}
                  </strong>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {!itemProdutoId && itemNome.trim().length >= 2 && itemValorUnitarioCentavos > 0 && (
                    <button
                      type="button"
                      disabled={salvandoProduto}
                      onClick={() => void handleSalvarItemManualNoCatalogo()}
                      className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-[#D4D4CE] bg-white px-3.5 py-2 text-sm font-semibold text-[#14211E] hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0"
                    >
                      <BookmarkPlus className="h-4 w-4 text-teal-700" />
                      <span>Salvar no catálogo</span>
                    </button>
                  )}

                  <button
                    type="button"
                    disabled={itemValorUnitarioCentavos <= 0}
                    onClick={handleAdicionarItemNaLista}
                    className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-teal-700 bg-teal-50 px-4 py-2 text-sm font-semibold text-teal-900 hover:bg-teal-100 disabled:opacity-40 whitespace-nowrap shrink-0"
                  >
                    <Plus className="h-4 w-4" />
                    <span>Incluir mais um item</span>
                  </button>
                </div>
              </div>

              {/* Lista de itens já incluídos nesta compra */}
              {itensLista.length > 0 && (
                <div className="border-t border-[#ECECE7] pt-4 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <p className="text-sm font-bold text-[#14211E]">
                      Itens na compra ({itensLista.length})
                    </p>
                    <span className="font-mono-nums text-sm font-bold text-teal-800">
                      Subtotal lista: {formatCentavos(totalListaCentavos)}
                    </span>
                  </div>
                  <ul className="divide-y divide-[#ECECE7] rounded-xl border border-[#ECECE7] bg-[#FAFAF8]">
                    {itensLista.map((item) => {
                      const sub = calcularSubtotalItem(item.valorUnitarioCentavos, item.quantidade);
                      return (
                        <li
                          key={item.id}
                          className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5"
                        >
                          <div className="min-w-0 flex-1">
                            <p className="text-sm font-bold text-[#14211E] truncate">{item.nome}</p>
                            <p className="font-mono-nums text-xs text-slate-600">
                              {formatCentavos(item.valorUnitarioCentavos)} un.
                            </p>
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            <div className="flex items-center rounded-lg border border-[#D4D4CE] bg-white">
                              <button
                                type="button"
                                onClick={() => handleAlterarQtdLista(item.id, -1)}
                                aria-label={`Diminuir quantidade de ${item.nome}`}
                                className="flex min-h-[38px] min-w-[38px] items-center justify-center text-[#14211E] hover:bg-slate-50"
                              >
                                <Minus className="h-3.5 w-3.5" />
                              </button>
                              <span className="min-w-[28px] text-center font-mono-nums text-sm font-bold text-[#14211E]">
                                {item.quantidade}
                              </span>
                              <button
                                type="button"
                                onClick={() => handleAlterarQtdLista(item.id, 1)}
                                aria-label={`Aumentar quantidade de ${item.nome}`}
                                className="flex min-h-[38px] min-w-[38px] items-center justify-center text-[#14211E] hover:bg-slate-50"
                              >
                                <Plus className="h-3.5 w-3.5" />
                              </button>
                            </div>

                            <span className="min-w-[78px] text-right font-mono-nums text-sm font-bold text-[#14211E]">
                              {formatCentavos(sub)}
                            </span>

                            <button
                              type="button"
                              onClick={() => handleRemoverItemLista(item.id)}
                              aria-label={`Remover ${item.nome} da compra`}
                              className="flex min-h-[38px] min-w-[38px] items-center justify-center rounded-lg text-slate-500 hover:bg-red-50 hover:text-red-700"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}
            </section>
          </div>

          {/* Coluna direita: Visor total, Teclado numérico manual, Observação e Confirmação */}
          <div className="lg:col-span-5 lg:sticky lg:top-20 rounded-2xl border border-[#E4E4DF] bg-white p-5 sm:p-6 space-y-5">
            {/* Visor de valor grande */}
            <div className="rounded-2xl bg-[#F3F4F1] p-5 text-center">
              <p className="text-sm font-medium text-slate-600">Valor total da compra</p>
              <p className="mt-1 font-mono-nums text-4xl font-extrabold text-[#14211E]">
                {formatCentavos(valorCentavos)}
              </p>

              {totalItensCentavos > 0 && valorTecladoCentavos > 0 && (
                <p className="mt-1.5 font-mono-nums text-xs text-slate-600">
                  Produtos: {formatCentavos(totalItensCentavos)} · Valor avulso:{' '}
                  {formatCentavos(valorTecladoCentavos)}
                </p>
              )}

              {validacao && valorCentavos > 0 && (
                <div className="mt-3 flex flex-wrap items-center justify-center gap-2 text-sm">
                  <span>
                    Novo saldo:{' '}
                    <strong className="font-mono-nums">{formatCentavos(validacao.novoSaldo)}</strong>
                  </span>
                  <span aria-hidden="true">·</span>
                  {validacao.exigePinDono ? (
                    <span className="inline-flex items-center gap-1 font-semibold text-amber-800">
                      <AlertTriangle className="h-4 w-4" />
                      {isDono
                        ? 'Acima do limite (pede PIN do Dono)'
                        : 'Acima do limite (requer autorização do dono)'}
                    </span>
                  ) : (
                    <span className="font-semibold text-teal-800">Dentro do limite</span>
                  )}
                </div>
              )}
            </div>

            {/* Atalhos rápidos + Teclado numérico tátil (valor manual rápido/avulso) */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <p className="text-xs font-semibold text-slate-600">
                  Valor manual rápido {totalItensCentavos > 0 ? '(adicional avulso)' : ''}
                </p>
                {valorTecladoCentavos > 0 && (
                  <button
                    type="button"
                    onClick={() => setCentavosDigits('')}
                    className="text-xs font-semibold text-teal-800 hover:underline"
                  >
                    Zerar teclado
                  </button>
                )}
              </div>

              <div className="grid grid-cols-4 gap-2">
                {[500, 1000, 2000, 5000].map((val) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => {
                      setErro(null);
                      setCentavosDigits(String(valorTecladoCentavos + val));
                    }}
                    className="min-h-[44px] rounded-xl border border-[#D4D4CE] bg-white font-mono-nums text-sm font-bold text-[#14211E] hover:bg-slate-50"
                  >
                    +{formatCentavos(val)}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-3 gap-2">
                {['1', '2', '3', '4', '5', '6', '7', '8', '9', '00', '0'].map((key) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => appendDigit(key)}
                    className="min-h-[52px] rounded-xl border border-[#E4E4DF] bg-[#FAFAF8] font-mono-nums text-xl font-bold text-[#14211E] hover:bg-slate-100 active:scale-[0.98] transition-transform"
                  >
                    {key}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={handleBackspace}
                  aria-label="Apagar último dígito"
                  className="min-h-[52px] flex items-center justify-center rounded-xl border border-[#E4E4DF] bg-[#FAFAF8] text-[#14211E] hover:bg-slate-100 active:scale-[0.98]"
                >
                  <Delete className="h-5 w-5" />
                </button>
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="itens-compra" className="block text-sm font-semibold text-slate-700">
                  O que comprou? (opcional)
                </label>
                {itensEditadoManualmente && resumoAutomaticoItens && (
                  <button
                    type="button"
                    onClick={() => {
                      setItensEditadoManualmente(false);
                      setItens(resumoAutomaticoItens);
                    }}
                    className="text-xs font-semibold text-teal-800 hover:underline"
                  >
                    Preencher dos itens
                  </button>
                )}
              </div>
              <input
                id="itens-compra"
                type="text"
                maxLength={240}
                value={itens}
                onChange={(e) => {
                  const val = e.target.value;
                  setItens(val);
                  setItensEditadoManualmente(val.trim().length > 0);
                }}
                placeholder="Ex: Pão, café e leite"
                className="mt-1.5 min-h-[48px] w-full rounded-xl border border-[#D4D4CE] px-4 text-base text-[#14211E] focus:border-teal-700 focus:outline-none"
              />
            </div>

            {erro && (
              <p className="rounded-xl bg-red-50 px-4 py-3 text-base font-medium text-red-800" role="alert">
                {erro}
              </p>
            )}

            {/* Bloqueio de compra acima do limite para atendente */}
            {!isDono &&
              bloqueioLimiteAberto &&
              validacao?.exigePinDono &&
              excedenteInfo &&
              !solicitacaoCorrespondente && (
                <div
                  className="rounded-2xl border border-amber-300 bg-amber-50 p-4 space-y-3"
                  role="alertdialog"
                  aria-labelledby="bloqueio-limite-titulo"
                >
                  <div className="flex items-start gap-2.5">
                    <ShieldAlert className="h-5 w-5 text-amber-800 shrink-0 mt-0.5" />
                    <div className="space-y-1">
                      <p id="bloqueio-limite-titulo" className="text-sm font-bold text-amber-950">
                        Limite de crédito insuficiente. Deseja solicitar autorização ao responsável pelo mercado?
                      </p>
                      <p className="text-xs text-amber-900">
                        Limite disponível:{' '}
                        <strong className="font-mono-nums">
                          {formatCentavos(excedenteInfo.limiteDisponivel)}
                        </strong>{' '}
                        · Excedente:{' '}
                        <strong className="font-mono-nums text-red-800">
                          {formatCentavos(excedenteInfo.excedente)}
                        </strong>
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <button
                      type="button"
                      onClick={() => setBloqueioLimiteAberto(false)}
                      className="min-h-[44px] flex-1 rounded-xl border border-[#D4D4CE] bg-white px-3.5 py-2 text-sm font-semibold text-[#14211E] hover:bg-slate-50"
                    >
                      Voltar e editar compra
                    </button>
                    <button
                      type="button"
                      disabled={solicitandoAuth}
                      onClick={() => void handleSolicitarAutorizacaoDono()}
                      className="min-h-[44px] flex-1 rounded-xl bg-amber-700 px-3.5 py-2 text-sm font-semibold text-white hover:bg-amber-800 disabled:opacity-50"
                    >
                      {solicitandoAuth ? 'Enviando...' : 'Solicitar autorização ao dono'}
                    </button>
                  </div>
                </div>
              )}

            {/* Status da solicitação ativa para esta compra (atendente) */}
            {!isDono && solicitacaoCorrespondente && (
              <div
                className={`rounded-2xl border p-4 space-y-3 ${
                  solicitacaoCorrespondente.status === 'aprovada'
                    ? 'border-teal-300 bg-teal-50/70'
                    : solicitacaoCorrespondente.status === 'recusada'
                    ? 'border-red-300 bg-red-50'
                    : 'border-amber-300 bg-amber-50'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2">
                    {solicitacaoCorrespondente.status === 'aprovada' && (
                      <CheckCircle2 className="h-5 w-5 text-teal-700 shrink-0" />
                    )}
                    {solicitacaoCorrespondente.status === 'pendente' && (
                      <Clock className="h-5 w-5 text-amber-800 shrink-0" />
                    )}
                    {solicitacaoCorrespondente.status === 'recusada' && (
                      <XCircle className="h-5 w-5 text-red-700 shrink-0" />
                    )}
                    <span className="text-sm font-bold text-[#14211E]">
                      {solicitacaoCorrespondente.status === 'pendente'
                        ? 'Aguardando autorização'
                        : solicitacaoCorrespondente.status === 'aprovada'
                        ? 'Autorizada pelo dono'
                        : 'Solicitação recusada pelo dono'}
                    </span>
                  </div>
                  <Link
                    to="/autorizacoes"
                    className="text-xs font-semibold text-teal-800 hover:underline whitespace-nowrap"
                  >
                    Ver solicitações
                  </Link>
                </div>

                <div className="text-xs text-slate-700 space-y-1">
                  <p>
                    Cliente: <strong>{solicitacaoCorrespondente.clienteNome}</strong> · Compra:{' '}
                    <strong className="font-mono-nums">
                      {formatCentavos(solicitacaoCorrespondente.valorCompra)}
                    </strong>
                  </p>
                  <p>
                    Limite disponível:{' '}
                    <strong className="font-mono-nums">
                      {formatCentavos(solicitacaoCorrespondente.limiteDisponivel)}
                    </strong>{' '}
                    · Excedente:{' '}
                    <strong className="font-mono-nums text-red-800">
                      {formatCentavos(solicitacaoCorrespondente.excedente)}
                    </strong>
                  </p>
                  <p>
                    Atendente: <strong>{solicitacaoCorrespondente.atendenteNome}</strong> ·{' '}
                    <span className="font-mono-nums">
                      {solicitacaoCorrespondente.criadoEm.toLocaleString('pt-BR', {
                        timeZone: 'America/Bahia',
                        dateStyle: 'short',
                        timeStyle: 'short',
                      })}
                    </span>
                  </p>
                  {solicitacaoCorrespondente.motivoRecusa && (
                    <p className="text-red-800 font-medium">
                      Motivo: {solicitacaoCorrespondente.motivoRecusa}
                    </p>
                  )}
                </div>

                {solicitacaoCorrespondente.status === 'pendente' && (
                  <div className="space-y-2">
                    {Boolean((comercio?.whatsappContato || '').trim()) && (
                      <a
                        href={buildWhatsAppUrl(
                          comercio?.whatsappContato || '',
                          gerarMensagemWhatsAppSolicitacaoAutorizacao({
                            clienteNome: solicitacaoCorrespondente.clienteNome,
                            valorCompraCentavos: solicitacaoCorrespondente.valorCompra,
                            limiteDisponivelCentavos: solicitacaoCorrespondente.limiteDisponivel,
                            excedenteCentavos: solicitacaoCorrespondente.excedente,
                          })
                        )}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-[#15803D] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#166534]"
                      >
                        <MessageCircle className="h-4 w-4" />
                        <span>Avisar o dono</span>
                      </a>
                    )}
                    <p className="text-[11px] text-slate-600">
                      O WhatsApp serve apenas como aviso. A liberação oficial ocorre aqui no sistema após o dono confirmar o PIN.
                    </p>
                  </div>
                )}

                {solicitacaoCorrespondente.status === 'aprovada' && (
                  <button
                    type="button"
                    disabled={salvando}
                    onClick={() => void executarCompraComAutorizacao(solicitacaoCorrespondente.id)}
                    className="min-h-[48px] w-full rounded-xl bg-teal-700 px-4 py-2.5 text-base font-bold text-white hover:bg-teal-800 disabled:opacity-50"
                  >
                    {salvando ? 'Finalizando...' : 'Finalizar compra autorizada'}
                  </button>
                )}

                {solicitacaoCorrespondente.status === 'recusada' && (
                  <button
                    type="button"
                    onClick={() => {
                      setSolicitacaoIdAtiva(null);
                      setSolicitacaoAtiva(null);
                      setBloqueioLimiteAberto(false);
                    }}
                    className="min-h-[44px] w-full rounded-xl border border-[#D4D4CE] bg-white px-4 py-2 text-sm font-semibold text-[#14211E] hover:bg-slate-50"
                  >
                    Voltar e editar compra
                  </button>
                )}
              </div>
            )}

            <button
              type="button"
              disabled={
                salvando ||
                valorCentavos <= 0 ||
                (!isDono && solicitacaoCorrespondente?.status === 'pendente')
              }
              onClick={handleConfirmar}
              className="min-h-[56px] w-full rounded-2xl bg-teal-700 px-6 py-4 text-lg font-bold text-white hover:bg-teal-800 disabled:opacity-50"
            >
              {salvando
                ? 'Registrando...'
                : validacao?.exigePinDono
                ? isDono
                  ? 'Liberar com PIN do Dono'
                  : solicitacaoCorrespondente?.status === 'aprovada'
                  ? 'Finalizar compra autorizada'
                  : solicitacaoCorrespondente?.status === 'pendente'
                  ? 'Aguardando autorização do dono'
                  : 'Solicitar autorização ao dono'
                : 'Confirmar compra'}
            </button>
          </div>
        </div>
      )}

      {isDono && comercio && clienteSelecionado && (
        <PinModal
          open={pinModalOpen}
          comercio={comercio}
          clienteNome={clienteSelecionado.nome}
          valorCompraCentavos={valorCentavos}
          novoSaldoCentavos={clienteSelecionado.saldoDevedor + valorCentavos}
          limiteCreditoCentavos={clienteSelecionado.limiteCredito}
          onAuthorized={(donoUid) => {
            setPinModalOpen(false);
            void executarCompra(donoUid);
          }}
          onClose={() => setPinModalOpen(false)}
        />
      )}
    </div>
  );
};
