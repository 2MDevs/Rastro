import express, { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { h, clientIp } from '../http';
import { parseOsmAnd } from '../ingest/osmand';
import { ingestExternalPositions } from '../ingest/externalTrackers';

/**
 * Recebimento de GPS de aplicativos e rastreadores externos (sem login: o aparelho é reconhecido
 * pelo identificador cadastrado, guardado só como hash).
 *
 *  - /api/gps/osmand  Traccar Client (iPhone e Android) e outros apps com protocolo OsmAnd
 *
 * Para acrescentar outro protocolo (ex.: OwnTracks por HTTP), crie o conversor em server/ingest/
 * e uma rota aqui que chame ingestExternalPositions(). Rastreadores por TCP (GT06) rodam como
 * serviço próprio e usam a mesma função.
 */
export const gpsIngestRouter = Router();

// Um celular manda no máximo algumas posições por minuto; o limite só barra abuso
gpsIngestRouter.use(rateLimit({
  windowMs: 60_000, limit: Number(process.env.GPS_INGEST_RATE_LIMIT || 600), standardHeaders: true, legacyHeaders: false,
  message: { error: 'Muitos envios seguidos deste endereço.' },
}));
gpsIngestRouter.use(express.urlencoded({ extended: false, limit: '256kb' }));

gpsIngestRouter.all('/osmand', h(async (req, res) => {
  if (req.method !== 'GET' && req.method !== 'POST') return res.status(405).send('Método não permitido');
  const report = parseOsmAnd(req.query as Record<string, unknown>, req.body);
  if (!report.deviceId) return res.status(400).send('Identificador do aparelho (id) não informado');
  const r = await ingestExternalPositions('TRACCAR_CLIENT', report.deviceId, report.positions, clientIp(req));
  // O app guarda e reenvia o que não recebeu "200": aparelho desconhecido ou bloqueado recebe erro
  // para a pessoa perceber; posição fora de percurso recebe 200 (é descartada de propósito).
  if (r.status === 'UNKNOWN_DEVICE') return res.status(404).send('Aparelho não cadastrado no RASTRO. Confira o identificador.');
  if (r.status === 'BLOCKED') return res.status(403).send('Aparelho bloqueado no RASTRO.');
  return res.status(200).json({ ok: true, received: r.received, accepted: r.accepted, ignored: r.ignored, duplicates: r.duplicates, rejected: r.rejected });
}));
