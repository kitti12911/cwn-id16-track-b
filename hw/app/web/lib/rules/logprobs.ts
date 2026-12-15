// Track B confidence (brief "กติกากลาง", SPEC section 3).
// conf = exp(sum of logprob of the tokens that make up the value of the main field) · conf_pct = floor(conf × 100).
// The model is never asked for a confidence number. Pure functions, no imports (mock-ai uses this file too).

export interface TokenLogprob {
  token: string;
  logprob: number;
}

export interface ValueSpan {
  /** index of the first character of the value inside the text (after the opening quote for strings) */
  start: number;
  /** index one past the last character of the value (before the closing quote for strings) */
  end: number;
  /** the decoded value (JSON.parse of the string literal), or the raw literal for non-strings */
  value: string;
}

/**
 * Find the character span of the value of `"field": ...` in a JSON text produced by the model.
 * For a string value the span is the characters between the quotes; for other values (number, true, {…}) the literal.
 * Same key JSON.parse keeps: the first `{` in the text is read as a JSON object, only its top-level keys count
 * (compared after decoding, so "label" is label) and a repeated key uses its LAST value.
 * Returns null when the key is missing or the object is not valid JSON up to its closing brace.
 */
export function findFieldValueSpan(text: string, field: string): ValueSpan | null {
  if (typeof text !== 'string') return null;
  const n = text.length;
  const ws = (i: number) => {
    while (i < n && (text[i] === ' ' || text[i] === '\t' || text[i] === '\n' || text[i] === '\r')) i++;
    return i;
  };
  // index just past the closing quote of the string starting at i, or -1
  const str = (i: number): number => {
    if (text[i] !== '"') return -1;
    for (let j = i + 1; j < n; j++) {
      const c = text.charCodeAt(j);
      if (c === 0x22) return j + 1;
      if (c < 0x20) return -1;
      if (c === 0x5c) j++;
    }
    return -1;
  };
  // index just past the value starting at i, or -1 (strict JSON grammar, checked by JSON.parse on the literal)
  const value = (i: number, depth: number): number => {
    if (depth > 512) return -1;
    if (text[i] === '"') return str(i);
    if (text[i] === '{' || text[i] === '[') {
      const close = text[i] === '{' ? '}' : ']';
      let j = ws(i + 1);
      if (text[j] === close) return j + 1;
      for (;;) {
        if (close === '}') {
          j = str(j);
          if (j < 0) return -1;
          j = ws(j);
          if (text[j] !== ':') return -1;
          j = ws(j + 1);
        }
        j = value(j, depth + 1);
        if (j < 0) return -1;
        j = ws(j);
        if (text[j] === close) return j + 1;
        if (text[j] !== ',') return -1;
        j = ws(j + 1);
      }
    }
    const m = /^-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?|^true|^false|^null/.exec(text.slice(i, i + 400));
    return m ? i + m[0].length : -1;
  };
  let i = text.indexOf('{');
  if (i < 0) return null;
  let found: ValueSpan | null = null;
  i = ws(i + 1);
  if (text[i] === '}') return null;
  for (;;) {
    const keyEnd = str(i);
    if (keyEnd < 0) return null;
    let key: unknown;
    try {
      key = JSON.parse(text.slice(i, keyEnd));
    } catch {
      return null;
    }
    i = ws(keyEnd);
    if (text[i] !== ':') return null;
    i = ws(i + 1);
    const end = value(i, 1);
    if (end < 0) return null;
    if (key === field) {
      if (text[i] === '"') {
        let decoded: unknown;
        try {
          decoded = JSON.parse(text.slice(i, end));
        } catch {
          return null;
        }
        found = { start: i + 1, end: end - 1, value: decoded as string };
      } else found = { start: i, end, value: text.slice(i, end) };
    }
    i = ws(end);
    if (text[i] === '}') return found;
    if (text[i] !== ',') return null;
    i = ws(i + 1);
  }
}

/** Tokens whose character span overlaps [span.start, span.end). Offsets come from concatenating tokens in order. */
export function tokensOverlapping(tokens: TokenLogprob[], start: number, end: number): TokenLogprob[] {
  const out: TokenLogprob[] = [];
  let pos = 0;
  for (const t of tokens) {
    const s = pos;
    const e = pos + t.token.length;
    pos = e;
    // a zero-length token never overlaps; overlap = s < end && e > start
    if (e > s && s < end && e > start) out.push(t);
  }
  return out;
}

function isTokenList(v: unknown): v is TokenLogprob[] {
  return (
    Array.isArray(v) &&
    v.every(
      (t) =>
        t !== null &&
        typeof t === 'object' &&
        typeof (t as TokenLogprob).token === 'string' &&
        typeof (t as TokenLogprob).logprob === 'number' &&
        Number.isFinite((t as TokenLogprob).logprob),
    )
  );
}

/**
 * The tokens that make up the value of `field` in `text`.
 * Two raw shapes are accepted:
 *  - full list (concatenation reproduces the text, as vLLM returns it) → tokens overlapping the value span;
 *  - already filtered (brief's predictions.jsonl schema stores only the main-field tokens) → their concatenation is
 *    placed where it occurs in the text overlapping the value span, and the tokens overlapping the span are kept, so
 *    adjacent JSON punctuation tokens (`"`, `": "`, `"}`) are dropped; when the concatenation is not in the text,
 *    the tokens overlapping the last copy of the value literal inside it; when that is missing too, all of them
 *    (they are the main-field tokens by contract).
 * An empty string value is scored by the token holding its closing quote (so `"label": ""` still gets a
 * conf_pct and reaches R4 INVALID instead of ERROR).
 * Returns null when the field or tokens are missing or nothing overlaps.
 */
export function mainFieldTokens(text: string, tokens: unknown, field: string): TokenLogprob[] | null {
  if (typeof text !== 'string' || !isTokenList(tokens) || tokens.length === 0) return null;
  const span = findFieldValueSpan(text, field);
  if (!span) return null;
  const joined = tokens.map((t) => t.token).join('');
  let start = span.start;
  let end = span.end;
  // empty string value ("label": ""): no token overlaps it, the token holding the closing quote decided it
  if (end === start) end = start + 1;
  if (joined !== text) {
    // filtered tokens are a run of the full list, so their join sits somewhere inside the text: use the place
    // that overlaps the value span (a value equal to its key, {"label":"label"}, must not match the key)
    let at = -1;
    for (let o = text.indexOf(joined); o >= 0 && joined.length > 0; o = text.indexOf(joined, o + 1))
      if (o < end && o + joined.length > start) {
        at = o;
        break;
      }
    if (at >= 0) {
      start -= at;
      end -= at;
    } else {
      // not a run of the text: the value literal inside the join (last place, keys come before values)
      const literal = text.slice(span.start, span.end);
      const lit = literal.length > 0 ? joined.lastIndexOf(literal) : -1;
      if (lit < 0) return tokens;
      start = lit;
      end = lit + literal.length;
    }
  }
  const picked = tokensOverlapping(tokens, start, end);
  return picked.length > 0 ? picked : null;
}

/** floor(exp(sum) × 100), clamped to 0–100 (integer). */
export function confPctFromSum(sumLogprob: number): number {
  const pct = Math.floor(Math.exp(sumLogprob) * 100);
  return Math.max(0, Math.min(100, pct));
}

/** conf_pct of the main field, or null when it cannot be computed (missing field / logprobs). */
export function confPctForField(raw: { text?: unknown; logprobs?: unknown }, field: string): number | null {
  if (!raw || typeof raw.text !== 'string') return null;
  const toks = mainFieldTokens(raw.text, raw.logprobs, field);
  if (!toks) return null;
  return confPctFromSum(toks.reduce((a, t) => a + t.logprob, 0));
}

/**
 * The logprob the mock puts on the main-field value so that floor(exp(lp) × 100) gives back exactly confPct:
 * ln((confPct + 0.5) / 100), and 0 for 100 (SPEC section 4).
 */
export function mockLogprobFor(confPct: number): number {
  const c = Math.max(0, Math.min(100, Math.trunc(confPct)));
  return c >= 100 ? 0 : Math.log((c + 0.5) / 100);
}

/**
 * Split a model text into tokens for the mock: the main-field value is its own token carrying `valueLogprob`,
 * every other token has logprob 0. Other text is split into word-ish pieces so completion_tokens looks real.
 */
export function buildMockTokens(text: string, field: string, valueLogprob: number): TokenLogprob[] {
  const span = findFieldValueSpan(text, field);
  const pieces = (s: string): TokenLogprob[] =>
    (s.match(/\s*[^\s"{}:,]+|\s*["{}:,]|\s+$/g) ?? []).map((token) => ({ token, logprob: 0 }));
  if (!span) return pieces(text);
  if (span.end === span.start && text[span.end] === '"') {
    // empty string value: the closing quote is its own token and carries the value logprob
    return [
      ...pieces(text.slice(0, span.start)),
      { token: '"', logprob: valueLogprob },
      ...pieces(text.slice(span.end + 1)),
    ];
  }
  if (span.end <= span.start) return pieces(text);
  return [
    ...pieces(text.slice(0, span.start)),
    { token: text.slice(span.start, span.end), logprob: valueLogprob },
    ...pieces(text.slice(span.end)),
  ];
}
