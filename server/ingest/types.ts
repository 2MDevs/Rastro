import type { IncomingPoint } from '../services/pointIngest';

/**
 * Formato comum das posições que chegam de aplicativos e rastreadores externos.
 * Cada protocolo (OsmAnd/Traccar Client hoje; OwnTracks e GT06 no futuro) só precisa converter
 * a sua mensagem para este formato e chamar ingestExternalPositions() (externalTrackers.ts).
 */
export interface ExternalPosition extends IncomingPoint {
  valid: boolean;             // false: o próprio aparelho marcou a posição como inválida (ou simulada)
  battery?: number | null;    // 0 a 100
  charging?: boolean | null;
}

export interface ExternalReport {
  deviceId: string | null;    // identificador configurado no app ou IMEI do rastreador
  positions: ExternalPosition[];
}

/** Tipos de aparelho que enviam por conta própria (sem login) e são reconhecidos pelo identificador */
export type ExternalTrackerKind = 'TRACCAR_CLIENT' | 'GPS_DEVICE';
