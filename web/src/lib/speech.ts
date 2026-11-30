/** Browser speech: Web Speech recognition (fallback STT) and text-to-speech playback. */
import type { Speakable } from '../../../shared/types';
import { api } from './api';

export type RecognitionLang = 'hi-IN' | 'te-IN' | 'en-IN';

interface Recognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

function recognitionClass(): (new () => Recognition) | undefined {
  const w = window as unknown as Record<string, new () => Recognition>;
  return w.SpeechRecognition ?? w.webkitSpeechRecognition;
}

export const hasBrowserRecognition = () => recognitionClass() !== undefined;

export interface ListenSession {
  /** Stop listening and resolve `result` with what was heard. */
  stop(): void;
  cancel(): void;
  result: Promise<string>;
}

export function browserListen(lang: RecognitionLang, options: { continuous: boolean; onPartial?: (t: string) => void }): ListenSession {
  const Class = recognitionClass()!;
  const recognition = new Class();
  recognition.lang = lang;
  recognition.continuous = options.continuous;
  recognition.interimResults = true;
  let heard = '';
  let cancelled = false;
  const result = new Promise<string>((resolve, reject) => {
    let failure: string | null = null;
    recognition.onresult = (e) => {
      heard = Array.from(e.results, (r) => r[0].transcript).join(' ').trim();
      options.onPartial?.(heard);
    };
    recognition.onerror = (e) => {
      if (e.error !== 'no-speech' && e.error !== 'aborted') failure = e.error;
    };
    recognition.onend = () => {
      if (cancelled) resolve('');
      else if (failure && !heard) {
        reject(new Error(failure === 'not-allowed' ? 'Microphone permission was denied.' : 'Browser voice recognition failed. Type the sentence instead.'));
      } else resolve(heard);
    };
  });
  recognition.start();
  return {
    result,
    stop: () => recognition.stop(),
    cancel: () => { cancelled = true; recognition.abort(); },
  };
}

/* ---------------------------------- Text to speech ---------------------------------- */

let voices: SpeechSynthesisVoice[] = [];
let currentAudio: HTMLAudioElement | null = null;

if ('speechSynthesis' in window) {
  const load = () => { voices = window.speechSynthesis.getVoices(); };
  load();
  window.speechSynthesis.addEventListener?.('voiceschanged', load);
}

function findVoice(tag: string): SpeechSynthesisVoice | undefined {
  const matches = voices.filter((v) => v.lang.replace('_', '-').toLowerCase() === tag.toLowerCase());
  // Network voices ("Google हिन्दी") usually sound much better than the compact local ones.
  return matches.find((v) => /google|natural|premium|enhanced/i.test(v.name)) ?? matches[0];
}

export function stopSpeaking(): void {
  currentAudio?.pause();
  currentAudio = null;
  if ('speechSynthesis' in window) window.speechSynthesis.cancel();
}

function browserSpeak(speech: Speakable): Promise<void> {
  if (!('speechSynthesis' in window)) return Promise.resolve();
  const exact = findVoice(`${speech.lang}-IN`);
  // A matching voice reads native script; a fallback voice gets the romanised text.
  const voice = exact ?? findVoice('hi-IN') ?? findVoice('en-IN');
  const utterance = new SpeechSynthesisUtterance(exact ? speech.native : speech.text);
  if (voice) utterance.voice = voice;
  utterance.lang = voice?.lang ?? 'hi-IN';
  utterance.rate = 0.95;
  return new Promise((resolve) => {
    // Some browsers never fire `end`, so there is a length-based safety timeout.
    const timer = setTimeout(resolve, 3000 + speech.text.length * 110);
    utterance.onend = utterance.onerror = () => { clearTimeout(timer); resolve(); };
    window.speechSynthesis.speak(utterance);
  });
}

/** Speaks and resolves when finished (so the mic does not record our own voice). */
export async function speak(speech: Speakable, tts: string): Promise<void> {
  stopSpeaking();
  if (tts === 'sarvam') {
    try {
      const { audio, mime } = await api<{ audio: string; mime: string }>('/tts', { json: { text: speech.native, lang: speech.lang } });
      const player = new Audio(`data:${mime};base64,${audio}`);
      currentAudio = player;
      await player.play();
      await new Promise<void>((resolve) => { player.onended = player.onpause = () => resolve(); });
      return;
    } catch { /* fall back to the browser voice */ }
  }
  await browserSpeak(speech);
}
