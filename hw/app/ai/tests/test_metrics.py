"""metrics.py against the hand examples of ref/problems/*.md section 6."""
from fractions import Fraction

from ai.eval import metrics


def test_half_up():
    assert metrics.half_up(Fraction(2, 3), 3) == 0.667
    assert metrics.half_up(Fraction(1, 8), 2) == 0.13          # 0.125 -> 0.13 (half up, not banker's 0.12)
    assert metrics.half_up(Fraction(200, 3), 1) == 66.7
    assert metrics.half_up(Fraction(5, 8) * 100, 1) == 62.5
    assert metrics.half_up(Fraction(6665, 10000), 3) == 0.667  # exact half at the 4th decimal rounds up


def test_p07_hand_example():
    # 10 images: 4 truly positive (NH >= 1), 5 predicted positive, 3 of them truly positive
    truth_nh = [1, 2, 1, 1, 0, 0, 0, 0, 0, 0]
    pred_nh = [1, 1, 1, 0, 1, 1, 0, 0, 0, 0]
    rows = [{"answer": {"P": 5, "NH": p, "NM": 0, "NV": 0}, "truth": {"P": 5, "NH": t, "NM": 0, "NV": 0}}
            for t, p in zip(truth_nh, pred_nh)]
    m = metrics.metrics_07(rows)
    assert (m["tp"], m["fp"], m["fn"]) == (3, 2, 1)
    assert m["recall_no_hardhat"] == 0.750
    assert m["precision_no_hardhat"] == 0.600
    assert m["f1_no_hardhat"] == 0.667                          # 6 / 9
    assert m["status_agreement"] == 70.0                        # status = ALERT iff NH >= 1 here: 7 of 10 agree


def test_p07_null_answer_is_negative_and_disagrees():
    rows = [{"answer": None, "truth": {"P": 2, "NH": 1, "NM": 0, "NV": 0}},
            {"answer": None, "truth": {"P": 2, "NH": 0, "NM": 0, "NV": 0}}]
    m = metrics.metrics_07(rows)
    assert (m["tp"], m["fp"], m["fn"]) == (0, 0, 1)
    assert m["f1_no_hardhat"] == 0.0 and m["precision_no_hardhat"] == 0.0
    assert m["status_agreement"] == 0.0


def test_p02_hand_example():
    truth = ["neg", "neg", "neg", "neu", "neu", "pos", "pos", "q"]
    pred = ["neg", "neg", "neu", "neu", "neg", "pos", "neu", "q"]
    rows = [{"answer": {"label": p, "conf_pct": 90}, "truth": {"label": t}} for t, p in zip(truth, pred)]
    m = metrics.metrics_02(rows)
    pc = m["per_class"]
    assert (pc["neg"]["tp"], pc["neg"]["fp"], pc["neg"]["fn"], pc["neg"]["f1"]) == (2, 1, 1, 0.667)
    assert (pc["neu"]["tp"], pc["neu"]["fp"], pc["neu"]["fn"], pc["neu"]["f1"]) == (1, 2, 1, 0.400)
    assert (pc["pos"]["tp"], pc["pos"]["fp"], pc["pos"]["fn"], pc["pos"]["f1"]) == (1, 0, 1, 0.667)
    assert (pc["q"]["tp"], pc["q"]["fp"], pc["q"]["fn"], pc["q"]["f1"]) == (1, 0, 0, 1.000)
    # (2/3 + 2/5 + 2/3 + 1) / 4 = 41/60 = 0.68333 -> 0.683 (mean of unrounded values, rounded once)
    assert m["macro_f1"] == 0.683
    assert m["recall_neg"] == 0.667
    assert m["accuracy_pct"] == 62.5


def test_p02_null_and_unknown_label_are_fn_only():
    rows = [{"answer": None, "truth": {"label": "neg"}},
            {"answer": {"label": "xx", "conf_pct": 90}, "truth": {"label": "pos"}},
            {"answer": {"label": "pos", "conf_pct": 90}, "truth": {"label": "pos"}}]
    m = metrics.metrics_02(rows)
    assert m["per_class"]["neg"] == {"tp": 0, "fp": 0, "fn": 1, "f1": 0.0}
    assert m["per_class"]["pos"] == {"tp": 1, "fp": 0, "fn": 1, "f1": 0.667}
    assert set(m["per_class"]) == {"neg", "pos"}                 # only classes present in the truth
    assert m["macro_f1"] == 0.333
    assert m["accuracy_pct"] == 33.3


def test_p02_fp_of_class_absent_from_truth_counts_but_is_not_averaged():
    rows = [{"answer": {"label": "q", "conf_pct": 90}, "truth": {"label": "neg"}},
            {"answer": {"label": "neg", "conf_pct": 90}, "truth": {"label": "neg"}}]
    m = metrics.metrics_02(rows)
    assert list(m["per_class"]) == ["neg"]
    assert m["macro_f1"] == 0.667                                # neg: 2·1 / (2 + 0 + 1)


def test_p04_hand_example():
    t = {"category": "Apparel", "gender": "Men", "colour": "Navy Blue"}
    marks = [(1, 1, 1), (1, 1, 0), (1, 0, 1), (0, 1, 0)]
    rows = []
    for c, g, k in marks:
        a = {"category": " apparel " if c else "Footwear", "gender": "MEN" if g else "Women",
             "colour": "navy blue" if k else "Black", "conf_pct": 90, "desc_len": 30}
        rows.append({"answer": a, "truth": t})
    m = metrics.metrics_04(rows)
    assert (m["acc_category"], m["acc_gender"], m["acc_colour"]) == (75.0, 75.0, 50.0)
    assert m["acc_mean"] == 66.7


def test_p04_mean_from_unrounded():
    # 3 items: category 1/3 = 33.33.., gender 1/3, colour 1/3 -> rounded 33.3 each, mean of unrounded 33.33 -> 33.3
    # 6 items: 1/6 = 16.666.. (16.7), 2/6 = 33.33 (33.3), 2/6 -> mean (16.67+33.33+33.33)/3 = 27.78 -> 27.8
    # (rounded first would give (16.7+33.3+33.3)/3 = 27.77 -> 27.8 as well; check the exact fraction path instead)
    t = {"category": "A", "gender": "B", "colour": "C"}
    hit = {"category": "A", "gender": "B", "colour": "C", "conf_pct": 1, "desc_len": 1}
    miss = {"category": "x", "gender": "x", "colour": "x", "conf_pct": 1, "desc_len": 1}
    rows = [{"answer": hit, "truth": t}] + [{"answer": None, "truth": t}] * 2
    m = metrics.metrics_04(rows)
    assert m["acc_mean"] == 33.3 and m["acc_category"] == 33.3
    rows = [{"answer": dict(miss, category="A"), "truth": t},
            {"answer": dict(miss, gender="B", colour="C"), "truth": t},
            {"answer": dict(miss, gender="B", colour="C"), "truth": t}] + [{"answer": miss, "truth": t}] * 3
    m = metrics.metrics_04(rows)
    assert (m["acc_category"], m["acc_gender"], m["acc_colour"], m["acc_mean"]) == (16.7, 33.3, 33.3, 27.8)


def test_cli(tmp_path, capsys):
    import json
    p = tmp_path / "val.jsonl"
    truth = ["neg", "neg", "neg", "neu", "neu", "pos", "pos", "q"]
    pred = ["neg", "neg", "neu", "neu", "neg", "pos", "neu", "q"]
    p.write_text("".join(json.dumps({"id": str(i), "model": "trained", "answer": {"label": b, "conf_pct": 1},
                                     "truth": {"label": a}, "error": None}) + "\n"
                         for i, (a, b) in enumerate(zip(truth, pred))))
    out = metrics.main(["--problem", "02", str(p)])
    t = out["by_model"]["trained"]
    assert t["metrics"]["macro_f1"] == 0.683 and t["lines"] == 8


def test_cli_never_mixes_baseline_and_trained(tmp_path):
    """val_predictions.jsonl holds both models: each one is measured on its own rows only."""
    import json
    p = tmp_path / "val.jsonl"
    truth = ["neg", "neg", "neg", "neu", "neu", "pos", "pos", "q"]
    pred = ["neg", "neg", "neu", "neu", "neg", "pos", "neu", "q"]       # hand example: macro_f1 0.683
    rows = [{"id": str(i), "model": "trained", "answer": {"label": b, "conf_pct": 1}, "truth": {"label": a}}
            for i, (a, b) in enumerate(zip(truth, pred))]
    rows += [{"id": str(i), "model": "baseline", "answer": {"label": a, "conf_pct": 1}, "truth": {"label": a}}
             for i, a in enumerate(truth)]                              # all correct: macro_f1 1.0
    p.write_text("".join(json.dumps(r) + "\n" for r in rows))
    out = metrics.main(["--problem", "02", str(p)])["by_model"]
    assert out["trained"]["metrics"]["macro_f1"] == 0.683 and out["trained"]["metrics"]["n"] == 8
    assert out["baseline"]["metrics"]["macro_f1"] == 1.0 and out["baseline"]["metrics"]["n"] == 8
    only = metrics.main(["--problem", "02", str(p), "--model", "baseline"])["by_model"]
    assert list(only) == ["baseline"]


def _cells(r, w, p):
    return {"rbc": r, "wbc": w, "plt": p}


def test_p09_hand_example():
    truth = [(12, 1, 1), (9, 2, 0), (6, 1, 4), (15, 1, 2)]
    pred = [(11, 1, 1), (8, 1, 0), (7, 1, 3), (15, 1, 4)]
    m = metrics.metrics_09([{"answer": _cells(*a), "truth": _cells(*t)} for a, t in zip(pred, truth)])
    assert m["status_agreement"] == 50.0
    assert (m["wape_rbc"], m["wape_wbc"], m["wape_plt"], m["acc_wbc"]) == (7.1, 20.0, 42.9, 75.0)


def test_p09_null_answer_disagrees_and_counts_zero():
    rows = [{"answer": None, "truth": _cells(12, 1, 1)}, {"answer": _cells(12, 1, 1), "truth": _cells(12, 1, 1)}]
    m = metrics.metrics_09(rows)
    assert m["status_agreement"] == 50.0                       # null = status mismatch (even vs an OK truth)
    assert (m["wape_rbc"], m["wape_wbc"], m["wape_plt"], m["acc_wbc"]) == (50.0, 50.0, 50.0, 50.0)


def test_p06_hand_example():
    pairs = [("damaged", "damaged")] * 4 + [("damaged", "undamaged")] + [("undamaged", "damaged")] * 2 + \
        [("undamaged", "undamaged")] * 3                       # (truth, answer): TP 4, FN 1, FP 2, TN 3
    rows = [{"answer": {"label": a, "p_pct": 50, "summary_len": 3}, "truth": {"label": t}} for t, a in pairs]
    m = metrics.metrics_06(rows)
    assert (m["tp"], m["fn"], m["fp"], m["tn"]) == (4, 1, 2, 3)
    assert (m["recall_damaged"], m["precision_damaged"], m["f1_damaged"]) == (0.800, 0.667, 0.727)


def test_p06_null_answer_is_wrong():
    rows = [{"answer": None, "truth": {"label": "damaged"}}, {"answer": None, "truth": {"label": "undamaged"}},
            {"answer": {"label": "damaged", "p_pct": 90, "summary_len": 1}, "truth": {"label": "damaged"}}]
    m = metrics.metrics_06(rows)
    assert (m["tp"], m["fn"], m["fp"], m["tn"]) == (1, 1, 1, 0)
    assert m["f1_damaged"] == 0.5
