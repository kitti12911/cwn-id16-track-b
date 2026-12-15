"""Track B helpers: model text -> JSON object, main-field span, conf_pct from logprobs.

conf = exp(sum of logprob of the tokens that make up the value of the main field) · conf_pct = floor(conf × 100).
The value's character span is found in raw.text; a token belongs to the value when its span (tokens
concatenated in order give the offsets) overlaps the value span.

raw.logprobs may be either every token of the reply (what vLLM returns, what the web stores) or only the
main-field tokens (what the brief's predictions schema asks for and what run_eval writes). to_answer accepts
both, exactly like web/lib/rules/logprobs.ts mainFieldTokens.
"""
import json
import math
import re


_LITERAL_RE = re.compile(r"-?[0-9]+(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?|true|false|null")
FENCE_RE = re.compile(r"^```(?:json)?[ \t]*\r?\n([\s\S]*?)\r?\n?```\Z", re.IGNORECASE)


def _no_constant(name):
    raise ValueError(f"{name} is not JSON")     # JSON.parse rejects NaN / Infinity


def parse_object(text):
    """Model reply -> dict, or None (same as web parseJsonObject): the trimmed text must be one JSON object, or
    one ```json fence holding it. Any other text around the object -> None (ERROR)."""
    if not isinstance(text, str):
        return None

    def try_parse(s):
        try:
            d = json.loads(s, parse_constant=_no_constant)
        except (ValueError, TypeError):
            return None
        return d if isinstance(d, dict) else None

    t = text.strip()
    m = FENCE_RE.match(t)
    return try_parse(m.group(1).strip() if m else t)


def value_span(text, field):
    """(start, end) of the value of `field` in text, or None (same as web findFieldValueSpan).

    The key JSON parsing keeps: the first '{' in the text is read as a JSON object, only its top-level keys count
    (compared after decoding) and a repeated key uses its LAST value, so {"label":"neg","label":"pos"} gives the span
    of pos. A string value spans the characters between its quotes, any other value its literal. None when the key
    is missing or the object is not valid JSON up to its closing brace."""
    if not isinstance(text, str):
        return None
    n = len(text)

    def at(i):
        return text[i] if 0 <= i < n else ""

    def ws(i):
        while i < n and text[i] in " \t\n\r":
            i += 1
        return i

    def string_end(i):                      # index just past the closing quote of the string at i, or -1
        if at(i) != '"':
            return -1
        j = i + 1
        while j < n:
            c = ord(text[j])
            if c == 0x22:
                return j + 1
            if c < 0x20:
                return -1
            j += 2 if c == 0x5C else 1
        return -1

    def value_end(i, depth):                # index just past the value at i, or -1
        if depth > 512:
            return -1
        c = at(i)
        if c == '"':
            return string_end(i)
        if c in ("{", "["):
            close = "}" if c == "{" else "]"
            j = ws(i + 1)
            if at(j) == close:
                return j + 1
            while True:
                if close == "}":
                    j = string_end(j)
                    if j < 0:
                        return -1
                    j = ws(j)
                    if at(j) != ":":
                        return -1
                    j = ws(j + 1)
                j = value_end(j, depth + 1)
                if j < 0:
                    return -1
                j = ws(j)
                if at(j) == close:
                    return j + 1
                if at(j) != ",":
                    return -1
                j = ws(j + 1)
        m = _LITERAL_RE.match(text, i, min(n, i + 400)) if i < n else None
        return m.end() if m else -1

    def decode(s):
        try:
            return json.loads(s)
        except ValueError:
            return None

    i = text.find("{")
    if i < 0:
        return None
    found = None
    i = ws(i + 1)
    if at(i) == "}":
        return None
    while True:
        key_end = string_end(i)
        if key_end < 0:
            return None
        key = decode(text[i:key_end])
        if key is None:
            return None
        i = ws(key_end)
        if at(i) != ":":
            return None
        i = ws(i + 1)
        end = value_end(i, 1)
        if end < 0:
            return None
        if key == field:
            if at(i) == '"':
                if decode(text[i:end]) is None:
                    return None
                found = (i + 1, end - 1)
            else:
                found = (i, end)
        i = ws(end)
        if at(i) == "}":
            return found
        if at(i) != ",":
            return None
        i = ws(i + 1)


def _is_num(v):
    return isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v)


def token_list(logprobs):
    """[{"token","logprob"}...] -> list of those dicts, or None when any entry is malformed (web isTokenList).
    vLLM's choices[0].logprobs dict ({"content": [...]}) is accepted too."""
    if isinstance(logprobs, dict):
        logprobs = logprobs.get("content")
    if not isinstance(logprobs, list):
        return None
    if not all(isinstance(t, dict) and isinstance(t.get("token"), str) and _is_num(t.get("logprob")) for t in logprobs):
        return None
    return [{"token": t["token"], "logprob": t["logprob"]} for t in logprobs]


def tokens_overlapping(toks, start, end):
    """Tokens whose span overlaps [start, end); offsets from concatenating tokens; empty tokens never overlap."""
    out, pos = [], 0
    for t in toks:
        a, b = pos, pos + len(t["token"])
        pos = b
        if b > a and a < end and b > start:
            out.append(t)
    return out


def main_tokens(text, logprobs, field):
    """The tokens of the value of `field` (same as web mainFieldTokens), or None.

    Full list (tokens join to text): the tokens overlapping the value span. Already filtered (brief's predictions
    schema): their concatenation is placed where it occurs in the text overlapping the value span and the tokens
    overlapping the span are kept, so punctuation-only tokens like ' "' or '"}' are dropped; when the concatenation
    is not in the text, the tokens overlapping the LAST copy of the value literal inside it; when that is missing
    too (or the literal is empty), all of them. An empty string value is scored by the token holding its closing
    quote (so "" reaches R4 INVALID, not ERROR)."""
    toks = token_list(logprobs)
    if not isinstance(text, str) or not toks:
        return None
    span = value_span(text, field)
    if span is None:
        return None
    start, end = span
    joined = "".join(t["token"] for t in toks)
    # empty string value ("label": ""): no token overlaps it, the token holding the closing quote decided it
    if end == start:
        end = start + 1
    if joined != text:
        # filtered tokens are a run of the full list: use the place of their join that overlaps the value span
        # (a value equal to its key, {"label":"label"}, must not match the key)
        at = -1
        o = text.find(joined) if joined else -1
        while o >= 0:
            if o < end and o + len(joined) > start:
                at = o
                break
            o = text.find(joined, o + 1)
        if at >= 0:
            start -= at
            end -= at
        else:
            # not a run of the text: the value literal inside the join (last place, keys come before values)
            literal = text[span[0]:span[1]]
            lit = joined.rfind(literal) if literal else -1
            if lit < 0:
                return toks
            start, end = lit, lit + len(literal)
    picked = tokens_overlapping(toks, start, end)
    return picked or None


def conf_pct(raw, field):
    """Integer 0..100 from raw = {"text", "logprobs"} (web confPctForField); None when it cannot be computed."""
    if not isinstance(raw, dict) or not isinstance(raw.get("text"), str):
        return None
    sel = main_tokens(raw["text"], raw.get("logprobs"), field)
    if not sel:
        return None
    pct = math.floor(math.exp(sum(t["logprob"] for t in sel)) * 100)
    return max(0, min(100, pct))


def text_len(s):
    """Unicode code points after trimming both ends."""
    return len(str(s).strip())
