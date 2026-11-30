/**
 * One interface over both speech-to-text paths:
 *  - server: record audio here, transcribe via POST /api/stt (Groq or Sarvam);
 *  - browser: Web Speech API in the browser, text only leaves the device.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { Health } from '../../../shared/types';
import { api } from '../lib/api';
import { browserListen, hasBrowserRecognition, stopSpeaking, type RecognitionLang } from '../lib/speech';
import { canRecord, startRecording } from './useRecorder';

export type VoiceMode = 'server' | 'browser' | 'none';
export type VoiceState = 'idle' | 'starting' | 'listening' | 'transcribing';

export function voiceMode(health: Health | null): VoiceMode {
  if (health?.stt && canRecord()) return 'server';
  return hasBrowserRecognition() ? 'browser' : 'none';
}

export function useVoice(options: {
  mode: VoiceMode;
  lang: RecognitionLang;
  onText: (text: string) => void;
  onError: (message: string) => void;
}) {
  const [state, setState] = useState<VoiceState>('idle');
  const [seconds, setSeconds] = useState(0);
  const [level, setLevel] = useState(0);
  const [partial, setPartial] = useState('');
  const session = useRef<{ stop(): void; cancel(): void } | null>(null);
  // Set when stop/cancel arrives while the microphone is still starting up.
  const pending = useRef<'stop' | 'cancel' | null>(null);
  const active = useRef(false);
  const latest = useRef(options);
  latest.current = options;

  useEffect(() => {
    if (state !== 'listening') return;
    const began = Date.now();
    const timer = setInterval(() => setSeconds(Math.floor((Date.now() - began) / 1000)), 250);
    return () => clearInterval(timer);
  }, [state]);

  useEffect(() => () => session.current?.cancel(), []);

  /** `short` is for one-word replies such as "haan": it stops by itself. */
  const start = useCallback(async (short = false) => {
    if (active.current) return;
    active.current = true;
    pending.current = null;
    stopSpeaking();
    setSeconds(0);
    setPartial('');
    setState('starting');
    try {
      const { mode, lang } = latest.current;
      let result: Promise<string>;
      if (mode === 'server') {
        // 29 s keeps within the 30 s limit of short-audio STT APIs.
        const recording = await startRecording({ maxMs: short ? 3500 : 29_000, onLevel: setLevel });
        session.current = recording;
        result = recording.result.then(async (blob) => {
          if (!blob) return '';
          setState('transcribing');
          const form = new FormData();
          form.append('audio', blob, blob.type.includes('mp4') ? 'speech.mp4' : blob.type.includes('ogg') ? 'speech.ogg' : 'speech.webm');
          return (await api<{ transcript: string }>('/stt', { form })).transcript;
        });
      } else {
        const listening = browserListen(lang, { continuous: !short, onPartial: setPartial });
        session.current = listening;
        result = listening.result;
      }
      setState('listening');
      const queued = pending.current as 'stop' | 'cancel' | null;
      if (queued) session.current?.[queued]();
      const text = await result;
      if (pending.current !== 'cancel') {
        if (text) latest.current.onText(text);
        else if (!short) latest.current.onError('I did not hear anything. Please try again.');
      }
    } catch (error) {
      latest.current.onError((error as Error).message);
    } finally {
      session.current = null;
      active.current = false;
      setState('idle');
      setLevel(0);
    }
  }, []);

  const stop = useCallback(() => {
    if (session.current) session.current.stop();
    else if (active.current) pending.current = 'stop';
  }, []);
  const cancel = useCallback(() => {
    pending.current = 'cancel';
    session.current?.cancel();
  }, []);

  return { state, seconds, level, partial, start, stop, cancel };
}
