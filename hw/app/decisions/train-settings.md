Use one GPU (cuda:0) and the original 128 × 128 images with no `--image-size`. The setting is in `/workspace/plans/id16b/app/decisions/train-settings.md` and is the one Answer 1 describes:
- **Data:** all 4,000 training images (ranks 401–2,400 of each label) and all 500 validation images (ranks 2,401–2,650 of each label).
- **LoRA:** bf16, r 16, alpha 32, dropout 0.05, on the language-model q/k/v/o and gate/up/down layers only (`LORA_TARGET_VL`). The vision encoder stays frozen.
- **Optimiser:** learning rate 2e-4, `--warmup 25` steps.
- **Batch:** micro 8 × accumulation 2, which is 16 rows per step and 250 steps per epoch.
- **Run:** 3 epochs, `--max-minutes 50 --reserve-s 120`, `--ckpt-every 50`.
- **Checkpoint:** keep the epoch with the highest validation `f1_damaged`; on a tie, the lower `val_loss` wins.
- **Time:** about 30 minutes expected and at most 50 because of the hard stop. These times are estimates, not measured.