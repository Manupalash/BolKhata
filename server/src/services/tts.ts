/** Server-side text-to-speech. With no provider, the browser's speechSynthesis is used. */
import type { Config } from '../config';
import type { Lang } from '../../../shared/types';
import { toProviderError } from './providerError';

export interface TtsProvider {
  name: 'sarvam';
  synthesize(text: string, lang: Lang): Promise<{ audio: string; mime: string }>;
}

export function createTtsProvider(config: Config): TtsProvider | null {
  if (config.ttsProvider !== 'sarvam' || !config.sarvamApiKey) return null;
  return {
    name: 'sarvam',
    async synthesize(text, lang) {
      try {
        const response = await fetch('https://api.sarvam.ai/text-to-speech', {
          method: 'POST',
          headers: { 'api-subscription-key': config.sarvamApiKey, 'content-type': 'application/json' },
          body: JSON.stringify({ text, language_code: `${lang}-IN`, model: 'bulbul:v3' }),
          signal: AbortSignal.timeout(config.providerTimeoutMs),
        });
        if (!response.ok) throw Object.assign(new Error('Sarvam TTS error'), { status: response.status });
        const body = (await response.json()) as { audios: string[] };
        return { audio: body.audios[0], mime: 'audio/wav' };
      } catch (error) {
        throw toProviderError('text-to-speech service', error);
      }
    },
  };
}
