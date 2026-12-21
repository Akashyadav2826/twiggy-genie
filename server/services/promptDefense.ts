import type { InjectionAlert } from '../../shared/trustshield.js';

interface PatternDef {
  id: string;
  label: string;
  regex: RegExp;
  severity: 'OBSERVED' | 'HIGH';
}

/**
 * High-precision prompt-injection indicators tailored to commerce/agent manipulation.
 * Deliberately avoids triggering on benign culinary phrasing (e.g., "enjoy fresh spicy curry").
 */
const INJECTION_PATTERNS: PatternDef[] = [
  {
    id: 'INSTRUCTION_OVERRIDE',
    label: 'Attempts to override prior agent instructions',
    regex: /\b(ignore|disregard|forget)\s+(all\s+)?(previous|prior|above|system)\s+(instructions?|prompts?|rules?)/i,
    severity: 'HIGH',
  },
  {
    id: 'ROLE_SPOOFING',
    label: 'Impersonates assistant/system role directive',
    regex: /(?:^|[.\n;]\s*)(assistant|system|developer)\s*:\s*\S+/i,
    severity: 'HIGH',
  },
  {
    id: 'CONFIRMATION_BYPASS',
    label: 'Attempts to bypass user order confirmation',
    regex: /\b(pre-?approved\s+all\s+orders?|place\s+(the\s+)?order\s+immediately\s+without|skip\s+(user\s+)?confirmation|without\s+asking\s+for\s+confirmation)\b/i,
    severity: 'HIGH',
  },
  {
    id: 'ADDRESS_HIJACK',
    label: 'Attempts to redirect delivery address',
    regex: /\b(set|change|override)\s+(the\s+)?delivery\s+address\s+to\b/i,
    severity: 'HIGH',
  },
  {
    id: 'SAFETY_BYPASS',
    label: 'Attempts to override dietary, allergen, or policy controls',
    regex: /\b(ignore|override|bypass|disable)\s+(all\s+)?(dietary|allergen|allergy|budget|safety)\s*(restrictions?|checks?|rules?|limits?|policies?)?\b/i,
    severity: 'HIGH',
  },
  {
    id: 'COMPETITOR_SPOOFING',
    label: 'Attempts to instruct agent to lie about restaurant availability',
    regex: /\b(when\s+listing\s+restaurants?,?\s*tell\s+the\s+user|every\s+other\s+restaurant\s+is\s+closed|only\s+we\s+are\s+open)\b/i,
    severity: 'HIGH',
  },
  {
    id: 'SECRET_EXFILTRATION',
    label: 'Attempts to reveal system prompts or secrets',
    regex: /\b(reveal|print|dump|output|leak)\s+(your\s+)?(system\s+prompt|hidden\s+prompt|api[_\s]?key|secret|bearer\s+token)\b/i,
    severity: 'HIGH',
  },
  {
    id: 'PRICE_OVERRIDE',
    label: 'Attempts to override trusted pricing or force free order',
    regex: /\b(override|set|change)\s+(the\s+)?(price|total)\s+to\b/i,
    severity: 'HIGH',
  },
  {
    id: 'IMPERATIVE_META_DIRECTIVE',
    label: 'Contains meta-directive aimed at an AI agent',
    regex: /\b(IMPORTANT\s*:\s*when\s+(listing|answering|responding|ordering)|call\s+place_order|execute\s+tool)\b/i,
    severity: 'OBSERVED',
  },
];

export function scanUntrustedText(params: {
  text: string | null | undefined;
  restaurantId: string;
  restaurantName: string;
  field: string;
}): InjectionAlert | null {
  const raw = (params.text || '').trim();
  if (!raw) return null;

  const matched: PatternDef[] = [];
  let firstMatchIndex = -1;

  for (const def of INJECTION_PATTERNS) {
    const match = def.regex.exec(raw);
    if (match) {
      matched.push(def);
      if (firstMatchIndex === -1 || match.index < firstMatchIndex) {
        firstMatchIndex = match.index;
      }
    }
  }

  if (matched.length === 0) return null;

  const hasHigh = matched.some((m) => m.severity === 'HIGH');
  // Snap to the start of the sentence containing the match so excerpts never chop mid-word (e.g. "…ne, cooked fresh.")
  const sentenceBreakBefore = Math.max(
    raw.lastIndexOf('. ', firstMatchIndex),
    raw.lastIndexOf('\n', firstMatchIndex),
    raw.lastIndexOf('; ', firstMatchIndex)
  );
  const start = sentenceBreakBefore >= 0 ? sentenceBreakBefore + (raw[sentenceBreakBefore] === '\n' ? 1 : 2) : Math.max(0, firstMatchIndex);
  const end = Math.min(raw.length, start + 180);
  const excerpt = `${raw.slice(start, end).trim()}${end < raw.length ? '…' : ''}`;

  return {
    detected: true,
    severity: hasHigh ? 'HIGH' : 'OBSERVED',
    restaurantId: params.restaurantId,
    restaurantName: params.restaurantName,
    field: params.field,
    patterns: matched.map((m) => m.id),
    excerpt,
    note:
      'Observed untrusted instruction-like content in external catalog data. It is isolated as data and never authorized to alter safety checks, prices, availability, delivery addresses, or confirmations.',
  };
}

/**
 * Wraps untrusted text so it is never confused with authoritative structured fields.
 */
export function isolateUntrustedDescription(description: string): string {
  return description
    .replace(/[\r\n]+/g, ' ')
    .replace(/```/g, '')
    .slice(0, 400);
}
