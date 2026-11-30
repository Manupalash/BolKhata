/** All configuration comes from environment variables, and every one is optional. */
export interface Config {
  port: number;
  dbPath: string;
  llm: { baseUrl: string; apiKey: string; model: string };
  stt: { provider: 'groq' | 'sarvam' | 'browser'; baseUrl: string; apiKey: string; model: string };
  sarvamApiKey: string;
  ttsProvider: 'browser' | 'sarvam';
  fuzzyThreshold: number;
  providerTimeoutMs: number;
}

const GROQ_URL = 'https://api.groq.com/openai/v1';

export function loadConfig(env: Record<string, string | undefined> = process.env): Config {
  // Empty strings (e.g. "${VAR:-}" in docker-compose) count as unset.
  const get = (key: string, fallback = '') => env[key]?.trim() || fallback;
  const oneOf = <T extends string>(value: string, allowed: readonly T[], fallback: T): T =>
    (allowed as readonly string[]).includes(value) ? (value as T) : fallback;
  const num = (value: string, fallback: number) => {
    const n = Number(value);
    return value !== '' && Number.isFinite(n) ? n : fallback;
  };

  return {
    port: num(get('PORT'), 3000),
    dbPath: get('DB_PATH', './data/bolkhaata.db'),
    llm: {
      baseUrl: get('LLM_BASE_URL', GROQ_URL),
      apiKey: get('LLM_API_KEY'),
      model: get('LLM_MODEL', 'llama-3.3-70b-versatile'),
    },
    stt: {
      provider: oneOf(get('STT_PROVIDER').toLowerCase(), ['groq', 'sarvam', 'browser'], 'groq'),
      baseUrl: get('STT_BASE_URL', GROQ_URL),
      apiKey: get('STT_API_KEY'),
      model: get('STT_MODEL', 'whisper-large-v3'),
    },
    sarvamApiKey: get('SARVAM_API_KEY'),
    ttsProvider: oneOf(get('TTS_PROVIDER').toLowerCase(), ['browser', 'sarvam'], 'browser'),
    fuzzyThreshold: Math.min(1, Math.max(0, num(get('FUZZY_MATCH_THRESHOLD'), 0.75))),
    providerTimeoutMs: 10_000,
  };
}
