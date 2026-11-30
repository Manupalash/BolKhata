/** MediaRecorder capture (webm/opus where supported) with a live level meter. */
import type { ListenSession } from '../lib/speech';

export const canRecord = () => typeof MediaRecorder !== 'undefined' && !!navigator.mediaDevices?.getUserMedia;

const TYPES = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'];

export interface Recording extends Omit<ListenSession, 'result'> {
  result: Promise<Blob | null>;
}

export async function startRecording(options: { maxMs: number; onLevel?: (level: number) => void }): Promise<Recording> {
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  } catch {
    throw new Error('Microphone is not available. Allow mic access, or type the sentence.');
  }
  const mimeType = TYPES.find((t) => MediaRecorder.isTypeSupported(t));
  const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
  const chunks: Blob[] = [];
  let cancelled = false;

  let audio: AudioContext | null = null;
  let frame = 0;
  if (options.onLevel) {
    audio = new AudioContext();
    const analyser = audio.createAnalyser();
    analyser.fftSize = 256;
    audio.createMediaStreamSource(stream).connect(analyser);
    const data = new Uint8Array(analyser.fftSize);
    const tick = () => {
      analyser.getByteTimeDomainData(data);
      const peak = data.reduce((max, v) => Math.max(max, Math.abs(v - 128)), 0) / 128;
      options.onLevel!(Math.min(1, peak * 1.8));
      frame = requestAnimationFrame(tick);
    };
    tick();
  }

  const stop = () => { if (recorder.state !== 'inactive') recorder.stop(); };
  const timeout = setTimeout(stop, options.maxMs);
  const result = new Promise<Blob | null>((resolve) => {
    recorder.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
    recorder.onstop = () => {
      clearTimeout(timeout);
      cancelAnimationFrame(frame);
      void audio?.close();
      stream.getTracks().forEach((t) => t.stop());
      resolve(cancelled || !chunks.length ? null : new Blob(chunks, { type: recorder.mimeType }));
    };
  });
  recorder.start();
  return { result, stop, cancel: () => { cancelled = true; stop(); } };
}
