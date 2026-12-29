import json
import math
import os
import re
from pathlib import Path
from typing import Any

import numpy as np
import torch
import torch.nn as nn
from safetensors.torch import load as safetensors_load
from transformers import AutoConfig, AutoModel, AutoTokenizer

DEFAULT_STAGE6_DIR = r"H:\Drive'ım\AIODiary_M1\stage_6"

# Web uygulamasındaki EmotionKey -> Model eğitimindeki duygu etiketi eşlemesi
EMOTION_KEY_TO_LABEL: dict[str, str] = {
    "anger": "Öfke",
    "stressAnxiety": "Stres/kaygı",
    "fearWorry": "Korku/endişe",
    "sadness": "Üzüntü/depresif duygular",
    "loneliness": "Yalnızlık",
    "deathAnxiety": "Ölüm anksiyetesi",
    "guilt": "Suçluluk",
    "hope": "Umut",
}

NEGATIVE_TAU = float(os.environ.get("AIODIARY_TAU_NEG", "0.85"))
HOPE_TAU = float(os.environ.get("AIODIARY_TAU_HOPE", "1.60"))
MAX_LEN = int(os.environ.get("AIODIARY_MAX_LEN", "256"))


def split_sentences(text: str) -> list[str]:
    """Metni noktalama ve satır sonlarına göre temiz cümlelere böler."""
    cleaned = re.sub(r"\s+", " ", text.strip())
    if not cleaned:
        return []
    parts = re.split(r"(?<=[.!?…])\s+", cleaned)
    sentences = [p.strip() for p in parts if p.strip()]
    return sentences if sentences else [cleaned]


def make_sliding_windows(text: str, window_size: int = 2, stride: int = 1) -> list[str]:
    """
    Metni 2 cümlelik örtüşmeli (sliding window) pencerelere böler.
    1-2 cümlelik kısa metinlerde tek pencere döndürür.
    """
    sentences = split_sentences(text)
    if len(sentences) <= window_size:
        return [" ".join(sentences)] if sentences else [text.strip()]

    windows: list[str] = []
    for i in range(0, len(sentences) - window_size + 1, stride):
        windows.append(" ".join(sentences[i : i + window_size]))
    return windows


def mean_pool(last_hidden_state: torch.Tensor, attention_mask: torch.Tensor) -> torch.Tensor:
    mask = attention_mask.unsqueeze(-1).expand(last_hidden_state.size()).float()
    summed = torch.sum(last_hidden_state * mask, dim=1)
    counts = torch.clamp(mask.sum(dim=1), min=1e-9)
    return summed / counts


def read_bytes_chunked(path: Path, chunk_size: int = 8 * 1024 * 1024) -> bytes:
    """Google Drive gibi sanal dosya sistemlerinde tek seferde büyük read() hatalarını önler."""
    buf = bytearray()
    with open(path, "rb") as f:
        while True:
            chunk = f.read(chunk_size)
            if not chunk:
                break
            buf.extend(chunk)
    return bytes(buf)


def load_head_module(head_path: Path, hidden_size: int, num_classes: int = 5) -> nn.Module:
    obj: Any = torch.load(str(head_path), map_location="cpu", weights_only=False)
    if isinstance(obj, nn.Module):
        obj.eval()
        return obj.float()

    head = nn.Linear(hidden_size, num_classes)
    if isinstance(obj, dict):
        # Bazı checkpoint'ler {"weight": ..., "bias": ...} veya {"head.weight": ...} olabilir
        state = {}
        for k, v in obj.items():
            clean_k = k.replace("head.", "").replace("classifier.", "")
            if clean_k in ("weight", "bias"):
                state[clean_k] = v.float() if torch.is_tensor(v) else v
        if state:
            head.load_state_dict(state, strict=False)
        else:
            head.load_state_dict(obj, strict=False)
    head.eval()
    return head


def apply_opt_thresh(expected_score: float, thresholds: list[float]) -> int:
    """thresholds_1_to_5_raw_opt ([t1, t2, t3, t4]) ile 1..5 sınıfına dönüştürür."""
    score = 1
    for t in thresholds:
        if expected_score >= t:
            score += 1
    return max(1, min(5, score))


def confidence_weighted_pool(
    window_probs: np.ndarray,
    tau: float,
) -> tuple[np.ndarray, float, list[float], list[float], list[float]]:
    """
    window_probs: shape (W, 5) - Her pencere için 3 modelin eşit ortalamalı 5'li olasılık vektörü.
    1) expected_1to5 (s_i) hesaplar.
    2) 1 - normalize_entropi (c_i) ile güven keskinliğini hesaplar.
    3) w_i = softmax((s_i * c_i) / tau) ağırlıklarıyla olasılık vektörlerini birleştirir.
    """
    scores_axis = np.array([1.0, 2.0, 3.0, 4.0, 5.0], dtype=np.float64)
    s_i = window_probs @ scores_axis  # (W,)

    eps = 1e-12
    p_safe = np.clip(window_probs, eps, 1.0)
    entropy = -np.sum(p_safe * np.log(p_safe), axis=1)
    norm_entropy = entropy / math.log(5.0)
    c_i = np.clip(1.0 - norm_entropy, 0.0, 1.0)

    if window_probs.shape[0] == 1:
        p_final = window_probs[0]
        s_final = float(s_i[0])
        return p_final, s_final, [1.0], [float(s_i[0])], [float(c_i[0])]

    logits_w = (s_i * c_i) / max(tau, 1e-6)
    logits_w = logits_w - np.max(logits_w)
    exp_w = np.exp(logits_w)
    weights = exp_w / np.sum(exp_w)

    p_final = np.sum(weights[:, None] * window_probs, axis=0)
    p_final = p_final / np.sum(p_final)
    s_final = float(np.sum(p_final * scores_axis))
    return (
        p_final,
        s_final,
        [float(w) for w in weights],
        [float(s) for s in s_i],
        [float(c) for c in c_i],
    )


class Stage6EnsemblePredictor:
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
        self.thresholds: list[float] = self.deploy_cfg["thresholds_1_to_5_raw_opt"]

        folds_env = os.environ.get("AIODIARY_FOLDS", "0,1,2,3,4")
        self.folds = [f"fold_{x.strip()}" for x in folds_env.split(",") if x.strip()]

        self.device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
        self.loaded_models: dict[str, list[tuple[Any, nn.Module, nn.Module]]] = {}
        self._load_all_models()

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
                    # Google Drive (H:\Drive'ım) gibi sanal dosya sistemleri mmap ve tek seferde
                    # büyük read() desteklemediği için dosyayı 8 MB parçalarla okuyoruz.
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
    def _predict_windows_for_model(
        self, model_key: str, queries: list[str], texts: list[str]
    ) -> np.ndarray:
        """
        Bir modelin tüm OOF fold'ları üzerinden (N, 5) olasılık ortalamasını döndürür.
        """
        fold_probs = []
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
            probs = torch.softmax(logits, dim=-1).cpu().numpy()
            fold_probs.append(probs)

        return np.mean(fold_probs, axis=0)  # (N, 5)

    def predict_journal(self, text: str) -> dict[str, Any]:
        windows = make_sliding_windows(text, window_size=2, stride=1)
        emotion_keys = list(EMOTION_KEY_TO_LABEL.keys())

        # Her (pencere, duygu) çifti için batch oluştur: toplam W * 8 örnek
        queries: list[str] = []
        window_texts: list[str] = []
        for key in emotion_keys:
            label = EMOTION_KEY_TO_LABEL[key]
            q = f"Hedef duygu: {label}"
            for w_text in windows:
                queries.append(q)
                window_texts.append(w_text)

        # 3 modelin eşit ağırlıklı 5'li olasılık vektörünü al
        ensemble_probs = np.zeros((len(queries), 5), dtype=np.float64)
        total_w = sum(self.model_weights[m] for m in self.models_list)
        for model_key in self.models_list:
            w = self.model_weights[model_key] / total_w
            m_probs = self._predict_windows_for_model(model_key, queries, window_texts)
            ensemble_probs += w * m_probs

        # Her duygu için pencereleri güven destekli pik ile birleştir + OptThresh uygula
        results: dict[str, Any] = {}
        num_w = len(windows)
        for idx, key in enumerate(emotion_keys):
            start = idx * num_w
            end = start + num_w
            w_probs = ensemble_probs[start:end]  # (W, 5)

            tau = HOPE_TAU if key == "hope" else NEGATIVE_TAU
            p_final, expected_score, window_weights, window_scores, window_confs = confidence_weighted_pool(
                w_probs, tau=tau
            )
            discrete_score = apply_opt_thresh(expected_score, self.thresholds)
            decimal_score = round(max(1.0, min(5.0, expected_score)), 1)

            results[key] = {
                "score": decimal_score,
                "opt_thresh_score": discrete_score,
                "expected": round(expected_score, 4),
                "probs": [round(float(x), 4) for x in p_final],
                "tau": tau,
                "window_weights": [round(w, 4) for w in window_weights],
                "window_scores": [round(s, 2) for s in window_scores],
                "window_confidences": [round(c, 3) for c in window_confs],
            }

        return {
            "emotions": results,
            "windows_count": num_w,
            "windows": windows,
            "thresholds": self.thresholds,
            "models": self.models_list,
            "folds": self.folds,
        }
