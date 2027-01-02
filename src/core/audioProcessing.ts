/**
 * Shared decoder context for imported audio assets.
 *
 * Reusing one AudioContext avoids creating and closing a native audio context
 * for every imported file. This is especially helpful when users import
 * several WAV/MP3 files in one session on mobile browsers/WebView.
 */
let sharedDecodeContext: AudioContext | null = null;

function getDecodeContext(): AudioContext {
  const AudioCtx =
    typeof window !== 'undefined'
      ? window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
      : undefined;

  if (!AudioCtx) {
    throw new Error('Web Audio API is unavailable in this environment.');
  }

  // Recreate the decoder only if the browser or host has closed it.
  if (!sharedDecodeContext || sharedDecodeContext.state === 'closed') {
    sharedDecodeContext = new AudioCtx();
  }

  return sharedDecodeContext;
}

export async function decodeAudioBlob(blob: Blob): Promise<AudioBuffer> {
  if (!(blob instanceof Blob)) {
    throw new TypeError('decodeAudioBlob expects a Blob or File.');
  }

  const ctx = getDecodeContext();
  const arrayBuffer = await blob.arrayBuffer();

  // Each call receives a fresh ArrayBuffer, safe for concurrent imports.
  return await ctx.decodeAudioData(arrayBuffer);
}
