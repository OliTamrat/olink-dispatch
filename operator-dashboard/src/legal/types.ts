/** One run of Legal's text; `b` marks the words Legal set in bold. */
export type LegalRun = { t: string; b: boolean }

/** A block of a legal page, generated from Legal's approved draft. */
export type LegalBlock =
  | { k: 'eyebrow' | 'title' | 'updated' | 'h2' | 'h3'; t: string }
  | { k: 'p'; r: LegalRun[] }
  | { k: 'ul'; items: LegalRun[][] }
  | { k: 'table'; head: string[]; rows: string[][] }
  | { k: 'facts'; rows: string[][] }

/**
 * The version of the Terms and Privacy Policy now published. Sign-up records
 * it when someone agrees, so a later change can tell who agreed to what.
 */
export const LEGAL_VERSION = '2026-12-16'
