import type { AudioAssetRecord, TempoDetectionResult } from '../types';
import { detectTempoFromAudio } from './tempoDetector';
import type {
  TempoWorkerErrorResponse,
  TempoWorkerRequest,
  TempoWorkerResponse,
} from './tempoDetector.worker';

let workerSingleton: Worker | null = null;
let workerFailed = false;
let seq = 0;

interface PendingJob {
  assetId: string;
  resolve: (result: TempoDetectionResult) => void;
  reject: (err: Error) => void;
}

const pendingJobs = new Map<string, PendingJob>();

function getWorker(): Worker | null {
  if (workerFailed || typeof Worker === 'undefined') return null;
  if (workerSingleton) return workerSingleton;
  try {
    const w = new Worker(new URL('./tempoDetector.worker.ts', import.meta.url), {
      type: 'module',
    });
    w.onmessage = (ev: MessageEvent<TempoWorkerResponse | TempoWorkerErrorResponse>) => {
      const msg = ev.data;
      const job = pendingJobs.get(msg.requestId);
      if (!job) return;
      pendingJobs.delete(msg.requestId);
      if (msg.ok) {
        job.resolve(msg.result);
      } else {
        job.reject(new Error((msg as TempoWorkerErrorResponse).error || 'Tempo worker error'));
      }
    };
    w.onerror = () => {
      workerFailed = true;
      workerSingleton = null;
      for (const [id, job] of pendingJobs.entries()) {
        pendingJobs.delete(id);
        job.reject(new Error('Tempo detector worker crashed'));
      }
    };
    workerSingleton = w;
    return w;
  } catch {
    workerFailed = true;
    return null;
  }
}

export async function detectTempoInWorker(
  asset: Pick<AudioAssetRecord, 'id' | 'sampleRate' | 'channels'>
): Promise<TempoDetectionResult> {
  const chL = asset.channels?.[0];
  const chR = asset.channels?.[1];
  if (!chL || chL.length === 0) {
    return detectTempoFromAudio(new Float32Array(0), undefined, asset.sampleRate || 44100);
  }

  const worker = getWorker();
  if (!worker) {
    // Graceful non-Worker fallback (e.g. Node SSR/test or restricted webview)
    return detectTempoFromAudio(chL, chR, asset.sampleRate || 44100);
  }

  const requestId = `tempo-${Date.now().toString(36)}-${++seq}`;
  return new Promise<TempoDetectionResult>((resolve) => {
    const chLCopy = new Float32Array(chL);
    const chRCopy = chR && chR.length > 0 ? new Float32Array(chR) : undefined;
    const transfer: Transferable[] = [chLCopy.buffer];
    if (chRCopy) transfer.push(chRCopy.buffer);

    pendingJobs.set(requestId, {
      assetId: asset.id,
      resolve,
      reject: () => {
        resolve(detectTempoFromAudio(chL, chR, asset.sampleRate || 44100));
      },
    });

    const payload: TempoWorkerRequest = {
      requestId,
      assetId: asset.id,
      sampleRate: asset.sampleRate || 44100,
      chL: chLCopy,
      chR: chRCopy,
    };

    try {
      worker.postMessage(payload, transfer);
    } catch {
      pendingJobs.delete(requestId);
      resolve(detectTempoFromAudio(chL, chR, asset.sampleRate || 44100));
    }
  });
}
