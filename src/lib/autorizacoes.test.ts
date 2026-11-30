import crypto from 'node:crypto';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  calcularExcedenteLimite,
  gerarMensagemWhatsAppSolicitacaoAutorizacao,
} from './businessRules';
import { hashPin } from './crypto';
import {
  clearCertsCacheForTest,
  getFirebaseServerTarget,
  isCorsOriginAllowed,
  signApprovalToken,
  validarAprovacaoCompraNoServidor,
  validarPinDonoNoServidor,
  verifyPinHashNode,
} from './serverFirebaseAuth';

function toBase64Url(input: Buffer | string): string {
  const buf = typeof input === 'string' ? Buffer.from(input, 'utf8') : input;
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function createSignedFirebaseJwt(params: {
  uid: string;
  privateKeyPem: string;
  kid?: string;
  nowSec?: number;
  projectId?: string;
}): string {
  const nowSec = params.nowSec ?? Math.floor(Date.now() / 1000);
  const projectId = params.projectId ?? getFirebaseServerTarget().projectId;
  const header = toBase64Url(
    JSON.stringify({
      alg: 'RS256',
      typ: 'JWT',
      kid: params.kid ?? 'test-kid',
    })
  );
  const payload = toBase64Url(
    JSON.stringify({
      aud: projectId,
      iss: `https://securetoken.google.com/${projectId}`,
      sub: params.uid,
      iat: nowSec - 10,
      exp: nowSec + 3600,
    })
  );
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(`${header}.${payload}`);
  signer.end();
  const signature = signer.sign(params.privateKeyPem);
  return `${header}.${payload}.${toBase64Url(signature)}`;
}

describe('Regras de domínio de autorização acima do limite', () => {
  it('calcula corretamente o limite disponível e o valor excedente', () => {
    expect(calcularExcedenteLimite(3000, 5000, 10000)).toEqual({
      limiteDisponivel: 7000,
      excedente: 0,
      novoSaldo: 8000,
    });

    expect(calcularExcedenteLimite(8000, 5000, 10000)).toEqual({
      limiteDisponivel: 2000,
      excedente: 3000,
      novoSaldo: 13000,
    });

    expect(calcularExcedenteLimite(12000, 4000, 10000)).toEqual({
      limiteDisponivel: 0,
      excedente: 4000,
      novoSaldo: 16000,
    });
  });

  it('gera exatamente a mensagem de WhatsApp solicitada', () => {
    const msg = gerarMensagemWhatsAppSolicitacaoAutorizacao({
      clienteNome: 'Maria Silva',
      valorCompraCentavos: 8500,
      limiteDisponivelCentavos: 5000,
      excedenteCentavos: 3500,
    });

    expect(msg).toContain(
      'Olá! A atendente está solicitando autorização para uma compra acima do limite de crédito.'
    );
    expect(msg).toContain('Cliente: Maria Silva');
    expect(msg).toContain('Valor da compra: R$\u00a085,00');
    expect(msg).toContain('Limite disponível: R$\u00a050,00');
    expect(msg).toContain('Valor excedente: R$\u00a035,00');
    expect(msg).toContain('Acesse sua Caderneta Digital para aprovar ou recusar a solicitação.');
  });
});

describe('Validação de PIN e aprovação no servidor', () => {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });

  const pinSalt = 'salt-seguro-teste';
  const pinHash = crypto.pbkdf2Sync('1234', pinSalt, 100_000, 32, 'sha256').toString('hex');

  let patchedComercioFields: Record<string, unknown> | null = null;
  let mockDocs: Record<string, Record<string, unknown> | null> = {};

  const createMockFetch = (): typeof fetch => {
    return (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();

      if (url.includes('googleapis.com/robot/v1/metadata/x509')) {
        return new Response(JSON.stringify({ 'test-kid': publicKey }), {
          status: 200,
          headers: { 'content-type': 'application/json', 'cache-control': 'max-age=3600' },
        });
      }

      const match = url.match(/\/documents\/([^?]+)/);
      const docPath = match ? decodeURIComponent(match[1]) : '';

      if ((init?.method ?? 'GET') === 'PATCH') {
        patchedComercioFields = JSON.parse(String(init?.body || '{}')) as Record<string, unknown>;
        return new Response(JSON.stringify({ name: docPath }), { status: 200 });
      }

      const doc = mockDocs[docPath];
      if (!doc) {
        return new Response(JSON.stringify({ error: { status: 'NOT_FOUND' } }), { status: 404 });
      }
      return new Response(JSON.stringify({ fields: doc }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }) as typeof fetch;
  };

  beforeEach(() => {
    clearCertsCacheForTest();
    patchedComercioFields = null;
    mockDocs = {
      'usuarios/dono-1': {
        uid: { stringValue: 'dono-1' },
        comercioId: { stringValue: 'com-1' },
        perfil: { stringValue: 'dono' },
        ativo: { booleanValue: true },
      },
      'usuarios/atend-1': {
        uid: { stringValue: 'atend-1' },
        comercioId: { stringValue: 'com-1' },
        perfil: { stringValue: 'atendente' },
        ativo: { booleanValue: true },
      },
      'comercios/com-1': {
        donoUid: { stringValue: 'dono-1' },
        pinHash: { stringValue: pinHash },
        pinSalt: { stringValue: pinSalt },
        pinTentativasErradas: { integerValue: '0' },
        pinBloqueadoAte: { timestampValue: new Date(0).toISOString() },
      },
      'solicitacoesAutorizacao/sol-1': {
        comercioId: { stringValue: 'com-1' },
        clienteId: { stringValue: 'cli-1' },
        atendenteUid: { stringValue: 'atend-1' },
        valorCompra: { integerValue: '5500' },
        status: { stringValue: 'pendente' },
        usada: { booleanValue: false },
      },
    };
  });

  it('rejeita formato inválido de PIN e impede atendente de validar PIN', async () => {
    const fetchImpl = createMockFetch();
    const tokenDono = createSignedFirebaseJwt({ uid: 'dono-1', privateKeyPem: privateKey });
    const tokenAtendente = createSignedFirebaseJwt({ uid: 'atend-1', privateKeyPem: privateKey });

    await expect(
      validarPinDonoNoServidor({
        idToken: tokenDono,
        comercioId: 'com-1',
        pin: '12',
        fetchImpl,
      })
    ).rejects.toMatchObject({ status: 400 });

    await expect(
      validarPinDonoNoServidor({
        idToken: tokenAtendente,
        comercioId: 'com-1',
        pin: '1234',
        fetchImpl,
      })
    ).rejects.toMatchObject({ status: 403 });
  });

  it('incrementa tentativas erradas, bloqueia na 5a falha e aprova com PIN válido emitindo selo HMAC', async () => {
    const fetchImpl = createMockFetch();
    const tokenDono = createSignedFirebaseJwt({ uid: 'dono-1', privateKeyPem: privateKey });

    await expect(
      validarPinDonoNoServidor({
        idToken: tokenDono,
        comercioId: 'com-1',
        pin: '9999',
        solicitacaoId: 'sol-1',
        fetchImpl,
      })
    ).rejects.toMatchObject({ status: 401 });

    expect(patchedComercioFields).toBeTruthy();

    mockDocs['comercios/com-1'] = {
      ...mockDocs['comercios/com-1']!,
      pinTentativasErradas: { integerValue: '4' },
    };

    await expect(
      validarPinDonoNoServidor({
        idToken: tokenDono,
        comercioId: 'com-1',
        pin: '9999',
        solicitacaoId: 'sol-1',
        fetchImpl,
      })
    ).rejects.toMatchObject({ status: 429 });

    mockDocs['comercios/com-1'] = {
      ...mockDocs['comercios/com-1']!,
      pinTentativasErradas: { integerValue: '2' },
      pinBloqueadoAte: { timestampValue: new Date(0).toISOString() },
    };

    const res = await validarPinDonoNoServidor({
      idToken: tokenDono,
      comercioId: 'com-1',
      pin: '1234',
      solicitacaoId: 'sol-1',
      fetchImpl,
    });

    expect(res.ok).toBe(true);
    expect(res.donoUid).toBe('dono-1');
    expect(res.tokenValidacaoServer).toBeTypeOf('string');
    expect(res.tokenValidacaoServer!.length).toBeGreaterThan(20);
  });

  it('valida aprovação no servidor e bloqueia reutilização, alteração de valor ou selo adulterado', async () => {
    const fetchImpl = createMockFetch();
    const tokenAtendente = createSignedFirebaseJwt({ uid: 'atend-1', privateKeyPem: privateKey });
    const seloValido = signApprovalToken({
      comercioId: 'com-1',
      solicitacaoId: 'sol-1',
      donoUid: 'dono-1',
      clienteId: 'cli-1',
      valorCompra: 5500,
    });

    // Enquanto ainda está pendente, deve recusar (409)
    await expect(
      validarAprovacaoCompraNoServidor({
        idToken: tokenAtendente,
        solicitacaoId: 'sol-1',
        comercioId: 'com-1',
        clienteId: 'cli-1',
        valorCompra: 5500,
        fetchImpl,
      })
    ).rejects.toMatchObject({ status: 409 });

    // Aprovada pelo dono com selo válido
    mockDocs['solicitacoesAutorizacao/sol-1'] = {
      comercioId: { stringValue: 'com-1' },
      clienteId: { stringValue: 'cli-1' },
      atendenteUid: { stringValue: 'atend-1' },
      donoUid: { stringValue: 'dono-1' },
      valorCompra: { integerValue: '5500' },
      status: { stringValue: 'aprovada' },
      usada: { booleanValue: false },
      tokenValidacaoServer: { stringValue: seloValido },
    };

    const ok = await validarAprovacaoCompraNoServidor({
      idToken: tokenAtendente,
      solicitacaoId: 'sol-1',
      comercioId: 'com-1',
      clienteId: 'cli-1',
      valorCompra: 5500,
      fetchImpl,
    });
    expect(ok).toEqual({ ok: true, donoUid: 'dono-1', solicitacaoId: 'sol-1' });

    // Valor alterado na tentativa de finalização -> 422
    await expect(
      validarAprovacaoCompraNoServidor({
        idToken: tokenAtendente,
        solicitacaoId: 'sol-1',
        comercioId: 'com-1',
        clienteId: 'cli-1',
        valorCompra: 9900,
        fetchImpl,
      })
    ).rejects.toMatchObject({ status: 422 });

    // Selo adulterado -> 403
    mockDocs['solicitacoesAutorizacao/sol-1'] = {
      ...mockDocs['solicitacoesAutorizacao/sol-1']!,
      tokenValidacaoServer: { stringValue: '123456.' + 'a'.repeat(64) },
    };
    await expect(
      validarAprovacaoCompraNoServidor({
        idToken: tokenAtendente,
        solicitacaoId: 'sol-1',
        comercioId: 'com-1',
        clienteId: 'cli-1',
        valorCompra: 5500,
        fetchImpl,
      })
    ).rejects.toMatchObject({ status: 403 });

    // Autorização já usada -> 409
    mockDocs['solicitacoesAutorizacao/sol-1'] = {
      ...mockDocs['solicitacoesAutorizacao/sol-1']!,
      status: { stringValue: 'concluida' },
      usada: { booleanValue: true },
      lancamentoId: { stringValue: 'lanc-1' },
      tokenValidacaoServer: { stringValue: seloValido },
    };
    await expect(
      validarAprovacaoCompraNoServidor({
        idToken: tokenAtendente,
        solicitacaoId: 'sol-1',
        comercioId: 'com-1',
        clienteId: 'cli-1',
        valorCompra: 5500,
        fetchImpl,
      })
    ).rejects.toMatchObject({ status: 409 });
  });

  it('permite requisições same-origin em produção mesmo quando APP_URL difere do host acessado e bloqueia origens externas', () => {
    const allowedOrigins = ['https://ais-dev-exemplo.run.app'];

    // Shared App URL acessado diretamente (same-origin) deve ser permitido
    expect(
      isCorsOriginAllowed({
        origin: 'https://ais-pre-exemplo.run.app',
        requestHost: 'ais-pre-exemplo.run.app',
        requestProto: 'https',
        allowedOrigins,
        isProd: true,
      })
    ).toBe(true);

    // Origem externa de terceiro deve continuar bloqueada
    expect(
      isCorsOriginAllowed({
        origin: 'https://malicioso.example.com',
        requestHost: 'ais-pre-exemplo.run.app',
        requestProto: 'https',
        allowedOrigins,
        isProd: true,
      })
    ).toBe(false);
  });

  it('valida no servidor o hash PBKDF2 gerado no cliente pelo WebCrypto', async () => {
    const { hash, salt } = await hashPin('4829');
    expect(verifyPinHashNode('4829', salt, hash)).toBe(true);
    expect(verifyPinHashNode('4829', salt, hash.toUpperCase())).toBe(true);
    expect(verifyPinHashNode('0000', salt, hash)).toBe(false);
  });
});
