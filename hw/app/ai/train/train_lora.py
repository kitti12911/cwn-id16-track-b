"""Track B training harness: LoRA / QLoRA on Qwen3-4B-Instruct-2507 (text) or Qwen3-VL-2B-Instruct (image) with the
brief's log contract (SPEC section 7).

Reuses ref/week3/vlm/train.py (LoRA on the language-model Linear layers only, vision frozen, loss only on the answer
tokens, token-weighted gradient accumulation, linear warmup schedule, resumable checkpoint with optimizer + RNG,
validation every epoch). Added: the problem adapter gives the data, the prompt (problem.train_example = the same
system prompt / user content that eval, loadgen and the web send) and the target; seed from the nonce; the log
contract; the hard --max-minutes stop; val_metric = the problem's main metric on validation (greedy decoding,
answer = problem.to_answer(raw) exactly as run_eval does); the adapter of the best validation epoch is kept.

Writes into ~/hw/results/train/ (HW_HOME, --results) while it runs:
  split.json · train-config.json (at start, completed at the end) · train-log.csv (one row per optimizer step)
  val-log.csv (one row per epoch: token-weighted val loss on the answer tokens + main metric) · curves.png ·
  model-card.json · weights/adapter/ (served by serve/track_b as "trained") · weights/adapter.tar.gz (Release asset)
  · labels.json (p04) · prompt.md (p06)
Checkpoints for resume and the per-epoch adapters stay in ~/hw/work/lora/.

    echo train > ~/hw/PHASE
    python -m ai.train.train_lora --problem 02 --method lora --epochs 1 --max-minutes 55
    python -m ai.train.train_lora --problem 04 --epochs 2 --image-size 224 --metric-limit 300
    python -m ai.train.train_lora --problem 02 --dry-run --model trl-internal-testing/tiny-Qwen3ForCausalLM
Re-running the same command after a crash resumes from the last checkpoint and keeps the same deadline.
--fresh starts over (old logs are moved aside as *.prev-<time>).

Env: HF_TOKEN (read by huggingface libraries; never printed) · NONCE · STUDENT_TAG · HW_HOME.
"""
import argparse
import base64
import io
import json
import math
import os
import random
import shutil
import sys
import time
from pathlib import Path

if __package__ in (None, ""):
    sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

from ai.common import nonce as nonce_mod, phase  # noqa: E402
from ai.common.jsonl import utc_iso  # noqa: E402
from ai.common.tag import get_tag  # noqa: E402
from ai.problems import get_problem  # noqa: E402
from ai.problems.data import write_split  # noqa: E402
from ai.train import curves, model_card  # noqa: E402
from ai.train.logging_cb import (Deadline, TrainLogger, gpu_mem_mb, hw_home, read_json,  # noqa: E402
                                 results_train_dir, seed_everything, start_time, write_json)
from ai.train.train_yolo import move_aside  # noqa: E402

# ref/week3/vlm/train.py: language-model Linear layers only (vision encoder and lm_head frozen)
LORA_TARGET_VL = r"model\.language_model\.layers\.\d+\.(self_attn\.(q|k|v|o)_proj|mlp\.(gate|up|down)_proj)"
LORA_TARGET_TEXT = ["q_proj", "k_proj", "v_proj", "o_proj", "gate_proj", "up_proj", "down_proj"]
END = "<|im_end|>"


# ------------------------------------------------------------------ OpenAI messages -> model inputs
def _image_from_url(url):
    from PIL import Image
    b64 = url.split(",", 1)[1]
    return Image.open(io.BytesIO(base64.b64decode(b64))).convert("RGB")


def to_hf(messages, vision):
    """OpenAI-format messages (problem.build_messages) -> (HF chat messages, [PIL images]) in the same order."""
    out, images = [], []
    for m in messages:
        c = m["content"]
        if isinstance(c, str):
            out.append({"role": m["role"], "content": [{"type": "text", "text": c}] if vision else c})
            continue
        parts = []
        for p in c:
            if p.get("type") == "image_url":
                images.append(_image_from_url(p["image_url"]["url"]))
                parts.append({"type": "image"})
            else:
                parts.append({"type": "text", "text": p["text"]})
        out.append({"role": m["role"], "content": parts})
    return out, images


class Encoder:
    """Prompt (chat template, add_generation_prompt) + answer + <|im_end|>; labels = -100 on the prompt."""

    def __init__(self, processor, vision):
        self.proc, self.vision = processor, vision
        self.tok = processor.tokenizer if vision else processor
        if self.tok.pad_token_id is None:
            self.tok.pad_token = self.tok.eos_token

    def prompt(self, messages):
        hf, images = to_hf(messages, self.vision)
        text = self.proc.apply_chat_template(hf, tokenize=False, add_generation_prompt=True)
        return text, images

    def encode(self, messages, answer):
        import torch
        text, images = self.prompt(messages)
        if self.vision:
            p = self.proc(text=[text], images=images or None, return_tensors="pt")
        else:
            p = self.tok(text, add_special_tokens=False, return_tensors="pt")
        a_ids = self.tok(answer + END, add_special_tokens=False, return_tensors="pt")["input_ids"]
        n_p = p["input_ids"].shape[1]
        ex = {"input_ids": torch.cat([p["input_ids"], a_ids], 1)}
        ex["attention_mask"] = torch.ones_like(ex["input_ids"])
        ex["labels"] = torch.cat([torch.full((1, n_p), -100, dtype=torch.long), a_ids], 1)
        ex["_seq"], ex["_other"] = {}, {}
        for k, v in p.items():
            if k in ("input_ids", "attention_mask") or not hasattr(v, "shape"):
                continue
            if v.dim() == 2 and v.shape == (1, n_p):         # per-token extras (e.g. mm_token_type_ids)
                ex["_seq"][k] = torch.cat([v, torch.zeros((1, a_ids.shape[1]), dtype=v.dtype)], 1)
            else:                                             # pixel_values, image_grid_thw, ...: concat on dim 0
                ex["_other"][k] = v
        return ex

    def collate(self, exs):
        """Right padding; pixel tensors concatenated (Qwen-VL flattens image patches across the batch)."""
        import torch
        L = max(e["input_ids"].shape[1] for e in exs)

        def pad(t, val):
            return torch.cat([t, torch.full((1, L - t.shape[1]), val, dtype=t.dtype)], 1)
        b = {"input_ids": torch.cat([pad(e["input_ids"], self.tok.pad_token_id) for e in exs]),
             "attention_mask": torch.cat([pad(e["attention_mask"], 0) for e in exs]),
             "labels": torch.cat([pad(e["labels"], -100) for e in exs])}
        for k in exs[0]["_seq"]:
            b[k] = torch.cat([pad(e["_seq"][k], 0) for e in exs])
        for k in exs[0]["_other"]:
            b[k] = torch.cat([e["_other"][k] for e in exs])
        return b


def to_dev(batch, dev):
    import torch
    return {k: (v.to(dev) if torch.is_tensor(v) else v) for k, v in batch.items()}


def n_target(batch):
    return int((batch["labels"][:, 1:] != -100).sum())


# ------------------------------------------------------------------ validation
def val_loss(model, enc, examples, dev, micro):
    """Token-weighted mean loss over the answer tokens of every validation row (ref/week3/vlm val_loss)."""
    import torch
    model.eval()
    tot, n = 0.0, 0
    with torch.no_grad():
        for i in range(0, len(examples), micro):
            b = enc.collate([enc.encode(m, t) for m, t in examples[i:i + micro]])
            k = n_target(b)
            tot += model(**to_dev(b, dev)).loss.item() * k
            n += k
    model.train()
    return tot / max(n, 1)


def generate_raw(model, enc, messages_list, dev, max_tokens, batch):
    """Greedy replies -> raw {"text", "logprobs": [{"token","logprob"}], "completion_tokens"} like vLLM's."""
    import torch
    tok = enc.tok
    old_side = tok.padding_side
    tok.padding_side = "left"
    eos = model.generation_config.eos_token_id
    eos = set(eos if isinstance(eos, list) else [eos]) | {tok.convert_tokens_to_ids(END)}
    out = []
    model.eval()
    try:
        for i in range(0, len(messages_list), batch):
            prompts, images = zip(*[enc.prompt(m) for m in messages_list[i:i + batch]])
            if enc.vision:
                imgs = [im for ims in images for im in ims]
                inp = enc.proc(text=list(prompts), images=imgs or None, padding=True, return_tensors="pt")
            else:
                inp = tok(list(prompts), add_special_tokens=False, padding=True, return_tensors="pt")
            inp = to_dev(dict(inp), dev)
            with torch.no_grad():
                g = model.generate(**inp, max_new_tokens=max_tokens, do_sample=False, output_scores=True,
                                   return_dict_in_generate=True, pad_token_id=tok.pad_token_id)
            n_in = inp["input_ids"].shape[1]
            seq = g.sequences[:, n_in:]
            lp = torch.stack([torch.log_softmax(s.float(), -1) for s in g.scores], 1)     # [B, T, V]
            for r in range(seq.shape[0]):
                toks = []
                for t in range(seq.shape[1]):
                    tid = int(seq[r, t])
                    if tid in eos:
                        break
                    toks.append({"token": tok.decode([tid]), "logprob": float(lp[r, t, tid])})
                ids = [int(x) for x in seq[r, :len(toks)]]
                out.append({"text": tok.decode(ids, skip_special_tokens=True), "logprobs": toks,
                            "completion_tokens": len(toks) + (1 if len(toks) < seq.shape[1] else 0)})
    finally:
        tok.padding_side = old_side
        model.train()
    return out


def val_metric(problem, model, enc, rows, examples, dev, batch):
    from ai.eval import metrics
    raws = generate_raw(model, enc, [m for m, _ in examples], dev, problem.MAX_TOKENS, batch)
    scored = []
    for r, raw in zip(rows, raws):
        try:
            ans = problem.to_answer(raw)
        except Exception:
            ans = None
        scored.append({"answer": ans, "truth": r["truth"]})
    return metrics.compute(problem.ID, scored)[problem.MAIN_METRIC]


# ------------------------------------------------------------------ checkpoint (ref/week3/vlm save_ckpt)
def save_ckpt(path, model, opt, sched, state):
    import torch
    path = Path(path)
    tmp = path.with_name(path.name + ".tmp")
    shutil.rmtree(tmp, ignore_errors=True)
    tmp.mkdir(parents=True)
    model.save_pretrained(str(tmp / "adapter"))
    rng = {"opt": opt.state_dict(), "sched": sched.state_dict(), "cpu_rng": torch.get_rng_state()}
    if torch.cuda.is_available():
        rng["cuda_rng"] = torch.cuda.get_rng_state()
    torch.save(rng, tmp / "optim.pt")
    (tmp / "state.json").write_text(json.dumps(state, indent=1))
    shutil.rmtree(path, ignore_errors=True)
    os.replace(tmp, path)                     # atomic swap: a crash never leaves a half-written ckpt


# ------------------------------------------------------------------ model
def load_model(name, vision, method, dev, fp32):
    import torch
    from transformers import AutoModelForCausalLM, AutoProcessor, AutoTokenizer
    dtype = torch.float32 if fp32 else torch.bfloat16
    kw = {"attn_implementation": "sdpa"}
    if method == "qlora":
        from transformers import BitsAndBytesConfig
        kw["quantization_config"] = BitsAndBytesConfig(load_in_4bit=True, bnb_4bit_quant_type="nf4",
                                                       bnb_4bit_use_double_quant=True,
                                                       bnb_4bit_compute_dtype=torch.bfloat16)
        kw["device_map"] = {"": 0}
    if vision:
        try:
            from transformers import Qwen3VLForConditionalGeneration as cls
        except ImportError:
            from transformers import AutoModelForImageTextToText as cls
        processor = AutoProcessor.from_pretrained(name)
    else:
        cls = AutoModelForCausalLM
        processor = AutoTokenizer.from_pretrained(name)
    try:
        model = cls.from_pretrained(name, dtype=dtype, **kw)
    except TypeError:                                      # older transformers: torch_dtype
        model = cls.from_pretrained(name, torch_dtype=dtype, **kw)
    if method != "qlora":
        model = model.to(dev)
    model.config.use_cache = False
    if method == "qlora":
        from peft import prepare_model_for_kbit_training
        model = prepare_model_for_kbit_training(model, use_gradient_checkpointing=True,
                                                gradient_checkpointing_kwargs={"use_reentrant": False})
    elif dev != "cpu":
        model.gradient_checkpointing_enable(gradient_checkpointing_kwargs={"use_reentrant": False})
        model.enable_input_require_grads()
    return model, processor


# ------------------------------------------------------------------ main
def parse_args(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--problem", help="02 · 04 · 06 (default env PROBLEM)")
    ap.add_argument("--data-dir", help="prepared data (default ~/hw/data/<problem>)")
    ap.add_argument("--results", help="results/train folder (default ~/hw/results/train)")
    ap.add_argument("--work", help="checkpoints (default ~/hw/work/lora)")
    ap.add_argument("--model", help="base model (default problem BASE_MODEL)")
    ap.add_argument("--method", choices=["lora", "qlora"], default="lora")
    ap.add_argument("--rank", type=int, default=16)
    ap.add_argument("--alpha", type=int, default=32)
    ap.add_argument("--dropout", type=float, default=0.05)
    ap.add_argument("--epochs", type=int, default=2)
    ap.add_argument("--lr", type=float, default=2e-4)
    ap.add_argument("--micro-batch", type=int, default=4, help="rows per forward pass")
    ap.add_argument("--grad-accum", type=int, default=4, help="forward passes per optimizer step")
    ap.add_argument("--warmup", type=int, default=10, help="warmup optimizer steps")
    ap.add_argument("--image-size", type=int, default=None, help="p04: scale the short side up to this (eval same)")
    ap.add_argument("--max-minutes", type=float, default=55.0, help="hard stop, <= 60")
    ap.add_argument("--reserve-s", type=float, default=60.0, help="kept before --max-minutes for saving")
    ap.add_argument("--ckpt-every", type=int, default=50, help="optimizer steps between resume checkpoints")
    ap.add_argument("--metric-limit", type=int, default=0, help="val_metric on the first N val rows (0 = all)")
    ap.add_argument("--no-metric", action="store_true", help="val_metric empty; select the epoch by val loss")
    ap.add_argument("--gen-batch", type=int, default=32)
    ap.add_argument("--device", default="cuda")
    ap.add_argument("--limit-train", type=int)
    ap.add_argument("--limit-val", type=int)
    ap.add_argument("--dry-run", action="store_true",
                    help="CPU smoke test: 2 epochs on 8/4 rows, fp32, micro 2 x accum 2 (pass a tiny --model)")
    ap.add_argument("--fresh", action="store_true")
    ap.add_argument("--no-download", action="store_true")
    ap.add_argument("--nonce")
    ap.add_argument("--tag")
    a = ap.parse_args(argv)
    if a.dry_run:
        given = set(x.split("=")[0] for x in (argv if argv is not None else sys.argv[1:]))
        for flag, attr, val in (("--epochs", "epochs", 2), ("--device", "device", "cpu"),
                                ("--limit-train", "limit_train", 8), ("--limit-val", "limit_val", 4),
                                ("--micro-batch", "micro_batch", 2), ("--grad-accum", "grad_accum", 2),
                                ("--warmup", "warmup", 1), ("--max-minutes", "max_minutes", 10.0),
                                ("--reserve-s", "reserve_s", 10.0), ("--gen-batch", "gen_batch", 4),
                                ("--rank", "rank", 4), ("--alpha", "alpha", 8)):
            if flag not in given:
                setattr(a, attr, val)
    return a


def main(argv=None):
    a = parse_args(argv)
    problem = get_problem(a.problem)
    if problem.TRACK != "B":
        raise SystemExit(f"problem {problem.ID} is track {problem.TRACK}: use ai/train/train_yolo.py")
    vision = problem.ITEM_KIND == "image"
    tag = get_tag(a.tag)
    seed = nonce_mod.seed(nonce_mod.get_nonce(a.nonce))
    if not a.dry_run:
        phase.warn_unless("train")
    results = Path(a.results).expanduser() if a.results else results_train_dir()
    weights_dir = results / "weights"
    work = Path(a.work).expanduser() if a.work else hw_home() / "work" / "lora"
    data_dir = Path(a.data_dir).expanduser() if a.data_dir else hw_home() / "data" / problem.ID
    cfg_path, ckpt = results / "train-config.json", work / "ckpt"

    old_cfg = read_json(cfg_path, {}) or {}
    resumable = (ckpt / "state.json").exists() and old_cfg.get("finished") is False and not a.fresh
    if a.fresh:
        shutil.rmtree(work, ignore_errors=True)
        move_aside([results / n for n in ("train-log.csv", "val-log.csv", "train-config.json", "model-card.json",
                                          "curves.png")] + [weights_dir])
    elif not resumable and (results / "train-log.csv").exists():
        raise SystemExit(f"{results}/train-log.csv exists and there is no unfinished run to resume: "
                         "pass --fresh to start over (old files are moved aside)")
    results.mkdir(parents=True, exist_ok=True)
    weights_dir.mkdir(parents=True, exist_ok=True)
    work.mkdir(parents=True, exist_ok=True)

    t_start = start_time(cfg_path, fresh=not resumable)
    deadline = Deadline(t_start, a.max_minutes, a.reserve_s)
    seed_everything(seed)

    limits = (a.limit_train or 10 ** 9, a.limit_val or 10 ** 9) if (a.limit_train or a.limit_val) else None
    prep = problem.prepare_data(data_dir, seed, limits=limits, results_dir=results, download_ok=not a.no_download)
    write_split(results / "split.json", problem.ID, seed, prep["train"], prep["val"], {"dataset": problem.DATASET})
    if hasattr(problem, "prompt_md"):                 # p06 §10: results/train/prompt.md (the one prompt of all runs)
        (results / "prompt.md").write_text(problem.prompt_md(a.image_size), encoding="utf-8")
    labels_path = results / "labels.json" if (results / "labels.json").exists() else None
    train_rows, val_rows = problem.load_rows(data_dir, "train"), problem.load_rows(data_dir, "val")
    if limits:
        train_rows, val_rows = train_rows[:limits[0]], val_rows[:limits[1]]
    ex_train = [problem.train_example(r, a.image_size, labels_path) for r in train_rows]
    ex_val = [problem.train_example(r, a.image_size, labels_path) for r in val_rows]
    metric_rows = val_rows[:a.metric_limit] if a.metric_limit else val_rows
    metric_ex = ex_val[:len(metric_rows)]

    per_step = a.micro_batch * a.grad_accum
    steps_per_epoch = math.ceil(len(ex_train) / per_step)
    total_steps = steps_per_epoch * a.epochs
    base_model = a.model or problem.BASE_MODEL
    config = {
        "tag": tag, "problem": problem.ID, "base_model": base_model, "method": a.method, "seed": seed,
        "epochs": a.epochs, "batch_size": per_step, "learning_rate": a.lr, "lora_rank": a.rank, "gpus": 1,
        "selected_checkpoint": None, "lora_alpha": a.alpha, "lora_dropout": a.dropout,
        "lora_target": "language model Linear layers (q/k/v/o_proj, gate/up/down_proj)"
                       + ("; vision encoder frozen" if vision else ""),
        "micro_batch": a.micro_batch, "grad_accum": a.grad_accum, "warmup_steps": a.warmup,
        "optimizer": "AdamW (weight_decay 0, grad clip 1.0)", "scheduler": "linear with warmup",
        "optimizer_steps_planned": total_steps, "steps_per_epoch": steps_per_epoch,
        "max_tokens": problem.MAX_TOKENS, "temperature": 0,
        "val_metric": None if a.no_metric else problem.MAIN_METRIC,
        "val_metric_rows": 0 if a.no_metric else len(metric_rows),
        "train_rows": len(ex_train), "val_rows": len(ex_val), "dataset": problem.DATASET,
        "max_minutes": a.max_minutes, "dry_run": a.dry_run, "started_utc": utc_iso(t_start), "finished": False,
    }
    if vision:
        config["image_size"] = a.image_size
    write_json(cfg_path, config)

    import torch
    from peft import LoraConfig, PeftModel, get_peft_model
    from transformers import get_linear_schedule_with_warmup
    dev = a.device
    model, processor = load_model(base_model, vision, a.method, dev, fp32=dev == "cpu")
    enc = Encoder(processor, vision)
    n_total = sum(p.numel() for p in model.parameters())
    if resumable:
        model = PeftModel.from_pretrained(model, str(ckpt / "adapter"), is_trainable=True)
    else:
        model = get_peft_model(model, LoraConfig(r=a.rank, lora_alpha=a.alpha, lora_dropout=a.dropout,
                                                 target_modules=LORA_TARGET_VL if vision else LORA_TARGET_TEXT,
                                                 task_type="CAUSAL_LM"))
    params = [p for p in model.parameters() if p.requires_grad]
    n_train = sum(p.numel() for p in params)
    assert not any("visual" in n for n, p in model.named_parameters() if p.requires_grad)
    opt = torch.optim.AdamW(params, lr=a.lr, weight_decay=0.0)
    sched = get_linear_schedule_with_warmup(opt, a.warmup, total_steps)
    logger = TrainLogger(tag, results)
    title = f"{problem.ID} {problem.NAME} · {base_model.split('/')[-1]} + {a.method.upper()} r={a.rank} · {tag}"
    metric_name = "val_loss (no metric)" if a.no_metric else problem.MAIN_METRIC

    if resumable:
        st = torch.load(ckpt / "optim.pt", weights_only=False)
        opt.load_state_dict(st["opt"])
        sched.load_state_dict(st["sched"])
        torch.set_rng_state(st["cpu_rng"])
        if "cuda_rng" in st and torch.cuda.is_available():
            torch.cuda.set_rng_state(st["cuda_rng"])
        state = json.loads((ckpt / "state.json").read_text())
        print(f"[resume] optimizer step {state['step']}/{total_steps}", flush=True)
    else:
        state = {"step": 0, "epochs": [], "stopped_by": None}
        print(f"[start] params {n_total:,} · trainable LoRA {n_train:,} ({100 * n_train / n_total:.3f}%) · "
              f"train {len(ex_train)} · val {len(ex_val)} · {steps_per_epoch} steps/epoch · {total_steps} steps",
              flush=True)
    config.update({"trainable_params": n_train, "total_params": n_total})
    write_json(cfg_path, config)

    model.train()
    epoch_t0 = time.time()
    epoch_secs = [e["seconds"] for e in state["epochs"] if "seconds" in e]
    while state["step"] < total_steps and not state["stopped_by"]:
        epoch = state["step"] // steps_per_epoch                     # 0-based
        order = list(range(len(ex_train)))
        random.Random(seed + epoch).shuffle(order)                  # same order after a resume
        start = (state["step"] % steps_per_epoch) * per_step
        for s in range(start, len(order), per_step):
            if deadline.expired():                                  # hard stop: no step starts after the deadline
                state["stopped_by"] = f"max-minutes (mid-epoch {epoch + 1}, step {state['step']})"
                print(f"[stop] --max-minutes reached at step {state['step']}", flush=True)
                break
            idx = order[s:s + per_step]
            micro = [enc.collate([enc.encode(*ex_train[i]) for i in idx[j:j + a.micro_batch]])
                     for j in range(0, len(idx), a.micro_batch)]
            ntok = [n_target(b) for b in micro]
            loss_sum = 0.0
            for b, k in zip(micro, ntok):                           # token-weighted over the whole step
                out = model(**to_dev(b, dev))
                (out.loss * k / max(sum(ntok), 1)).backward()
                loss_sum += out.loss.item() * k
            torch.nn.utils.clip_grad_norm_(params, 1.0)
            lr = opt.param_groups[0]["lr"]
            opt.step()
            sched.step()
            opt.zero_grad(set_to_none=True)
            state["step"] += 1
            logger.log_step(epoch + 1, loss_sum / max(sum(ntok), 1), lr, gpu_mem_mb(), step=state["step"])
            if state["step"] % 10 == 0:
                print(f"epoch {epoch + 1}/{a.epochs} step {state['step']}/{total_steps} "
                      f"loss {loss_sum / max(sum(ntok), 1):.4f} lr {lr:.2e} "
                      f"elapsed {deadline.elapsed() / 60:.1f} min", flush=True)
            end_of_epoch = state["step"] % steps_per_epoch == 0
            if end_of_epoch:
                vl = val_loss(model, enc, ex_val, dev, a.micro_batch)
                vm = None if a.no_metric else val_metric(problem, model, enc, metric_rows, metric_ex, dev,
                                                         a.gen_batch)
                logger.log_val(epoch + 1, vl, vm, step=state["step"])
                model.save_pretrained(str(work / f"epoch_{epoch + 1}" / "adapter"))
                secs = time.time() - epoch_t0
                epoch_t0 = time.time()
                epoch_secs.append(secs)
                state["epochs"].append({"epoch": epoch + 1, "step": state["step"], "val_loss": vl,
                                        "val_metric": vm, "seconds": secs})
                print(f"[val] epoch {epoch + 1}: val_loss {vl:.4f} · {metric_name} {vm}", flush=True)
                try:
                    curves.plot_dir(results, title, metric_name)
                except Exception as e:
                    print(f"[warn] curves.png: {e}", flush=True)
                if state["step"] < total_steps and not deadline.fits(max(epoch_secs[-2:])):
                    state["stopped_by"] = f"max-minutes (after epoch {epoch + 1})"
                    print(f"[stop] next epoch would pass --max-minutes; stopping after epoch {epoch + 1}",
                          flush=True)
            if end_of_epoch or state["step"] % a.ckpt_every == 0:
                save_ckpt(ckpt, model, opt, sched, state)
            if end_of_epoch or state["stopped_by"]:
                break
    train_seconds = time.time() - t_start

    # ------------------------------------------------------------ final outputs
    done = state["epochs"]
    if done:
        key = (lambda e: (e["val_metric"], -e["val_loss"])) if not a.no_metric else (lambda e: -e["val_loss"])
        best = max(done, key=key)
        src = work / f"epoch_{best['epoch']}" / "adapter"
        selected = (f"epoch {best['epoch']} adapter (best validation "
                    f"{'val_loss' if a.no_metric else problem.MAIN_METRIC}; test split never used)")
        best_epoch = best["epoch"]
    else:                                                           # stopped before any epoch ended
        src = work / "last_adapter"
        model.save_pretrained(str(src))
        selected, best_epoch = f"last step {state['step']} (no epoch finished before the stop)", None
    adapter = weights_dir / "adapter"
    shutil.rmtree(adapter, ignore_errors=True)
    shutil.copytree(src, adapter)
    tar = model_card.deterministic_tar_gz(adapter, weights_dir / "adapter.tar.gz", "adapter")
    config.update({"selected_checkpoint": selected, "best_epoch": best_epoch, "epochs_done": len(done),
                   "optimizer_steps": state["step"], "stopped_by": state["stopped_by"],
                   "train_seconds": round(train_seconds, 1), "finished_utc": utc_iso(), "finished": True})
    write_json(cfg_path, config)
    curves.plot_dir(results, title, metric_name)
    card = model_card.write_card(results / "model-card.json", tag, base_model, train_seconds, best_epoch, [tar],
                                 {"method": a.method, "lora_rank": a.rank, "adapter_dir": "weights/adapter",
                                  "val": [{k: e[k] for k in ("epoch", "step", "val_loss", "val_metric")}
                                          for e in done]})
    print(f"[done] {state['step']} steps · {len(done)} epochs · {train_seconds / 60:.1f} min · "
          f"selected {selected} · {card['files'][0]['name']} {card['files'][0]['sha256'][:12]}", flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())
