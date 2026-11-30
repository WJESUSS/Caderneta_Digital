import { z } from 'zod';
import {
  extractBearerToken,
  ServerAuthHttpError,
  validarPinDonoNoServidor,
} from '../../src/lib/serverFirebaseAuth.js';

interface VercelReq {
  method?: string;
  body?: unknown;
  headers: Record<string, string | string[] | undefined>;
}

interface VercelRes {
  status: (code: number) => VercelRes;
  json: (body: unknown) => void;
}

const validarPinSchema = z.object({
  comercioId: z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/),
  pin: z.string().regex(/^\d{4}$/),
  solicitacaoId: z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/).optional(),
  clienteId: z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/).optional(),
  valorCompra: z.number().int().positive().max(100_000_000).optional(),
});

export default async function handler(req: VercelReq, res: VercelRes) {
  if (req.method !== 'POST') {
    return res.status(405).json({ ok: false, erro: 'Método não permitido.' });
  }

  let rawBody = req.body;
  if (typeof rawBody === 'string') {
    try {
      rawBody = JSON.parse(rawBody);
    } catch {
      return res.status(400).json({ ok: false, erro: 'JSON inválido.' });
    }
  }

  const parsed = validarPinSchema.safeParse(rawBody);
  if (!parsed.success) {
    return res.status(400).json({ ok: false, erro: 'Dados inválidos. Informe o PIN de 4 dígitos.' });
  }

  try {
    const idToken = extractBearerToken(req.headers.authorization);
    const result = await validarPinDonoNoServidor({
      idToken,
      comercioId: parsed.data.comercioId,
      pin: parsed.data.pin,
      solicitacaoId: parsed.data.solicitacaoId,
      clienteId: parsed.data.clienteId,
      valorCompra: parsed.data.valorCompra,
    });
    return res.status(200).json(result);
  } catch (err) {
    if (err instanceof ServerAuthHttpError) {
      return res.status(err.status).json({ ok: false, erro: err.message });
    }
    console.error('[api/autorizacoes/validar-pin] Erro inesperado:', err);
    return res.status(500).json({ ok: false, erro: 'Erro interno ao validar PIN.' });
  }
}
