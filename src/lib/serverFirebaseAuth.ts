import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

interface FirebaseAppletConfig {
  projectId: string;
  firestoreDatabaseId?: string;
}

let cachedAppletConfig: FirebaseAppletConfig | null = null;

function loadFirebaseAppletConfig(): FirebaseAppletConfig {
  if (cachedAppletConfig) return cachedAppletConfig;
  const candidates = [
    path.resolve(process.cwd(), 'firebase-applet-config.json'),
    path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../firebase-applet-config.json'),
  ];
  for (const candidate of candidates) {
    try {
      if (fs.existsSync(candidate)) {
        const parsed = JSON.parse(fs.readFileSync(candidate, 'utf8')) as FirebaseAppletConfig;
        if (parsed?.projectId) {
          cachedAppletConfig = parsed;
          return parsed;
        }
      }
    } catch {
      // tenta o próximo caminho
    }
  }
  cachedAppletConfig = {
    projectId: process.env.VITE_FIREBASE_PROJECT_ID || 'gen-lang-client-0775945113',
    firestoreDatabaseId:
      process.env.VITE_FIREBASE_FIRESTORE_DATABASE_ID ||
      'ai-studio-15c09574-c2b8-4041-88bc-d9a5b388de44',
  };
  return cachedAppletConfig;
}

const GOOGLE_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';

const inMemoryFallbackSigningSecret = crypto.randomBytes(32).toString('hex');

interface CachedCerts {
  certs: Record<string, string>;
  expiresAtMs: number;
}

let certsCache: CachedCerts | null = null;

export class ServerAuthHttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
    this.name = 'ServerAuthHttpError';
  }
}

export function getFirebaseServerTarget() {
  const rawConfig = loadFirebaseAppletConfig();
  const customProjectId = process.env.VITE_FIREBASE_PROJECT_ID;
  const projectId = customProjectId || rawConfig.projectId;
  const isCustomProject = Boolean(customProjectId && customProjectId !== rawConfig.projectId);
  const databaseId =
    process.env.VITE_FIREBASE_FIRESTORE_DATABASE_ID ||
    (isCustomProject ? '(default)' : rawConfig.firestoreDatabaseId) ||
    '(default)';
  return { projectId, databaseId };
}

function getSigningSecret(): string {
  const envSecret = process.env.PIN_SIGNING_SECRET?.trim();
  return envSecret || inMemoryFallbackSigningSecret;
}

function base64UrlToBuffer(input: string): Buffer {
  const normalized = input.replace(/-/g, '+').replace(/_/g, '/');
  const pad = normalized.length % 4;
  const padded = pad ? normalized + '='.repeat(4 - pad) : normalized;
  return Buffer.from(padded, 'base64');
}

function decodeJwtPart<T>(part: string): T {
  const json = base64UrlToBuffer(part).toString('utf8');
  return JSON.parse(json) as T;
}

export function isCorsOriginAllowed(params: {
  origin?: string;
  requestHost?: string;
  requestProto?: string;
  allowedOrigins: string[];
  isProd: boolean;
}): boolean {
  if (!params.origin || !params.isProd || params.allowedOrigins.length === 0) {
    return true;
  }
  const normalizedOrigin = params.origin.replace(/\/+$/, '');
  if (params.allowedOrigins.includes(normalizedOrigin)) {
    return true;
  }
  if (params.requestHost) {
    try {
      const originUrl = new URL(normalizedOrigin);
      const reqHostClean = params.requestHost.split(',')[0].trim().toLowerCase();
      if (originUrl.host.toLowerCase() === reqHostClean) {
        const expectedProto = params.requestProto
          ? `${params.requestProto.split(',')[0].trim().toLowerCase()}:`
          : originUrl.protocol;
        if (originUrl.protocol === expectedProto) {
          return true;
        }
      }
    } catch {
      return false;
    }
  }
  return false;
}

export async function getGooglePublicCerts(
  fetchImpl: typeof fetch = fetch,
  nowMs: number = Date.now(),
  forceRefresh: boolean = false
): Promise<Record<string, string>> {
  if (!forceRefresh && certsCache && certsCache.expiresAtMs > nowMs) {
    return certsCache.certs;
  }

  const res = await fetchImpl(GOOGLE_CERTS_URL);
  if (!res.ok) {
    throw new ServerAuthHttpError(503, 'Não foi possível validar a sessão no momento.');
  }
  const certs = (await res.json()) as Record<string, string>;
  const cacheControl = res.headers.get('cache-control') || '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
  const maxAgeSec = maxAgeMatch ? Number.parseInt(maxAgeMatch[1], 10) : 3600;
  certsCache = {
    certs,
    expiresAtMs: nowMs + Math.max(60, maxAgeSec) * 1000,
  };
  return certs;
}

export function clearCertsCacheForTest(): void {
  certsCache = null;
}

export interface VerifiedFirebaseToken {
  uid: string;
  email?: string;
}

export async function verifyFirebaseIdToken(
  idToken: string,
  options?: {
    fetchImpl?: typeof fetch;
    nowMs?: number;
    projectId?: string;
  }
): Promise<VerifiedFirebaseToken> {
  const clean = idToken.trim();
  const parts = clean.split('.');
  if (parts.length !== 3) {
    throw new ServerAuthHttpError(401, 'Token de autenticação inválido.');
  }

  let header: { alg?: string; kid?: string };
  let payload: {
    aud?: string;
    iss?: string;
    sub?: string;
    exp?: number;
    iat?: number;
    email?: string;
  };
  try {
    header = decodeJwtPart(parts[0]);
    payload = decodeJwtPart(parts[1]);
  } catch {
    throw new ServerAuthHttpError(401, 'Token de autenticação malformado.');
  }

  const nowMs = options?.nowMs ?? Date.now();
  const nowSec = Math.floor(nowMs / 1000);
  const projectId = options?.projectId || getFirebaseServerTarget().projectId;

  if (header.alg !== 'RS256' || !header.kid) {
    throw new ServerAuthHttpError(401, 'Algoritmo do token não suportado.');
  }
  if (payload.aud !== projectId) {
    throw new ServerAuthHttpError(401, 'Token emitido para outro projeto.');
  }
  if (payload.iss !== `https://securetoken.google.com/${projectId}`) {
    throw new ServerAuthHttpError(401, 'Emissor do token inválido.');
  }
  if (!payload.sub || !/^[a-zA-Z0-9_-]{1,128}$/.test(payload.sub)) {
    throw new ServerAuthHttpError(401, 'Identificador de usuário inválido no token.');
  }
  if (typeof payload.exp !== 'number' || payload.exp <= nowSec) {
    throw new ServerAuthHttpError(401, 'Sua sessão expirou. Entre novamente.');
  }
  if (typeof payload.iat !== 'number' || payload.iat > nowSec + 300) {
    throw new ServerAuthHttpError(401, 'Token com horário inválido.');
  }

  const fetchFn = options?.fetchImpl ?? fetch;
  let certs = await getGooglePublicCerts(fetchFn, nowMs, false);
  let pem = certs[header.kid];
  if (!pem) {
    certs = await getGooglePublicCerts(fetchFn, nowMs, true);
    pem = certs[header.kid];
  }
  if (!pem) {
    throw new ServerAuthHttpError(401, 'Chave pública do token não encontrada.');
  }

  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${parts[0]}.${parts[1]}`);
  verifier.end();
  const signatureOk = verifier.verify(pem, base64UrlToBuffer(parts[2]));
  if (!signatureOk) {
    throw new ServerAuthHttpError(401, 'Assinatura do token de sessão inválida.');
  }

  return {
    uid: payload.sub,
    email: payload.email,
  };
}

export function extractBearerToken(authHeader?: string | string[]): string {
  const raw = Array.isArray(authHeader) ? authHeader[0] : authHeader;
  if (!raw || typeof raw !== 'string') {
    throw new ServerAuthHttpError(401, 'Autenticação obrigatória.');
  }
  const match = raw.match(/^Bearer\s+(.+)$/i);
  if (!match || !match[1].trim()) {
    throw new ServerAuthHttpError(401, 'Cabeçalho Authorization inválido.');
  }
  return match[1].trim();
}

type FirestoreRestValue =
  | { stringValue: string }
  | { integerValue: string }
  | { doubleValue: number }
  | { booleanValue: boolean }
  | { timestampValue: string }
  | { nullValue: null }
  | { mapValue: { fields?: Record<string, FirestoreRestValue> } }
  | { arrayValue: { values?: FirestoreRestValue[] } };

function decodeFirestoreValue(v: FirestoreRestValue | undefined): unknown {
  if (!v) return undefined;
  if ('stringValue' in v) return v.stringValue;
  if ('integerValue' in v) return Number.parseInt(v.integerValue, 10);
  if ('doubleValue' in v) return v.doubleValue;
  if ('booleanValue' in v) return v.booleanValue;
  if ('timestampValue' in v) return new Date(v.timestampValue);
  if ('nullValue' in v) return null;
  if ('mapValue' in v) {
    const out: Record<string, unknown> = {};
    for (const [k, fv] of Object.entries(v.mapValue.fields || {})) {
      out[k] = decodeFirestoreValue(fv);
    }
    return out;
  }
  if ('arrayValue' in v) {
    return (v.arrayValue.values || []).map((item) => decodeFirestoreValue(item));
  }
  return undefined;
}

export function decodeFirestoreDocument(docJson: {
  fields?: Record<string, FirestoreRestValue>;
}): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(docJson.fields || {})) {
    out[k] = decodeFirestoreValue(v);
  }
  return out;
}

export async function getFirestoreDocumentServer(
  docPath: string,
  idToken: string,
  fetchImpl: typeof fetch = fetch
): Promise<Record<string, unknown> | null> {
  const { projectId, databaseId } = getFirebaseServerTarget();
  const cleanPath = docPath.replace(/^\/+/, '');
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    projectId
  )}/databases/${encodeURIComponent(databaseId)}/documents/${cleanPath}`;

  const res = await fetchImpl(url, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${idToken}`,
    },
  });

  if (res.status === 404) return null;
  if (res.status === 401 || res.status === 403) {
    throw new ServerAuthHttpError(403, 'Sem permissão no banco de dados para esta operação.');
  }
  if (!res.ok) {
    throw new ServerAuthHttpError(502, 'Erro ao consultar dados no servidor.');
  }

  const json = (await res.json()) as { fields?: Record<string, FirestoreRestValue> };
  return decodeFirestoreDocument(json);
}

export async function patchFirestoreDocumentFieldsServer(
  docPath: string,
  fields: Record<string, FirestoreRestValue>,
  updateMaskPaths: string[],
  idToken: string,
  fetchImpl: typeof fetch = fetch
): Promise<void> {
  const { projectId, databaseId } = getFirebaseServerTarget();
  const cleanPath = docPath.replace(/^\/+/, '');
  const params = new URLSearchParams();
  for (const p of updateMaskPaths) {
    params.append('updateMask.fieldPaths', p);
  }
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    projectId
  )}/databases/${encodeURIComponent(databaseId)}/documents/${cleanPath}?${params.toString()}`;

  const res = await fetchImpl(url, {
    method: 'PATCH',
    headers: {
      Authorization: `Bearer ${idToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ fields }),
  });

  if (res.status === 401 || res.status === 403) {
    throw new ServerAuthHttpError(403, 'Sem permissão para atualizar contador de segurança.');
  }
  if (!res.ok) {
    throw new ServerAuthHttpError(502, 'Erro ao atualizar estado de segurança no servidor.');
  }
}

export function verifyPinHashNode(pin: string, salt: string, expectedHashHex: string): boolean {
  const cleanHash = expectedHashHex.trim();
  if (!/^\d{4}$/.test(pin) || !salt || !/^[a-f0-9]{64}$/i.test(cleanHash)) return false;
  const derived = crypto.pbkdf2Sync(pin, salt, 100_000, 32, 'sha256');
  const expectedBuf = Buffer.from(cleanHash, 'hex');
  if (derived.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(derived, expectedBuf);
}

export function signApprovalToken(params: {
  comercioId: string;
  solicitacaoId: string;
  donoUid: string;
  clienteId: string;
  valorCompra: number;
  issuedAtMs?: number;
}): string {
  const issuedAtMs = params.issuedAtMs ?? Date.now();
  const message = `${params.comercioId}:${params.solicitacaoId}:${params.donoUid}:${params.clienteId}:${params.valorCompra}:${issuedAtMs}`;
  const hmacHex = crypto.createHmac('sha256', getSigningSecret()).update(message).digest('hex');
  return `${issuedAtMs}.${hmacHex}`;
}

export function verifyApprovalToken(params: {
  token: string;
  comercioId: string;
  solicitacaoId: string;
  donoUid: string;
  clienteId: string;
  valorCompra: number;
}): boolean {
  const parts = params.token.split('.');
  if (parts.length !== 2) return false;
  const [issuedAtRaw, hmacHex] = parts;
  if (!/^\d+$/.test(issuedAtRaw) || !/^[a-f0-9]{64}$/i.test(hmacHex)) return false;

  const message = `${params.comercioId}:${params.solicitacaoId}:${params.donoUid}:${params.clienteId}:${params.valorCompra}:${issuedAtRaw}`;
  const expectedHex = crypto.createHmac('sha256', getSigningSecret()).update(message).digest('hex');
  const actualBuf = Buffer.from(hmacHex.toLowerCase(), 'hex');
  const expectedBuf = Buffer.from(expectedHex.toLowerCase(), 'hex');
  if (actualBuf.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(actualBuf, expectedBuf);
}

export async function validarPinDonoNoServidor(params: {
  idToken: string;
  comercioId: string;
  pin: string;
  solicitacaoId?: string;
  clienteId?: string;
  valorCompra?: number;
  fetchImpl?: typeof fetch;
  nowMs?: number;
}): Promise<{ ok: true; donoUid: string; tokenValidacaoServer?: string }> {
  const fetchImpl = params.fetchImpl ?? fetch;
  const nowMs = params.nowMs ?? Date.now();

  if (!/^\d{4}$/.test(params.pin)) {
    throw new ServerAuthHttpError(400, 'Digite o PIN com exatamente 4 números.');
  }

  const verified = await verifyFirebaseIdToken(params.idToken, {
    fetchImpl,
    nowMs,
  });

  const usuarioDoc = await getFirestoreDocumentServer(
    `usuarios/${verified.uid}`,
    params.idToken,
    fetchImpl
  );
  if (!usuarioDoc || usuarioDoc.ativo !== true || usuarioDoc.comercioId !== params.comercioId) {
    throw new ServerAuthHttpError(403, 'Usuário sem acesso ativo a este comércio.');
  }
  if (usuarioDoc.perfil !== 'dono') {
    throw new ServerAuthHttpError(
      403,
      'Somente o proprietário do comércio pode validar o PIN e autorizar compras acima do limite.'
    );
  }

  const comercioDoc = await getFirestoreDocumentServer(
    `comercios/${params.comercioId}`,
    params.idToken,
    fetchImpl
  );
  if (!comercioDoc) {
    throw new ServerAuthHttpError(404, 'Comércio não encontrado.');
  }
  if (comercioDoc.donoUid !== verified.uid) {
    throw new ServerAuthHttpError(403, 'Apenas o proprietário cadastrado pode autorizar com PIN.');
  }

  const pinHash = String(comercioDoc.pinHash ?? '');
  const pinSalt = String(comercioDoc.pinSalt ?? '');
  if (!pinHash || !pinSalt) {
    throw new ServerAuthHttpError(
      400,
      'O proprietário ainda não configurou o PIN de 4 dígitos em Configurações.'
    );
  }

  const bloqueadoAte =
    comercioDoc.pinBloqueadoAte instanceof Date ? comercioDoc.pinBloqueadoAte.getTime() : 0;
  if (bloqueadoAte > nowMs) {
    throw new ServerAuthHttpError(
      429,
      'PIN temporariamente bloqueado por excesso de tentativas. Aguarde 15 minutos.'
    );
  }

  const rawTentativas = Number(comercioDoc.pinTentativasErradas ?? 0);
  const tentativasAtuais = Number.isFinite(rawTentativas) ? Math.max(0, Math.floor(rawTentativas)) : 0;
  const pinOk = verifyPinHashNode(params.pin, pinSalt, pinHash);

  if (!pinOk) {
    const novasTentativas = Math.min(5, Math.max(0, tentativasAtuais) + 1);
    const novoBloqueioMs = novasTentativas >= 5 ? nowMs + 15 * 60 * 1000 : 0;
    await patchFirestoreDocumentFieldsServer(
      `comercios/${params.comercioId}`,
      {
        pinTentativasErradas: { integerValue: String(novasTentativas) },
        pinBloqueadoAte: { timestampValue: new Date(novoBloqueioMs).toISOString() },
      },
      ['pinTentativasErradas', 'pinBloqueadoAte'],
      params.idToken,
      fetchImpl
    );

    if (novasTentativas >= 5) {
      throw new ServerAuthHttpError(429, 'PIN incorreto 5 vezes. Bloqueado por 15 minutos.');
    }
    throw new ServerAuthHttpError(401, `PIN incorreto (${novasTentativas}/5 tentativas).`);
  }

  if (tentativasAtuais > 0 || bloqueadoAte > 0) {
    await patchFirestoreDocumentFieldsServer(
      `comercios/${params.comercioId}`,
      {
        pinTentativasErradas: { integerValue: '0' },
        pinBloqueadoAte: { timestampValue: new Date(0).toISOString() },
      },
      ['pinTentativasErradas', 'pinBloqueadoAte'],
      params.idToken,
      fetchImpl
    );
  }

  let tokenValidacaoServer: string | undefined;
  if (params.solicitacaoId) {
    const solDoc = await getFirestoreDocumentServer(
      `solicitacoesAutorizacao/${params.solicitacaoId}`,
      params.idToken,
      fetchImpl
    );
    if (!solDoc) {
      throw new ServerAuthHttpError(404, 'Solicitação de autorização não encontrada.');
    }
    if (solDoc.comercioId !== params.comercioId) {
      throw new ServerAuthHttpError(403, 'Solicitação não pertence a este comércio.');
    }
    if (solDoc.status !== 'pendente' || solDoc.usada === true) {
      throw new ServerAuthHttpError(409, 'Esta solicitação já foi decidida ou utilizada.');
    }
    tokenValidacaoServer = signApprovalToken({
      comercioId: params.comercioId,
      solicitacaoId: params.solicitacaoId,
      donoUid: verified.uid,
      clienteId: String(solDoc.clienteId || params.clienteId || ''),
      valorCompra: Number(solDoc.valorCompra || params.valorCompra || 0),
      issuedAtMs: nowMs,
    });
  }

  return {
    ok: true,
    donoUid: verified.uid,
    tokenValidacaoServer,
  };
}

export async function validarAprovacaoCompraNoServidor(params: {
  idToken: string;
  solicitacaoId: string;
  comercioId: string;
  clienteId: string;
  valorCompra: number;
  fetchImpl?: typeof fetch;
  nowMs?: number;
}): Promise<{ ok: true; donoUid: string; solicitacaoId: string }> {
  const fetchImpl = params.fetchImpl ?? fetch;
  const nowMs = params.nowMs ?? Date.now();

  const verified = await verifyFirebaseIdToken(params.idToken, {
    fetchImpl,
    nowMs,
  });

  const usuarioDoc = await getFirestoreDocumentServer(
    `usuarios/${verified.uid}`,
    params.idToken,
    fetchImpl
  );
  if (!usuarioDoc || usuarioDoc.ativo !== true || usuarioDoc.comercioId !== params.comercioId) {
    throw new ServerAuthHttpError(403, 'Usuário sem acesso ativo a este comércio.');
  }

  const [comercioDoc, solDoc] = await Promise.all([
    getFirestoreDocumentServer(`comercios/${params.comercioId}`, params.idToken, fetchImpl),
    getFirestoreDocumentServer(
      `solicitacoesAutorizacao/${params.solicitacaoId}`,
      params.idToken,
      fetchImpl
    ),
  ]);

  if (!comercioDoc) {
    throw new ServerAuthHttpError(404, 'Comércio não encontrado.');
  }
  if (!solDoc) {
    throw new ServerAuthHttpError(404, 'Solicitação de autorização não encontrada.');
  }
  if (solDoc.comercioId !== params.comercioId) {
    throw new ServerAuthHttpError(403, 'Solicitação pertence a outro comércio.');
  }
  if (usuarioDoc.perfil !== 'dono' && solDoc.atendenteUid !== verified.uid) {
    throw new ServerAuthHttpError(
      403,
      'Somente a atendente solicitante ou o proprietário pode concluir esta compra.'
    );
  }
  if (solDoc.status !== 'aprovada' || solDoc.usada === true || Boolean(solDoc.lancamentoId)) {
    throw new ServerAuthHttpError(
      409,
      solDoc.usada === true || solDoc.status === 'concluida'
        ? 'Esta autorização já foi utilizada em uma compra anterior.'
        : 'Esta compra não possui autorização aprovada pelo proprietário.'
    );
  }
  if (solDoc.clienteId !== params.clienteId || Number(solDoc.valorCompra) !== params.valorCompra) {
    throw new ServerAuthHttpError(
      422,
      'Os dados da compra (cliente ou valor) não conferem com a autorização aprovada pelo dono.'
    );
  }

  const donoUid = String(solDoc.donoUid ?? '');
  if (!donoUid || donoUid !== comercioDoc.donoUid) {
    throw new ServerAuthHttpError(403, 'Aprovação não emitida pelo proprietário do comércio.');
  }

  const tokenServer = String(solDoc.tokenValidacaoServer ?? '');
  if (tokenServer.length < 16) {
    throw new ServerAuthHttpError(403, 'Selo de validação do servidor ausente nesta autorização.');
  }

  const enforceStrictHmac = !process.env.VERCEL || Boolean(process.env.PIN_SIGNING_SECRET?.trim());
  if (enforceStrictHmac) {
    const tokenValido = verifyApprovalToken({
      token: tokenServer,
      comercioId: params.comercioId,
      solicitacaoId: params.solicitacaoId,
      donoUid,
      clienteId: params.clienteId,
      valorCompra: params.valorCompra,
    });
    if (!tokenValido) {
      throw new ServerAuthHttpError(403, 'Assinatura da autorização do servidor inválida.');
    }
  }

  return {
    ok: true,
    donoUid,
    solicitacaoId: params.solicitacaoId,
  };
}
