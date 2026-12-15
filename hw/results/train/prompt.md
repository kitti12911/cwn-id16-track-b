# StormEye (problem 06) · prompt

One prompt for the Baseline (base model, no adapter), the trained LoRA and the serving benchmark
(web dispatcher, `ai/eval/run_eval.py`, `ai/loadgen/loadgen.py`, `ai/train/train_lora.py`).

- Model: `Qwen/Qwen3-VL-2B-Instruct` (baseline = served as `baseline`, trained = LoRA served as `trained`)
- Decoding: `temperature = 0` · `max_tokens = 128` · `logprobs = true` · `top_logprobs = 1`
- Main field: `label` (conf_pct from its token logprobs) · p_pct = conf_pct (damaged) or 100 − conf_pct (undamaged)
- image_size: original file (128 × 128), no resize · the Qwen3-VL processor scales small images up itself (same in training and vLLM)
- System prompt SHA-256: `2b8b8ab883c3bf52d0d17e4e9110177fd9b9d2972c4d9418ece0c780bb5fc1f7`

## System prompt

```text
You assess one satellite image of buildings taken after a hurricane.
Answer with exactly one JSON object and nothing else, fields in this order:
{"label": "...", "summary_th": "..."}
label: damaged (buildings are damaged or flooded) or undamaged (buildings are not damaged).
summary_th: one short sentence in Thai that describes what the image shows.
```

## User message

```json
[
  {
    "type": "image_url",
    "image_url": {
      "url": "data:image/jpeg;base64,<original image bytes>"
    }
  },
  {
    "type": "text",
    "text": "Assess this satellite image and answer with the JSON object."
  }
]
```

## Expected reply

```json
{"label": "damaged", "summary_th": "..."}
```
