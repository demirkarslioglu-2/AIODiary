import io
import json
import math
import os
import re
from pathlib import Path
from typing import Any

import numpy as np
import torch
import torch.nn as nn
import torch.nn.functional as F
from transformers import AutoModel, AutoTokenizer

DEFAULT_M2_DIR = r"H:\Drive'ım\AIODiary_M2\final_web_model_single_me5_8head"

# M2 model_config.json içindeki duygu anahtarları -> Web uygulamasındaki EmotionKey eşlemesi
M2_TO_WEB_KEY: dict[str, str] = {
    "anger": "anger",
    "stress_anxiety": "stressAnxiety",
    "fear_worry": "fearWorry",
    "sadness_depressive": "sadness",
    "loneliness": "loneliness",
    "death_anxiety": "deathAnxiety",
    "guilt": "guilt",
    "hope": "hope",
}

NEGATIVE_TAU = float(os.environ.get("AIODIARY_TAU_NEG", "0.65"))
HOPE_TAU = float(os.environ.get("AIODIARY_TAU_HOPE", "1.20"))
CONF_ALPHA = float(os.environ.get("AIODIARY_ALPHA", "1.00"))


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


def read_bytes_chunked(path: Path, chunk_size: int = 8 * 1024 * 1024) -> bytes:
    """Google Drive gibi sanal dosya sistemlerinde büyük tekil read() hatalarını önler."""
    buf = bytearray()
    with open(path, "rb") as f:
        while True:
            chunk = f.read(chunk_size)
            if not chunk:
                break
            buf.extend(chunk)
    return bytes(buf)


def confidence_weighted_pool(
    window_probs: np.ndarray,
    tau: float,
    alpha: float = CONF_ALPHA,
) -> tuple[np.ndarray, float, list[float], list[float], list[float]]:
    """
    window_probs: shape (W, 5) - Her pencere için 5'li olasılık vektörü.
    1) expected_1to5 (s_i) hesaplar.
    2) 1 - normalize_entropi (c_i) ile güven keskinliğini hesaplar.
    3) w_i = softmax((s_i / tau) + (alpha * c_i)) ağırlıklarıyla olasılık vektörlerini birleştirir.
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

    logits_w = (s_i / max(tau, 1e-6)) + (alpha * c_i)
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


class MultiLabel8HeadModel(nn.Module):
    def __init__(self, model_name: str, num_emotions: int = 8):
        super().__init__()
        self.encoder = AutoModel.from_pretrained(model_name)
        self.num_emotions = num_emotions
        self.dropout = nn.Dropout(0.1)
        self.head = nn.Linear(self.encoder.config.hidden_size, num_emotions * 5)

    def forward(self, input_ids: torch.Tensor, attention_mask: torch.Tensor) -> torch.Tensor:
        h = self.encoder(input_ids=input_ids, attention_mask=attention_mask).last_hidden_state.float()
        m = attention_mask.unsqueeze(-1).float()
        pooled = (h * m).sum(dim=1) / m.sum(dim=1).clamp(min=1e-9)
        return self.head(self.dropout(pooled)).view(-1, self.num_emotions, 5)


class M2EmotionPredictor:
    def __init__(self, model_dir: str | None = None):
        self.model_dir = Path(
            model_dir or os.environ.get("AIODIARY_MODEL_DIR", DEFAULT_M2_DIR)
        )
        config_path = self.model_dir / "model_config.json"
        if not config_path.exists():
            raise FileNotFoundError(
                f"model_config.json bulunamadı: {config_path}"
            )

        with open(config_path, "r", encoding="utf-8") as f:
            self.cfg = json.load(f)

        self.backbone: str = self.cfg["backbone"]
        self.prefix: str = self.cfg.get("prefix", "passage: ")
        self.max_length: int = int(self.cfg.get("max_length", 128))
        self.m2_emotions: list[str] = self.cfg["emotions"]
        n_folds = int(self.cfg.get("n_folds", 5))

        folds_env = os.environ.get("AIODIARY_FOLDS", "")
        if folds_env.strip():
            self.fold_indices = [int(x.strip()) for x in folds_env.split(",") if x.strip()]
        else:
            self.fold_indices = list(range(n_folds))

        self.device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
        self.tokenizer = AutoTokenizer.from_pretrained(self.backbone, use_fast=True)
        self.models: list[MultiLabel8HeadModel] = []
        self._load_all_folds()

    def _load_all_folds(self) -> None:
        ckpt_dir = self.model_dir / "checkpoints"
        for fold in self.fold_indices:
            ckpt_path = ckpt_dir / f"8head_fold_{fold}.pt"
            if not ckpt_path.exists():
                raise FileNotFoundError(f"Checkpoint bulunamadı: {ckpt_path}")

            model = MultiLabel8HeadModel(self.backbone, len(self.m2_emotions))
            raw_bytes = read_bytes_chunked(ckpt_path)
            state = torch.load(io.BytesIO(raw_bytes), map_location="cpu", weights_only=False)
            del raw_bytes
            model.load_state_dict(state)
            del state
            model = model.to(self.device).eval()
            self.models.append(model)

    @torch.inference_mode()
    def _predict_windows(self, windows: list[str]) -> np.ndarray:
        """
        Tüm pencereler için 5 fold ortalamalı (W, 8, 5) olasılık matrisi döndürür.
        """
        prefixed = [f"{self.prefix}{w}" for w in windows]
        enc = self.tokenizer(
            prefixed,
            truncation=True,
            max_length=self.max_length,
            padding=True,
            return_attention_mask=True,
            return_token_type_ids=False,
            return_tensors="pt",
        )
        ids = enc["input_ids"].to(self.device)
        mask = enc["attention_mask"].to(self.device)

        probs_sum = None
        for m in self.models:
            logits = m(ids, mask).float()  # (W, 8, 5)
            probs = F.softmax(logits, dim=-1).cpu().numpy()
            probs_sum = probs if probs_sum is None else (probs_sum + probs)

        return probs_sum / len(self.models)  # (W, 8, 5)

    def predict_journal(self, text: str) -> dict[str, Any]:
        windows = make_sliding_windows(text, window_size=2, stride=1)
        all_window_probs = self._predict_windows(windows)  # (W, 8, 5)
        num_w = len(windows)

        results: dict[str, Any] = {}
        for j, m2_emo in enumerate(self.m2_emotions):
            web_key = M2_TO_WEB_KEY[m2_emo]
            w_probs = all_window_probs[:, j, :]  # (W, 5)

            tau = HOPE_TAU if web_key == "hope" else NEGATIVE_TAU
            p_final, expected_score, window_weights, window_scores, window_confs = (
                confidence_weighted_pool(w_probs, tau=tau, alpha=CONF_ALPHA)
            )
            decimal_score = round(max(1.0, min(5.0, expected_score)), 1)
            argmax_score = int(np.argmax(p_final) + 1)

            results[web_key] = {
                "score": decimal_score,
                "opt_thresh_score": argmax_score,
                "expected": round(expected_score, 4),
                "probs": [round(float(x), 4) for x in p_final],
                "tau": tau,
                "window_weights": [round(w, 4) for w in window_weights],
                "window_scores": [round(s, 2) for s in window_scores],
                "window_confidences": [round(c, 3) for c in window_confs],
                "window_probs": [[round(float(x), 4) for x in row] for row in w_probs],
            }

        return {
            "emotions": results,
            "windows_count": num_w,
            "windows": windows,
            "models": [self.cfg.get("model_key", "multilabel_8head__me5_large")],
            "folds": [f"fold_{i}" for i in self.fold_indices],
        }
