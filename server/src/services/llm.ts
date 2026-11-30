/** Any OpenAI-compatible chat endpoint (Groq, OpenRouter, Ollama, OpenAI), chosen by env vars. */
import OpenAI from 'openai';
import type { Config } from '../config';
import { systemPrompt, userPrompt, type KnownName } from '../prompts/parse';
import { parseSchema, salvage, type Parsed, type ParsedTransaction } from './parseSchema';
import { ProviderError, toProviderError } from './providerError';

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface LlmClient {
  complete(messages: ChatMessage[]): Promise<string>;
}

export function createLlmClient(config: Config): LlmClient | null {
  if (!config.llm.apiKey) return null;
  const client = new OpenAI({
    apiKey: config.llm.apiKey,
    baseURL: config.llm.baseUrl,
    timeout: config.providerTimeoutMs,
    maxRetries: 0,
  });
  let jsonMode = true;
  return {
    async complete(messages) {
      const request = { model: config.llm.model, messages, temperature: 0 };
      try {
        const response = await client.chat.completions.create(
          jsonMode ? { ...request, response_format: { type: 'json_object' } } : request,
        );
        return response.choices[0]?.message?.content ?? '';
      } catch (error) {
        // Some compatible servers reject JSON mode; Zod validation still guards the output.
        if (jsonMode && error instanceof OpenAI.BadRequestError && /response_format|json/i.test(error.message)) {
          jsonMode = false;
          return this.complete(messages);
        }
        throw toProviderError('AI parser', error);
      }
    },
  };
}

function readJson(text: string): unknown {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end <= start) return undefined;
  try {
    return JSON.parse(text.slice(start, end + 1));
  } catch {
    return undefined;
  }
}

export type ParseOutcome =
  | { ok: true; data: Parsed }
  | { ok: false; partial: ParsedTransaction | null };

/** Validates with Zod; on failure retries once, telling the model what was wrong. */
export async function parseTranscript(
  llm: LlmClient,
  transcript: string,
  customers: KnownName[],
  products: KnownName[],
): Promise<ParseOutcome> {
  const messages: ChatMessage[] = [
    { role: 'system', content: systemPrompt() },
    { role: 'user', content: userPrompt(transcript, customers, products) },
  ];
  let partial: ParsedTransaction | null = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    let reply: string;
    try {
      reply = await llm.complete(messages);
    } catch (error) {
      throw error instanceof ProviderError ? error : toProviderError('AI parser', error);
    }
    const json = readJson(reply);
    const result = parseSchema.safeParse(json);
    if (result.success) return { ok: true, data: result.data };
    partial = salvage(json) ?? partial;
    const reason = json === undefined
      ? 'the reply was not valid JSON'
      : result.error.issues.map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`).join('; ');
    messages.push(
      { role: 'assistant', content: reply },
      { role: 'user', content: `That reply failed validation: ${reason}. Return the corrected JSON object only.` },
    );
  }
  return { ok: false, partial };
}
