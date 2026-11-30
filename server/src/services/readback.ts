/**
 * Short spoken templates (no LLM). Each sentence has a romanized form, shown on screen
 * and used by fallback voices, and a native-script form for a matching te-IN/hi-IN voice.
 */
import { formatPaise } from '../../../shared/money';
import type { Draft, Lang, Speakable, SpokenLang } from '../../../shared/types';

export const readLang = (language: SpokenLang): Lang => (language === 'mixed' ? 'hi' : language);

type Script = 'roman' | 'native';

const WORDS: Record<Lang, Record<Script, { thousand: string; lakh: string; rupees: string }>> = {
  hi: {
    roman: { thousand: 'hazaar', lakh: 'lakh', rupees: 'rupaye' },
    native: { thousand: 'हज़ार', lakh: 'लाख', rupees: 'रुपये' },
  },
  te: {
    roman: { thousand: 'velu', lakh: 'lakshalu', rupees: 'rupayalu' },
    native: { thousand: 'వేలు', lakh: 'లక్షలు', rupees: 'రూపాయలు' },
  },
  en: {
    roman: { thousand: 'thousand', lakh: 'lakh', rupees: 'rupees' },
    native: { thousand: 'thousand', lakh: 'lakh', rupees: 'rupees' },
  },
};

/** 1800000 paise -> "18 hazaar"; 12450000 -> "1 lakh 24 hazaar 500". */
export function spokenAmount(paise: number, lang: Lang, script: Script = 'roman'): string {
  const w = WORDS[lang][script];
  const sign = paise < 0 ? '-' : '';
  let rupees = Math.abs(paise) / 100;
  if (rupees < 1000) return `${sign}${rupees} ${w.rupees}`;
  const parts: string[] = [];
  const lakhs = Math.floor(rupees / 100000);
  rupees %= 100000;
  const thousands = Math.floor(rupees / 1000);
  rupees = Math.round((rupees % 1000) * 100) / 100;
  if (lakhs) parts.push(`${lakhs} ${w.lakh}`);
  if (thousands) parts.push(`${thousands} ${w.thousand}`);
  if (rupees) parts.push(`${rupees}`);
  return sign + parts.join(' ');
}

export function speakable(lang: Lang, build: (money: (p: number) => string, script: Script) => string): Speakable {
  return {
    lang,
    text: build((p) => spokenAmount(p, lang, 'roman'), 'roman'),
    native: build((p) => spokenAmount(p, lang, 'native'), 'native'),
  };
}

type DraftView = Pick<Draft, 'type' | 'language' | 'customer' | 'items' | 'total_paise' | 'paid_paise' | 'pending_paise'>;

export function draftReadback(d: DraftView): Speakable {
  const lang = readLang(d.language);
  return speakable(lang, (money, script) => {
    const t = <T,>(roman: T, native: T) => (script === 'roman' ? roman : native);
    const who = d.customer?.name ?? '';
    const rate = t('rate', lang === 'hi' ? 'रेट' : lang === 'te' ? 'రేట్' : 'rate');
    const items = d.items
      .map((i) => `${i.qty} ${i.unit} ${i.product.name}, ${i.rate_paise / 100} ${rate}`)
      .join(', ');
    const total = money(d.total_paise);
    const paid = money(d.paid_paise);
    const pending = money(d.pending_paise);
    const allPaid = d.pending_paise === 0;
    const nonePaid = d.paid_paise === 0;

    if (lang === 'hi') {
      const ok = t('Theek hai?', 'ठीक है?');
      if (d.type === 'payment') return t(`${who} ne ${paid} diya. ${ok}`, `${who} ने ${paid} दिया। ${ok}`);
      if (d.type === 'purchase') return t(`${items} ki kharid, total ${total}. ${ok}`, `${items} की ख़रीद, टोटल ${total}। ${ok}`);
      if (d.type === 'return') {
        const refund = nonePaid
          ? t(`${pending} khaate se kam`, `${pending} खाते से कम`)
          : t(`${paid} wapas diya`, `${paid} वापस दिया`);
        return t(`${who} se ${items} wapas, total ${total}, ${refund}. ${ok}`, `${who} से ${items} वापस, टोटल ${total}, ${refund}। ${ok}`);
      }
      const money_ = allPaid
        ? t('poora cash', 'पूरा कैश')
        : nonePaid
          ? t(`poora ${pending} udhaar`, `पूरा ${pending} उधार`)
          : t(`${paid} diya, ${pending} baaki`, `${paid} दिया, ${pending} बाकी`);
      const to = who ? t(`${who} ko `, `${who} को `) : '';
      return `${to}${items}, ${t('total', 'टोटल')} ${total}, ${money_}. ${ok}`;
    }

    if (lang === 'te') {
      const ok = t('Sare na?', 'సరేనా?');
      if (d.type === 'payment') return t(`${who} ${paid} icharu. ${ok}`, `${who} ${paid} ఇచ్చారు. ${ok}`);
      if (d.type === 'purchase') return t(`${items} konnamu, total ${total}. ${ok}`, `${items} కొన్నాము, మొత్తం ${total}. ${ok}`);
      if (d.type === 'return') {
        const refund = nonePaid
          ? t(`khata lo ${pending} taggindi`, `ఖాతాలో ${pending} తగ్గింది`)
          : t(`${paid} tirigi icham`, `${paid} తిరిగి ఇచ్చాం`);
        return t(`${who} ${items} return chesaru, total ${total}, ${refund}. ${ok}`, `${who} ${items} తిరిగి ఇచ్చారు, మొత్తం ${total}, ${refund}. ${ok}`);
      }
      const money_ = allPaid
        ? t('motham cash', 'మొత్తం క్యాష్')
        : nonePaid
          ? t(`motham ${pending} appu`, `మొత్తం ${pending} అప్పు`)
          : t(`${paid} icharu, ${pending} baaki`, `${paid} ఇచ్చారు, ${pending} బాకీ`);
      const to = who ? t(`${who} ki `, `${who} కి `) : '';
      return `${to}${items}, ${t('total', 'మొత్తం')} ${total}, ${money_}. ${ok}`;
    }

    const ok = 'Is that right?';
    if (d.type === 'payment') return `${who} paid ${paid}. ${ok}`;
    if (d.type === 'purchase') return `Bought ${items}, total ${total}. ${ok}`;
    if (d.type === 'return') {
      const refund = nonePaid ? `${pending} off their balance` : `${paid} refunded`;
      return `Return from ${who}: ${items}, total ${total}, ${refund}. ${ok}`;
    }
    const money_ = allPaid ? 'fully paid' : nonePaid ? `${pending} on credit` : `${paid} paid, ${pending} pending`;
    return `Sale${who ? ` to ${who}` : ''}: ${items}, total ${total}, ${money_}. ${ok}`;
  });
}

/** "Ramesh Kumar ya Ramesh Reddy?" */
export function whichQuestion(names: string[], language: SpokenLang): Speakable {
  const lang = readLang(language);
  return speakable(lang, (_, script) => {
    if (lang === 'te') return `${names.join(script === 'roman' ? ' aa, ' : ' ఆ, ')}${script === 'roman' ? ' aa?' : ' ఆ?'}`;
    const or = lang === 'en' ? ' or ' : script === 'roman' ? ' ya ' : ' या ';
    return `${names.join(or)}?`;
  });
}

/** "Suresh naya customer hai. Add karun?" Unknown names are never created silently. */
export function newRecordQuestion(name: string, kind: 'customer' | 'product', language: SpokenLang): Speakable {
  const lang = readLang(language);
  return speakable(lang, (_, script) => {
    if (lang === 'hi') {
      return script === 'roman' ? `${name} naya ${kind} hai. Add karun?` : `${name} नया ${kind} है। ऐड करूँ?`;
    }
    if (lang === 'te') {
      return script === 'roman' ? `${name} kotha ${kind}. Add cheyyana?` : `${name} కొత్త ${kind}. యాడ్ చేయనా?`;
    }
    return `${name} is a new ${kind}. Shall I add it?`;
  });
}

/** Used in warnings, where exact rupee formatting matters more than speech. */
export const rupees = formatPaise;
