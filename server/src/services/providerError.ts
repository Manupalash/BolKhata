/** A failure in an external AI provider. The message is safe to show (it never contains keys). */
export class ProviderError extends Error {
  constructor(message: string) {
    super(message);
  }
}

export function toProviderError(what: string, error: unknown): ProviderError {
  const e = error as { name?: string; status?: number; message?: string };
  const timedOut = /timeout|timed out|abort/i.test(`${e.name} ${e.message}`);
  const reason = timedOut ? 'did not respond within 10 seconds'
    : e.status === 401 || e.status === 403 ? 'rejected the API key'
    : e.status === 429 ? 'is rate limiting us'
    : e.status ? `returned an error (${e.status})`
    : 'could not be reached';
  // Log only the status and class: provider messages can echo parts of a key.
  console.error(`[provider] ${what} failed: status=${e.status ?? '-'} type=${e.name ?? 'Error'}`);
  return new ProviderError(`The ${what} ${reason}. Try again, or enter it manually.`);
}
