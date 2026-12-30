import json
import os
from pathlib import Path
from typing import Any

import numpy as np
import torch
from safetensors.torch import load as safetensors_load
from transformers import AutoConfig, AutoModel, AutoTokenizer

from inference import (
    CONF_ALPHA,
    DEFAULT_STAGE6_DIR,
    EMOTION_KEY_TO_LABEL,
    HOPE_TAU,
    MAX_LEN,
    NEGATIVE_TAU,
    apply_opt_thresh,
    confidence_weighted_pool,
    load_head_module,
    make_sliding_windows,
    mean_pool,
    read_bytes_chunked,
)


class Stage6FourMethodComparator:
    def __init__(self, stage6_dir: str | None = None):
        self.stage6_dir = Path(
            stage6_dir or os.environ.get("AIODIARY_MODEL_DIR", DEFAULT_STAGE6_DIR)
        )
        config_path = self.stage6_dir / "tables" / "stage6_final_deployment_config.json"
        if not config_path.exists():
            raise FileNotFoundError(
                f"stage6_final_deployment_config.json bulunamadı: {config_path}"
            )

        with open(config_path, "r", encoding="utf-8") as f:
            self.deploy_cfg = json.load(f)

        self.models_list: list[str] = self.deploy_cfg["models"]
        self.model_weights: dict[str, float] = self.deploy_cfg["weights"]
        self.temps: dict[str, float] = self.deploy_cfg["temperature_global_fit_on_oof642"]
        self.thresh_raw: list[float] = self.deploy_cfg["thresholds_1_to_5_raw_opt"]
        self.thresh_tc: list[float] = self.deploy_cfg["thresholds_1_to_5_tempcal_opt"]

        folds_env = os.environ.get("AIODIARY_FOLDS", "0,1,2,3,4")
        self.folds = [f"fold_{x.strip()}" for x in folds_env.split(",") if x.strip()]

        self.device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
        self.loaded_models: dict[str, list[tuple[Any, torch.nn.Module, torch.nn.Module]]] = {}
        print(f"Modeller yükleniyor (cihaz: {self.device}, foldlar: {self.folds})...")
        self._load_all_models()
        print("Tüm modeller hazır!\n")

    def _load_all_models(self) -> None:
        oof_root = self.stage6_dir / "models_800_oof"
        for model_key in self.models_list:
            fold_items = []
            for fold_name in self.folds:
                fold_dir = oof_root / model_key / fold_name
                if not fold_dir.exists():
                    raise FileNotFoundError(f"Model fold klasörü bulunamadı: {fold_dir}")

                tokenizer = AutoTokenizer.from_pretrained(str(fold_dir))
                sf_path = fold_dir / "model.safetensors"
                if sf_path.exists():
                    config = AutoConfig.from_pretrained(str(fold_dir))
                    raw_bytes = read_bytes_chunked(sf_path)
                    state_dict = safetensors_load(raw_bytes)
                    del raw_bytes
                    encoder = AutoModel.from_config(config)
                    encoder.load_state_dict(state_dict, strict=False)
                    del state_dict
                else:
                    encoder = AutoModel.from_pretrained(str(fold_dir))
                encoder.to(self.device)
                encoder.eval()

                hidden_size = int(encoder.config.hidden_size)
                head = load_head_module(fold_dir / "head.pt", hidden_size=hidden_size)
                head.to(self.device)
                head.eval()

                fold_items.append((tokenizer, encoder, head))
            self.loaded_models[model_key] = fold_items

    @torch.inference_mode()
    def _predict_raw_and_tempcal_for_model(
        self, model_key: str, queries: list[str], texts: list[str]
    ) -> tuple[np.ndarray, np.ndarray]:
        temp = float(self.temps[model_key])
        fold_raw_probs = []
        fold_tc_probs = []

        for tokenizer, encoder, head in self.loaded_models[model_key]:
            enc = tokenizer(
                queries,
                texts,
                truncation=True,
                max_length=MAX_LEN,
                padding=True,
                return_tensors="pt",
            )
            input_ids = enc["input_ids"].to(self.device)
            attention_mask = enc["attention_mask"].to(self.device)

            outputs = encoder(input_ids=input_ids, attention_mask=attention_mask)
            pooled = mean_pool(outputs.last_hidden_state, attention_mask).float()
            logits = head(pooled)

            probs_raw = torch.softmax(logits, dim=-1).cpu().numpy()
            probs_tc = torch.softmax(logits / temp, dim=-1).cpu().numpy()
            fold_raw_probs.append(probs_raw)
            fold_tc_probs.append(probs_tc)

        return np.mean(fold_raw_probs, axis=0), np.mean(fold_tc_probs, axis=0)

    def compare_text(self, text: str) -> dict[str, Any]:
        windows = make_sliding_windows(text, window_size=2, stride=1)
        emotion_keys = list(EMOTION_KEY_TO_LABEL.keys())

        queries: list[str] = []
        window_texts: list[str] = []
        for key in emotion_keys:
            label = EMOTION_KEY_TO_LABEL[key]
            q = f"Hedef duygu: {label}"
            for w_text in windows:
                queries.append(q)
                window_texts.append(w_text)

        ens_raw = np.zeros((len(queries), 5), dtype=np.float64)
        ens_tc = np.zeros((len(queries), 5), dtype=np.float64)
        total_w = sum(self.model_weights[m] for m in self.models_list)

        for model_key in self.models_list:
            w = self.model_weights[model_key] / total_w
            p_raw, p_tc = self._predict_raw_and_tempcal_for_model(
                model_key, queries, window_texts
            )
            ens_raw += w * p_raw
            ens_tc += w * p_tc

        rows = []
        num_w = len(windows)
        for idx, key in enumerate(emotion_keys):
            label = EMOTION_KEY_TO_LABEL[key]
            start = idx * num_w
            end = start + num_w
            tau = HOPE_TAU if key == "hope" else NEGATIVE_TAU

            _, exp_raw, _, _, _ = confidence_weighted_pool(
                ens_raw[start:end], tau=tau, alpha=CONF_ALPHA
            )
            _, exp_tc, _, _, _ = confidence_weighted_pool(
                ens_tc[start:end], tau=tau, alpha=CONF_ALPHA
            )

            rows.append(
                {
                    "key": key,
                    "label": label,
                    "raw_1dec": round(max(1.0, min(5.0, exp_raw)), 1),
                    "raw_exact": round(exp_raw, 4),
                    "raw_opt_thresh": apply_opt_thresh(exp_raw, self.thresh_raw),
                    "tempcal_1dec": round(max(1.0, min(5.0, exp_tc)), 1),
                    "tempcal_exact": round(exp_tc, 4),
                    "tempcal_opt_thresh": apply_opt_thresh(exp_tc, self.thresh_tc),
                }
            )

        return {"windows": windows, "rows": rows}


def read_multiline_input() -> str:
    print("\n" + "=" * 78)
    print("Günlük metnini girin (analiz için boş satır bırakıp Enter'a basın, çıkmak için 'q'):")
    lines = []
    while True:
        try:
            line = input()
        except EOFError:
            break
        if not lines and line.strip().lower() == "q":
            return "q"
        if line.strip() == "" and lines:
            break
        if line.strip() != "":
            lines.append(line)
    return " ".join(lines).strip()


def main():
    comparator = Stage6FourMethodComparator()

    while True:
        text = read_multiline_input()
        if text == "q":
            print("Çıkılıyor...")
            break
        if not text:
            continue

        result = comparator.compare_text(text)
        windows = result["windows"]
        rows = result["rows"]

        print(f"\n--- SLIDING WINDOWS ({len(windows)} pencere) ---")
        for i, w in enumerate(windows, start=1):
            print(f"[{i}] {w}")

        print("\n--- 4 YÖNTEM KARŞILAŞTIRMASI ---")
        header = (
            f"{'Duygu':<26} | {'Raw':>8} | {'Raw+OptTh':>9} | "
            f"{'TempCal':>8} | {'TC+OptTh':>9}"
        )
        print(header)
        print("-" * len(header))
        for r in rows:
            print(
                f"{r['label']:<26} | "
                f"{r['raw_1dec']:>6.1f}/5 | "
                f"{r['raw_opt_thresh']:>7}/5 | "
                f"{r['tempcal_1dec']:>6.1f}/5 | "
                f"{r['tempcal_opt_thresh']:>7}/5"
            )


if __name__ == "__main__":
    main()
