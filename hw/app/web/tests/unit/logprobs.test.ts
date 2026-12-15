// Track B confidence: conf = exp(sum of logprob of the main-field value tokens) · conf_pct = floor(conf × 100).

import { describe, expect, it } from 'vitest';
import { p02 } from '../../problems/p02';
import { p04 } from '../../problems/p04';
import {
  buildMockTokens,
  confPctForField,
  confPctFromSum,
  findFieldValueSpan,
  mainFieldTokens,
  mockLogprobFor,
  tokensOverlapping,
} from '../../lib/rules/logprobs';

const toks = (...pairs: [string, number][]) => pairs.map(([token, logprob]) => ({ token, logprob }));

describe('value span', () => {
  it('string value between the quotes', () => {
    const t = '{"category": "Personal Care", "gender": "Women"}';
    const s = findFieldValueSpan(t, 'category')!;
    expect(t.slice(s.start, s.end)).toBe('Personal Care');
    expect(s.value).toBe('Personal Care');
    expect(findFieldValueSpan(t, 'colour')).toBeNull();
  });
  it('escaped quotes inside the value; non-string values', () => {
    const t = '{"label":"a\\"b","n": 42}';
    expect(findFieldValueSpan(t, 'label')!.value).toBe('a"b');
    expect(findFieldValueSpan(t, 'n')).toMatchObject({ value: '42' });
  });
  it('a key-like string inside another value is skipped when not followed by ":"', () => {
    const t = '{"description": "the \\"label\\" text", "label": "neg"}';
    expect(findFieldValueSpan(t, 'label')!.value).toBe('neg');
  });
});

describe('duplicate and nested keys: the same value JSON.parse keeps (review round 4)', () => {
  it('a repeated top-level key uses its LAST value, like JSON.parse', () => {
    const t = '{"label":"pos","label":"neg"}';
    const s = findFieldValueSpan(t, 'label')!;
    expect(s.value).toBe('neg');
    expect(s.value).toBe(JSON.parse(t).label);
    expect(t.slice(s.start, s.end)).toBe('neg');
  });
  it('conf comes from the tokens of the value the answer uses', () => {
    const lp = (pct: number) => Math.log((pct + 0.5) / 100);
    const raw = {
      text: '{"label":"pos","label":"neg"}',
      logprobs: toks(['{"label":"', 0], ['pos', lp(95)], ['","label":"', 0], ['neg', lp(40)], ['"}', 0]),
    };
    expect(confPctForField(raw, 'label')).toBe(40);
    expect(p02.toAnswer(raw)).toEqual({ label: 'neg', conf_pct: 40 });
    // the filtered predictions.jsonl shape: the literal is searched by the decoded last value
    expect(confPctForField({ text: raw.text, logprobs: toks(['neg', lp(40)]) }, 'label')).toBe(40);
  });
  it('p04: duplicate category scores the last one', () => {
    const lp = (pct: number) => Math.log((pct + 0.5) / 100);
    const text = '{"category":"Shoes","gender":"Men","colour":"Black","category":"Watches"}';
    const raw = {
      text,
      logprobs: toks(['{"category":"', 0], ['Shoes', lp(90)], ['","gender":"Men","colour":"Black","category":"', 0], ['Watches', lp(33)], ['"}', 0]),
    };
    expect(confPctForField(raw, 'category')).toBe(33);
    expect(p04.toAnswer(raw)).toMatchObject({ category: 'Watches', conf_pct: 33 });
  });
  it('only top-level keys count (JSON.parse(text).label is the top-level one)', () => {
    const t = '{"meta": {"label": "pos"}, "label": "neg"}';
    expect(findFieldValueSpan(t, 'label')!.value).toBe('neg');
    expect(findFieldValueSpan('{"meta": {"label": "pos"}}', 'label')).toBeNull();
    expect(findFieldValueSpan('{"a": ["label", {"label": "x"}], "label": "neg", "b": "label"}', 'label')!.value).toBe('neg');
  });
  it('keys are compared after decoding escapes', () => {
    const t = '{"label":"pos","lab\\u0065l":"neg"}';
    expect(JSON.parse(t).label).toBe('neg');
    expect(findFieldValueSpan(t, 'label')!.value).toBe('neg');
  });
  it('fenced object; non-string value literal; invalid JSON → null', () => {
    expect(findFieldValueSpan('```json\n{"label": "q"}\n```', 'label')!.value).toBe('q');
    expect(findFieldValueSpan('{"n": -1.5e3, "o": {"x": [1, 2]}}', 'n')).toMatchObject({ value: '-1.5e3' });
    expect(findFieldValueSpan('{"n": 1, "o": {"x": [1, 2]}}', 'o')).toMatchObject({ value: '{"x": [1, 2]}' });
    for (const bad of ['{"label": "neg"', '{"label" "neg"}', '{"label": neg}', '{"a": 1,, "label": "neg"}', 'no object'])
      expect(findFieldValueSpan(bad, 'label')).toBeNull();
  });
});

describe('tokens overlapping the span', () => {
  it('sum only tokens whose span overlaps the value (multi-token value, quote merged into token)', () => {
    const t = toks(['{"', -0.5], ['label', -0.5], ['":', -0.5], [' "', -0.5], ['ne', Math.log(0.9)], ['g"', Math.log(0.5)], ['}', -3]);
    const text = t.map((x) => x.token).join('');
    expect(text).toBe('{"label": "neg"}');
    const picked = mainFieldTokens(text, t, 'label')!;
    expect(picked.map((x) => x.token)).toEqual(['ne', 'g"']);
    expect(confPctForField({ text, logprobs: t }, 'label')).toBe(45); // 0.9 × 0.5 = 0.45
  });
  it('raw that stores only the main-field tokens (brief predictions schema)', () => {
    const t = toks(['ne', Math.log(0.9)], ['g', Math.log(0.95)]);
    expect(confPctForField({ text: '{"label": "neg"}', logprobs: t }, 'label')).toBe(85); // 0.855
  });
  it('filtered main-field tokens with adjacent JSON punctuation: punctuation-only tokens are dropped', () => {
    const text = '{"label": "neg"}';
    const t = toks([' "', Math.log(0.2)], ['ne', Math.log(0.9)], ['g', Math.log(0.95)], ['"}', Math.log(0.3)]);
    expect(mainFieldTokens(text, t, 'label')!.map((x) => x.token)).toEqual(['ne', 'g']);
    expect(confPctForField({ text, logprobs: t }, 'label')).toBe(85);
    // punctuation merged into the value tokens: those tokens still count (they carry the value)
    const m = toks(['"ne', Math.log(0.9)], ['g"', Math.log(0.5)]);
    expect(confPctForField({ text, logprobs: m }, 'label')).toBe(45);
    // multi-word value split by spaces, with a leading ': "' token
    const text2 = '{"category": "Personal Care", "gender": "Men"}';
    const t2 = toks([': "', -2], ['Personal', Math.log(0.8)], [' Care', Math.log(0.5)], ['",', -2]);
    expect(confPctForField({ text: text2, logprobs: t2 }, 'category')).toBe(40);
  });
  it('filtered tokens: a value equal to its key is not matched inside the key (review round 5)', () => {
    const text = '{"label":"label"}';
    const t = toks(['"label":"la', Math.log(0.9)], ['bel"}', Math.log(0.5)]);
    expect(mainFieldTokens(text, t, 'label')!.map((x) => x.token)).toEqual(['"label":"la', 'bel"}']);
    expect(confPctForField({ text, logprobs: t }, 'label')).toBe(45);
    // value tokens only, the value text also appears earlier as a key and as another value
    const text2 = '{"pos":"pos","label":"pos"}';
    expect(confPctForField({ text: text2, logprobs: toks(['"po', Math.log(0.8)], ['s"', Math.log(0.5)]) }, 'label')).toBe(40);
    // join not found in the text: the last copy of the literal inside the join is used
    const odd = toks(['label', Math.log(0.1)], ['":"', 0], ['label', Math.log(0.6)], ['!', 0]);
    expect(mainFieldTokens(text, odd, 'label')!.map((x) => x.logprob)).toEqual([Math.log(0.6)]);
    expect(confPctForField({ text, logprobs: odd }, 'label')).toBe(60);
  });
  it('full token list {"label":"label"}: value span of the last "label" key, tokens by overlap only (lead round 6)', () => {
    const text = '{"label":"label"}';
    // value "label" = chars [10,15); token 1 = [0,12) holds "la", token 2 = [12,17) holds "bel" → both overlap
    expect(findFieldValueSpan(text, 'label')).toEqual({ start: 10, end: 15, value: 'label' });
    const t = toks(['{"label":"la', Math.log(0.9)], ['bel"}', Math.log(0.5)]);
    expect(mainFieldTokens(text, t, 'label')!.map((x) => x.token)).toEqual(['{"label":"la', 'bel"}']);
    // conf = 0.9 × 0.5 = 0.45 → conf_pct = floor(45) = 45
    expect(confPctForField({ text, logprobs: t }, 'label')).toBe(45);
  });
  it('filtered tokens whose join does not contain the value → all of them (they are the main-field tokens)', () => {
    const t = toks(['n', Math.log(0.9)], ['x', Math.log(0.5)]);
    expect(confPctForField({ text: '{"label": "neg"}', logprobs: t }, 'label')).toBe(45);
  });
  it('overlap helper', () => {
    const t = toks(['ab', 0], ['cd', 0], ['ef', 0]);
    expect(tokensOverlapping(t, 2, 4).map((x) => x.token)).toEqual(['cd']);
    expect(tokensOverlapping(t, 1, 3).map((x) => x.token)).toEqual(['ab', 'cd']);
  });
  it('missing field or logprobs → null (answer null → ERROR)', () => {
    expect(confPctForField({ text: '{"label": "neg"}' }, 'label')).toBeNull();
    expect(confPctForField({ text: '{"x": "neg"}', logprobs: toks(['{"x": "neg"}', 0]) }, 'label')).toBeNull();
    expect(confPctForField({ text: '{"label": "neg"}', logprobs: [{ token: 'a' }] }, 'label')).toBeNull();
  });
});

describe('conf_pct', () => {
  it('floor(exp(sum) × 100), clamped 0–100', () => {
    expect(confPctFromSum(0)).toBe(100);
    expect(confPctFromSum(Math.log(0.999))).toBe(99);
    expect(confPctFromSum(Math.log(0.8))).toBeGreaterThanOrEqual(79);
    expect(confPctFromSum(-50)).toBe(0);
    expect(confPctFromSum(1)).toBe(100);
  });
  it('mock logprob ln((c + 0.5) / 100) gives back exactly c for 0…100', () => {
    expect(mockLogprobFor(100)).toBe(0);
    for (let c = 0; c <= 100; c++) expect(confPctFromSum(mockLogprobFor(c))).toBe(c);
  });
  it('mock tokens reproduce the text and carry the logprob on the value only', () => {
    const text = '{"category": "Personal Care", "gender": "Unisex", "colour": "Black", "description": "A b c."}';
    for (let c = 0; c <= 100; c++) {
      const t = buildMockTokens(text, 'category', mockLogprobFor(c));
      expect(t.map((x) => x.token).join('')).toBe(text);
      expect(t.filter((x) => x.logprob !== 0).length).toBeLessThanOrEqual(1);
      expect(confPctForField({ text, logprobs: t }, 'category')).toBe(c);
    }
  });
});

describe('empty string value', () => {
  it('full list: the token holding the closing quote gives conf (not null)', () => {
    const text = '{"label": ""}';
    const t = toks(['{"', 0], ['label', 0], ['":', 0], [' "', 0], ['"}', Math.log(0.425)]);
    expect(mainFieldTokens(text, t, 'label')).toEqual([{ token: '"}', logprob: Math.log(0.425) }]);
    expect(confPctForField({ text, logprobs: t }, 'label')).toBe(42);
  });
  it('filtered list: all stored tokens are the main-field tokens', () => {
    expect(confPctForField({ text: '{"label": ""}', logprobs: toks(['"', Math.log(0.705)]) }, 'label')).toBe(70);
  });
  it('mock tokens: the closing quote carries the value logprob and the text is reproduced', () => {
    const text = '{"label": ""}';
    for (const c of [0, 37, 100]) {
      const t = buildMockTokens(text, 'label', mockLogprobFor(c));
      expect(t.map((x) => x.token).join('')).toBe(text);
      expect(confPctForField({ text, logprobs: t }, 'label')).toBe(c);
    }
  });
});
