# StormEye serving and load configuration check

| Check | Result |
| --- | --- |
| GPU NGINX c1/c2/c3 rendering | PASS: renderer generates all three configurations; c1/c2 use 127.0.0.1:8001, c3 uses 8001 and 8002 with least_conn. NGINX syntax is checked by the AI test suite. |
| Body size and POST failover | PASS: GPU and mock configurations specify `client_max_body_size 32m` and Track B `proxy_next_upstream error timeout non_idempotent`; streaming buffering is off. |
| API key | PASS: GPU rendered configuration includes a separate private runtime map, with no key literal in the saved configs; the mock repository template contains an environment placeholder, not a real key. The mock image substitutes the key into its runtime config. |
| Model and replicas | PASS (configuration): problem 06 selects Qwen/Qwen3-VL-2B-Instruct and LoRA `trained`; c1 has one sequence on GPU 0, c2 uses continuous batching on GPU 0, c3 uses GPU 0 :8001 and GPU 1 :8002. GPU execution remains unverified. |
| Load levels and duration | PASS: Track B levels 1, 2, 4, 8, 16, 32, 64, 128, 256, 512; 10 s warm-up, 60 s measurement, 60 s timeout and stop after two consecutive failures. |
| StormEye SLO and request | PASS: `max_tokens=128`; p95 TTFT ≤ 2000 ms, p5 speed ≥ 15 tokens/s, error rate < 1%; streaming requests use the problem's prompt and images. These are configured thresholds, not measured GPU results. |
| Failover accounting | PASS: actual stop time determines whether a request started before second 30 was in flight; such requests count in [30,40), with remaining requests bucketed by start time. Boundary and early-stop cases are tested. |
| AI tests | PARTIAL: initial suite 207 passed / 10 skipped; after changes focused serving tests 31 passed. Two full reruns each reported 210 passed / 5 skipped / 2 failed in cluster port tests amid concurrent listeners on the shared ports; a clean full rerun is still needed. |

The real GPU benchmark, capacity, and failover evidence require an actual rented 2-GPU node; no performance result is asserted here.
