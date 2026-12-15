// Problem adapter (SPEC section 3) — the only problem-specific code in the web and the mock.
// Pure: no DB, no env. mock-ai imports this folder (and ../lib/rules) at build time.

export type Status = 'OK' | 'WARN' | 'ALERT' | 'INVALID';
export type ItemKind = 'image' | 'text';

export interface BoundaryCase {
  rule: string; // 'R1'…'R4' · 'G7' · 'MOCK'
  input: string; // file name (image problems) or text (text problems)
  expect: Status;
  /**
   * the test image when the rule depends on it (p04 / p06: S = short side; p06: whiteRows = top rows painted white
   * (255, 255, 255), the rest gray (128, 128, 128)); default per problem (tests/conformance defaultImage)
   */
  image?: { width: number; height: number; whiteRows?: number };
  note?: string; // where the row comes from in ref/problems/*.md
}

/** Track A raw (brief "schema ของ predictions.jsonl"): all boxes with conf ≥ 0.10 */
export interface DetectBox {
  cls: string;
  conf: number; // 0–1, 4 decimals
  xyxy: [number, number, number, number];
}
export interface TrackARaw {
  boxes: DetectBox[];
  conf_threshold: number;
  imgsz: number;
}

/** Track B raw: the model text + top-1 logprob per token (concatenated tokens = text) */
export interface TrackBRaw {
  text: string;
  logprobs: { token: string; logprob: number }[];
  completion_tokens: number;
}

export type MockRaw = TrackARaw | TrackBRaw;

/** what the rules may look at besides the answer; width / height are read from the uploaded file (image problems) */
export interface ItemInfo {
  text: string | null;
  name: string;
  width?: number;
  height?: number;
  /** only when the problem sets brightMin (p06 R3): W = pixels with R, G, B ≥ brightMin and P = all pixels */
  brightPixels?: number;
  pixels?: number;
}

/** batch detail page (p06 §4 batch-summary): the top `n` items of a batch by score, ties by data-seq (ascending) */
export interface BatchTop {
  n: number;
  scoreLabel: string; // e.g. 'p_pct'
  textLabel: string; // e.g. 'summary_th'
  /** score of an item from its answer; null = not ranked (no answer) */
  score(answer: Record<string, unknown> | null): number | null;
  /** text shown for an item, read from the stored raw */
  text(raw: unknown): string | null;
}

export interface Problem {
  id: string;
  name: string;
  track: 'A' | 'B';
  itemKind: ItemKind;
  redBelowTenths: number; // G10, e.g. 900 = 90.0 (integers only)
  // track A
  classes?: string[];
  countMap?: Record<string, string>; // answer key -> class name
  // track B
  mainField?: string;
  maxTokens?: number;
  systemPrompt?: string;
  modelName?: string;
  /** user text sent with an image (track B image problems) */
  userPrompt?: string;
  /** image problems whose rules count near-white pixels (p06 R3: 230): the dispatcher fills ItemInfo W / P */
  brightMin?: number;
  /** extra block on the batch detail page /batch/<id> (p06 batch-summary top 3 by p_pct) */
  batchTop?: BatchTop;
  /** length used by G2 and rules (e.g. p02 ignores the mock prefix); default = code points after trim */
  textLength?(text: string): number;
  /** what the mock returns (SPEC section 4) */
  mockRaw(itemName: string, text: string | null): MockRaw;
  /** raw -> answer (track A: count boxes with conf >= raw.conf_threshold); null = cannot convert (→ ERROR) */
  toAnswer(raw: unknown): Record<string, unknown> | null;
  /** R1–R4 + G7 for a non-null answer (a null answer is ERROR: use statusFor() in lib/rules) */
  rules(answer: Record<string, unknown> | null, item: ItemInfo, bug: boolean): Status;
  /** every row of the problem's edge table + the R-without-edge examples + G7 examples + the mock default */
  boundaryCases: BoundaryCase[];
}
