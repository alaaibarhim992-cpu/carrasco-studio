import { detectTempoFromAudio } from './tempoDetector';
import type { TempoDetectionResult } from '../types';

export interface TempoWorkerRequest {
  requestId: string;
  assetId: string;
  sampleRate: number;
  chL: Float32Array;
  chR?: Float32Array;
}

export interface TempoWorkerResponse {
  requestId: string;
  assetId: string;
  ok: true;
  result: TempoDetectionResult;
}

export interface TempoWorkerErrorResponse {
  requestId: string;
  assetId: string;
  ok: false;
  error: string;
}

const ctx = self as unknown as {
  onmessage: ((ev: MessageEvent<TempoWorkerRequest>) => void) | null;
  postMessage: (msg: TempoWorkerResponse | TempoWorkerErrorResponse) => void;
};

ctx.onmessage = (ev: MessageEvent<TempoWorkerRequest>) => {
  const { requestId, assetId, sampleRate, chL, chR } = ev.data;
  try {
    const result = detectTempoFromAudio(chL, chR, sampleRate);
    ctx.postMessage({ requestId, assetId, ok: true, result });
  } catch (err) {
    ctx.postMessage({
      requestId,
      assetId,
      ok: false,
      error: err instanceof Error ? err.message : 'Tempo detection failed in worker',
    });
  }
};
