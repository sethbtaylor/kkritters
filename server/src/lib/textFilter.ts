// Kid-safety check for anything one player writes to another (mail now, chat later).
// Rules live in data/social.json. Matching is on whole words, so "class" or "hello" are fine.
import type { SocialConfig } from '@kk/shared';

// Common letter swaps used to sneak words past filters ("5h1t" -> "shit").
const LOOKALIKES: Record<string, string> = { '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', '7': 't', '@': 'a', $: 's', '!': 'i' };

function normalize(text: string) {
  return text
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[013457@$!]/g, (ch) => LOOKALIKES[ch] ?? ch);
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const LINK = /\b(?:https?:\/\/|www\.)\S+|\b[a-z0-9-]+\.(?:com|net|org|io|gg|co|me|tv|ly|app|xyz|info|us|uk|ca)\b/i;
const EMAIL = /[^\s@]+@[^\s@]+\.[^\s@]+/;
const PHONE = /(?:\d[\s().-]*){7,}/;

/** Returns a friendly reason the text isn't allowed, or null if it's fine. */
/** What the text is called in the reasons, e.g. { many: "notes", one: "note" }. */
export interface TextKind {
  many: string;
  one: string;
}

const NOTES: TextKind = { many: 'notes', one: 'note' };

export function findTextProblem(text: string, rules: SocialConfig, kind: TextKind = NOTES): string | null {
  if (rules.blockEmails && EMAIL.test(text)) return `For everyone's safety, ${kind.many} can't include email addresses.`;
  if (rules.blockLinks && LINK.test(text)) return `For everyone's safety, ${kind.many} can't include links.`;
  if (rules.blockPhoneNumbers && PHONE.test(text)) return `For everyone's safety, ${kind.many} can't include phone numbers.`;

  const clean = normalize(text);
  for (const word of rules.blockedWords) {
    const pattern = escape(normalize(word)).replace(/\s+/g, '\\s+');
    if (new RegExp(`\\b${pattern}(?:s|es|ed|ing|er|ers|y)?\\b`, 'i').test(clean)) {
      return `Let's keep it kind! That ${kind.one} has a word that isn't allowed.`;
    }
  }
  return null;
}
