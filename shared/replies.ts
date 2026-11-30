/** Classifies a short spoken reply to the read-back. Deliberately strict about "yes". */
export type Reply = 'yes' | 'no' | 'edit' | 'correction' | 'unclear';

const words = (s: string) => new Set(s.split(' '));
const YES = words('haan haa ha han hanji yes yeah ok okay theek thik sahi avunu sare sari confirm correct हाँ हां हा ठीक सही అవును సరే హా కరెక్ట్');
const NO = words('nahi nahin nahee no nope cancel vaddu vaddhu kaadu kadu mat नहीं नही कैंसल కాదు వద్దు');
const EDIT = words('edit change badlo marchu बदलो మార్చు');
const FILLER = words('ji hai h bhai sir anna garu please karo kar do dena de it andi add karun cheyyi cheyandi rakho है जी करो कर दो అండి చేయి');

export function classifyReply(text: string): Reply {
  const tokens = text.toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim().split(' ').filter(Boolean);
  if (!tokens.length) return 'unclear';
  const has = (set: Set<string>) => tokens.some((t) => set.has(t));
  const only = (set: Set<string>) => has(set) && tokens.every((t) => set.has(t) || FILLER.has(t));
  if (only(EDIT)) return 'edit';
  if (only(NO)) return 'no';
  if (only(YES)) return 'yes';
  // "nahi, 12 piece" is a spoken correction, not a cancel.
  if (NO.has(tokens[0]) && tokens.length > 1) return 'correction';
  return 'unclear';
}
