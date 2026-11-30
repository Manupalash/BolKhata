import { distance } from './strings';
import type { EntityRef, MatchCandidate } from '../../../shared/types';

export interface MatchRecord {
  id: number;
  name: string;
  aliases: string[];
}

/** Two scores closer than this are "too close to call" and trigger a follow-up question. */
const CLOSE_MARGIN = 0.05;
const HONORIFICS = new Set([
  'anna', 'garu', 'gaaru', 'bhai', 'bhaiya', 'bhaiyya', 'ji', 'jee', 'sir', 'saab', 'sahab',
  'amma', 'akka', 'madam', 'gari', 'గారు', 'గారికి', 'అన్న', 'అమ్మ', 'भाई', 'जी', 'अन्ना', 'सर',
]);

export function normalize(text: string): string {
  return text.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim();
}

/** "Venkat garu" -> "venkat". Never strips a name down to nothing. */
export function stripHonorifics(text: string): string {
  const tokens = normalize(text).split(' ');
  const kept = tokens.filter((t) => !HONORIFICS.has(t));
  return (kept.length ? kept : tokens).join(' ');
}

export function jaroWinkler(a: string, b: string): number {
  if (a === b) return 1;
  if (!a.length || !b.length) return 0;
  const window = Math.max(0, Math.floor(Math.max(a.length, b.length) / 2) - 1);
  const aHit = new Array<boolean>(a.length).fill(false);
  const bHit = new Array<boolean>(b.length).fill(false);
  let matches = 0;
  for (let i = 0; i < a.length; i++) {
    for (let j = Math.max(0, i - window); j < Math.min(b.length, i + window + 1); j++) {
      if (!bHit[j] && a[i] === b[j]) {
        aHit[i] = bHit[j] = true;
        matches++;
        break;
      }
    }
  }
  if (!matches) return 0;
  let transpositions = 0;
  for (let i = 0, j = 0; i < a.length; i++) {
    if (!aHit[i]) continue;
    while (!bHit[j]) j++;
    if (a[i] !== b[j]) transpositions++;
    j++;
  }
  const jaro = (matches / a.length + matches / b.length + (matches - transpositions / 2) / matches) / 3;
  let prefix = 0;
  while (prefix < 4 && a[prefix] !== undefined && a[prefix] === b[prefix]) prefix++;
  return jaro + prefix * 0.1 * (1 - jaro);
}

/**
 * Jaro-Winkler alone is too generous for Indian names ("Suresh" vs "Ramesh" = 0.78),
 * so it is averaged with normalised edit distance.
 */
export function similarity(a: string, b: string): number {
  const lev = 1 - distance(a, b) / Math.max(a.length, b.length, 1);
  return (jaroWinkler(a, b) + lev) / 2;
}

/** Scores an honorific-stripped query against an honorific-stripped candidate. */
function scoreStripped(query: string, candidate: string): number {
  if (query === candidate) return 1;
  if (query.replace(/ /g, '') === candidate.replace(/ /g, '')) return 0.97;
  const q = query.split(' ');
  const c = candidate.split(' ');
  // "ramesh" is a partial name of both "ramesh kumar" and "ramesh reddy".
  if (q.every((t) => c.includes(t))) return 0.9;
  const best = q.map((t) => Math.max(...c.map((u) => similarity(t, u))));
  if (best.every((s) => s >= 0.8)) return 0.88 * (best.reduce((a, b) => a + b, 0) / best.length);
  const whole = similarity(query, candidate);
  // A shared first word must not carry a different surname ("Ramesh Gupta" is not "Ramesh Kumar").
  return q.length > 1 ? Math.min(whole, Math.min(...best) + 0.1) : whole;
}

function scoreRecord(texts: string[], record: MatchRecord): number {
  let top = 0;
  for (const candidate of [record.name, ...record.aliases]) {
    const raw = normalize(candidate);
    const stripped = stripHonorifics(candidate);
    for (const text of texts) {
      if (normalize(text) === raw) return 1; // exact name or nickname, honorific included
      let score = scoreStripped(stripHonorifics(text), stripped);
      // "Ramesh anna" minus "anna" is just "ramesh": only a partial hit, not an exact one.
      if (stripped !== raw) score = Math.min(score, 0.9);
      top = Math.max(top, score);
    }
  }
  return top;
}

export function rank(texts: string[], records: MatchRecord[]): MatchCandidate[] {
  const usable = texts.filter((t) => normalize(t));
  return records
    .map((r) => ({ id: r.id, name: r.name, score: Math.round(scoreRecord(usable, r) * 1000) / 1000 }))
    .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
}

/** matched = one clear winner; ambiguous = ask which; unknown = ask before creating. */
export function resolveName(
  spoken: string,
  normalized: string,
  records: MatchRecord[],
  threshold: number,
): EntityRef {
  const ranked = rank([spoken, normalized], records);
  const above = ranked.filter((c) => c.score >= threshold);
  const base = { spoken: spoken || normalized, candidates: [] as MatchCandidate[], suggestions: ranked.slice(0, 3) };
  if (!above.length) {
    return { ...base, status: 'unknown', name: titleCase(stripHonorifics(normalized || spoken)) };
  }
  const close = above.filter((c) => above[0].score - c.score < CLOSE_MARGIN);
  if (close.length > 1) {
    return { ...base, status: 'ambiguous', name: normalized || spoken, candidates: close.slice(0, 4) };
  }
  return { ...base, status: 'matched', id: above[0].id, name: above[0].name };
}

/**
 * The nickname worth saving after a successful match, if any. Never offers a partial
 * name such as "Ramesh": saving it would silently settle future ambiguity.
 */
export function aliasOffer(spoken: string, id: number, records: MatchRecord[]): string | undefined {
  const term = stripHonorifics(spoken);
  if (term.length < 2 || !records.some((r) => r.id === id)) return undefined;
  const tokens = term.split(' ');
  const known = records.some((r) =>
    [r.name, ...r.aliases].some((s) => {
      const words = normalize(s).split(' ');
      return normalize(s) === normalize(spoken) || tokens.every((t) => words.includes(t));
    }),
  );
  return known ? undefined : titleCase(term);
}

export function titleCase(text: string): string {
  return text.replace(/(^|\s)(\p{Ll})/gu, (_, space: string, ch: string) => space + ch.toUpperCase());
}
