import { createContext, useContext } from 'react';
import type { CommitResponse, DraftInput, Draft, Health, QueryResult, Shop, Staff } from '../../shared/types';
import type { RecognitionLang } from './lib/speech';

/** Everything about a draft that is not its content. */
export interface FlowMeta {
  source: 'voice' | 'manual';
  transcript: string | null;
  /** True when the sentence came from the mic, so the app may listen for "haan". */
  spoken?: boolean;
  /** Set when editing an existing entry: it is reversed in the same transaction. */
  replaces: number | null;
}

export type Flow =
  | { kind: 'idle' }
  | { kind: 'busy'; label: string }
  | { kind: 'type'; initial: string }
  | { kind: 'error'; message: string; transcript: string | null }
  | { kind: 'manual'; initial: DraftInput | null; meta: FlowMeta; message?: string }
  | { kind: 'confirm'; draft: Draft; input: DraftInput; meta: FlowMeta; key: string }
  | { kind: 'query'; result: QueryResult }
  | { kind: 'done'; response: CommitResponse; aliases: AliasOffer[] };

export interface AliasOffer {
  entity_type: 'customer' | 'product';
  entity_id: number;
  alias: string;
  name: string;
}

export interface AppState {
  health: Health | null;
  staff: Staff;
  shop: Shop;
  /** Bumped after every write so screens re-fetch. */
  version: number;
  refresh(): void;
  setShop(shop: Shop): void;
  logout(): void;
  voiceLang: RecognitionLang;
  setVoiceLang(lang: RecognitionLang): void;
  flow: Flow;
  setFlow(flow: Flow): void;
  /** Sends a sentence (spoken or typed) to the parser. */
  submitSentence(text: string, spoken: boolean): Promise<void>;
  /** Prices a draft on the server and opens the confirm sheet. */
  review(input: DraftInput, meta: FlowMeta): Promise<void>;
  manual(initial?: DraftInput | null, replaces?: number | null, message?: string): void;
  showUndo(response: CommitResponse): void;
}

export const AppContext = createContext<AppState | null>(null);
export const useApp = () => useContext(AppContext)!;
