/** Speech-to-text providers behind one interface; swap with STT_PROVIDER. */
import OpenAI, { toFile } from 'openai';
import type { Config } from '../config';
import { toProviderError } from './providerError';

export interface SttProvider {
  name: 'groq' | 'sarvam';
  /** `hints` are known names, to help the recogniser spell them. */
  transcribe(audio: Blob, filename: string, hints: string[]): Promise<string>;
}

function groqStt(config: Config): SttProvider {
  const client = new OpenAI({
    apiKey: config.stt.apiKey,
    baseURL: config.stt.baseUrl,
    timeout: config.providerTimeoutMs,
    maxRetries: 0,
  });
  return {
    name: 'groq',
    async transcribe(audio, filename, hints) {
      try {
        // No `language` is set: the speech is code-mixed.
        const result = await client.audio.transcriptions.create({
          file: await toFile(audio, filename, { type: audio.type }),
          model: config.stt.model,
          prompt: `Shop ledger in Telugu, Hindi and English, in roman script. Names: ${hints.join(', ')}`.slice(0, 800),
          temperature: 0,
        });
        return result.text.trim();
      } catch (error) {
        throw toProviderError('speech-to-text service', error);
      }
    },
  };
}

function sarvamStt(config: Config): SttProvider {
  return {
    name: 'sarvam',
    async transcribe(audio, filename) {
      const form = new FormData();
      // Sarvam rejects MIME parameters such as ";codecs=opus".
      form.append('file', new Blob([audio], { type: audio.type.split(';')[0] || 'audio/webm' }), filename);
      form.append('model', 'saaras:v4');
      form.append('mode', 'translit');
      form.append('language_code', 'unknown');
      try {
        const response = await fetch('https://api.sarvam.ai/speech-to-text', {
          method: 'POST',
          headers: { 'api-subscription-key': config.sarvamApiKey },
          body: form,
          signal: AbortSignal.timeout(config.providerTimeoutMs),
        });
        if (!response.ok) throw Object.assign(new Error('Sarvam STT error'), { status: response.status });
        return ((await response.json()) as { transcript: string }).transcript.trim();
      } catch (error) {
        throw toProviderError('speech-to-text service', error);
      }
    },
  };
}

/** null means the browser does the transcription (or the user types). */
export function createSttProvider(config: Config): SttProvider | null {
  if (config.stt.provider === 'groq' && config.stt.apiKey) return groqStt(config);
  if (config.stt.provider === 'sarvam' && config.sarvamApiKey) return sarvamStt(config);
  return null;
}
