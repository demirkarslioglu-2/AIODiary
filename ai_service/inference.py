"""
AIODiary M2 — 4'lü Eşit Ağırlıklı Ensemble + Temperature Scaling + ev_opt_cuts
Referans: AIODiary M2 Web Sitesi Entegrasyon ve Final Model Konfigürasyonu (datas_v3_final)

Modeller (ağırlık 0.25 x 4):
1. pairwise_5cls__std_ce__me5_large         (T = 2.6444, prefix = "passage: ")
2. hierarchical_2stage__std_ce__xlmr_large  (T = 1.4798, prefix = "")
3. pairwise_5cls__std_ce__xlmr_large        (T = 2.1129, prefix = "")
4. multilabel_8head__cw_ordinal__me5_large  (T = 1.0618, prefix = "passage: ")

VRAM güvenliği (24 GB L4):
25 adet ~2.24 GB checkpoint'i aynı anda GPU'da tutmak yerine her fold sırayla GPU'ya
yüklenir, tüm pencerelerin logit'i alınır ve bellek anında boşaltılır.
"""

from __future__ import annotations

import gc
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

DEFAULT_TOP4_DIR = r"H:\Drive'ım\AIODiary_M2\stage_4_oof_top4"
DEFAULT_PARAMS_PATH = str(Path(__file__).resolve().parent / "postprocessing_params.json")

M2_EMOTIONS: list[str] = [
    "anger",
    "stress_anxiety",
    "fear_worry",
    "sadness_depressive",
    "loneliness",
    "death_anxiety",
    "guilt",
    "hope",
]

M2_LABELS_TR: dict[str, str] = {
    "anger": "Öfke",
    "stress_anxiety": "Stres/kaygı",
    "fear_worry": "Korku/endişe",
    "sadness_depressive": "Üzüntü/depresif duygular",
    "loneliness": "Yalnızlık",
    "death_anxiety": "Ölüm anksiyetesi",
    "guilt": "Suçluluk",
    "hope": "Umut",
}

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

ENSEMBLE_SPECS: list[dict[str, Any]] = [
    {
        "run_id": "pairwise_5cls__std_ce__me5_large",
        "backbone": "intfloat/multilingual-e5-large",
        "arch": "pairwise_5cls",
        "prefix": "passage: ",
        "weight": 0.25,
        "default_temp": 2.6444,
    },
    {
        "run_id": "hierarchical_2stage__std_ce__xlmr_large",
        "backbone": "xlm-roberta-large",
        "arch": "hierarchical_2stage",
        "prefix": "",
        "weight": 0.25,
        "default_temp": 1.4798,
    },
    {
        "run_id": "pairwise_5cls__std_ce__xlmr_large",
        "backbone": "xlm-roberta-large",
        "arch": "pairwise_5cls",
        "prefix": "",
        "weight": 0.25,
        "default_temp": 2.1129,
    },
    {
        "run_id": "multilabel_8head__cw_ordinal__me5_large",
        "backbone": "intfloat/multilingual-e5-large",
        "arch": "multilabel_8head",
        "prefix": "passage: ",
        "weight": 0.25,
        "default_temp": 1.0618,
    },
]

# Düşük gecikme gerektiğinde PDF'te önerilen 2'li yedek kombo
FAST2_IDS = {
    "pairwise_5cls__std_ce__xlmr_large",
    "multilabel_8head__cw_ordinal__me5_large",
}

NEGATIVE_TAU = float(os.environ.get("AIODIARY_TAU_NEG", "0.65"))
HOPE_TAU = float(os.environ.get("AIODIARY_TAU_HOPE", "1.20"))
CONF_ALPHA = float(os.environ.get("AIODIARY_ALPHA", "1.00"))
MAX_LENGTH = int(os.environ.get("AIODIARY_MAX_LENGTH", "256"))
PAIRWISE_FORMAT = os.environ.get("AIODIARY_PAIRWISE_FORMAT", "pair")  # "pair" veya "concat"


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


def np_softmax(x: np.ndarray, axis: int = -1) -> np.ndarray:
    x_shift = x - np.max(x, axis=axis, keepdims=True)
    e = np.exp(x_shift)
    return e / np.sum(e, axis=axis, keepdims=True)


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


class EncoderLinearHead(nn.Module):
    """
    stage_4_oof_top4 içindeki tüm modellerin ortak katman yapısı:
      encoder (AutoModel) + mean pooling + dropout(0.1) + head (Linear(hidden, out_dim))
    """

    def __init__(self, model_name: str, out_dim: int):
        super().__init__()
        self.encoder = AutoModel.from_pretrained(model_name)
        self.dropout = nn.Dropout(0.1)
        self.head = nn.Linear(self.encoder.config.hidden_size, out_dim)

    def forward(self, input_ids: torch.Tensor, attention_mask: torch.Tensor) -> torch.Tensor:
        h = self.encoder(input_ids=input_ids, attention_mask=attention_mask).last_hidden_state.float()
        m = attention_mask.unsqueeze(-1).float()
        pooled = (h * m).sum(dim=1) / m.sum(dim=1).clamp(min=1e-9)
        return self.head(self.dropout(pooled))


def _load_state_dict(ckpt_path: Path) -> dict[str, Any]:
    raw_bytes = read_bytes_chunked(ckpt_path)
    state = torch.load(io.BytesIO(raw_bytes), map_location="cpu", weights_only=False)
    del raw_bytes
    if isinstance(state, dict) and "state_dict" in state:
        state = state["state_dict"]
    return state


class M2EmotionPredictor:
    """
    Yeni 4'lü Eşit Ağırlıklı Ensemble (stage_4_oof_top4) çıkarım sınıfı.
    Geriye dönük uyumluluk için sınıf adı M2EmotionPredictor olarak korunmuştur.
    """

    def __init__(self, model_dir: str | None = None, params_path: str | None = None):
        self.model_dir = Path(
            model_dir or os.environ.get("AIODIARY_MODEL_DIR", DEFAULT_TOP4_DIR)
        )
        self.params_path = Path(
            params_path or os.environ.get("AIODIARY_PARAMS_PATH", DEFAULT_PARAMS_PATH)
        )
        if not self.params_path.exists():
            alt_params = self.model_dir / "eval_postprocessing" / "postprocessing_params.json"
            if alt_params.exists():
                self.params_path = alt_params
            else:
                raise FileNotFoundError(
                    f"postprocessing_params.json bulunamadı: {self.params_path}"
                )

        with open(self.params_path, "r", encoding="utf-8") as f:
            self.params = json.load(f)

        self.temperatures: dict[str, float] = self.params.get("model_temperatures", {})
        self.ev_opt_cuts: dict[str, list[float]] = self.params.get("ev_opt_cuts_qwk", {})
        self.opt_thresholds_ts_all: dict[str, float] = self.params.get("opt_thresholds_ts_all", {})

        mode = os.environ.get("AIODIARY_ENSEMBLE_MODE", "top4").strip().lower()
        if mode == "fast2":
            self.specs = [
                {**s, "weight": 0.50}
                for s in ENSEMBLE_SPECS
                if s["run_id"] in FAST2_IDS
            ]
        else:
            self.specs = [dict(s) for s in ENSEMBLE_SPECS]

        folds_env = os.environ.get("AIODIARY_FOLDS", "")
        if folds_env.strip():
            self.fold_indices = [int(x.strip()) for x in folds_env.split(",") if x.strip()]
        else:
            self.fold_indices = list(range(5))

        self.device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
        self.tokenizers: dict[str, Any] = {}
        self.cfg = {
            "model_key": "ensemble_top4" if mode != "fast2" else "ensemble_fast2",
            "models": [s["run_id"] for s in self.specs],
            "ensemble_mode": mode,
        }

    def _get_tokenizer(self, backbone: str):
        if backbone not in self.tokenizers:
            self.tokenizers[backbone] = AutoTokenizer.from_pretrained(backbone, use_fast=True)
        return self.tokenizers[backbone]

    def _cleanup_gpu(self, *objs: Any) -> None:
        for obj in objs:
            try:
                if hasattr(obj, "to"):
                    obj.to("cpu")
            except Exception:
                pass
            del obj
        gc.collect()
        if torch.cuda.is_available():
            torch.cuda.empty_cache()

    @torch.inference_mode()
    def _run_multilabel_8head(
        self,
        spec: dict[str, Any],
        windows: list[str],
        progress_cb=None,
        model_idx: int = 1,
        total_models: int = 4,
    ) -> np.ndarray:
        """Döndürür: 5-fold ortalama logits, shape (W, 8, 5)."""
        tok = self._get_tokenizer(spec["backbone"])
        prefixed = [f"{spec['prefix']}{w}" for w in windows]
        enc = tok(
            prefixed,
            truncation=True,
            max_length=MAX_LENGTH,
            padding=True,
            return_attention_mask=True,
            return_token_type_ids=False,
            return_tensors="pt",
        )
        ids = enc["input_ids"].to(self.device)
        mask = enc["attention_mask"].to(self.device)

        logits_sum = None
        model_root = self.model_dir / spec["run_id"]
        # Model iskeletini yalnızca 1 kez oluştur (5 fold için tekrar from_pretrained çağrılmaz)
        model = EncoderLinearHead(spec["backbone"], out_dim=len(M2_EMOTIONS) * 5).to(self.device).eval()

        try:
            for f_idx, fold in enumerate(self.fold_indices, start=1):
                if progress_cb:
                    progress_cb(
                        f"M2 puanlıyor: Model {model_idx}/{total_models} ({spec['run_id']}) — Fold {f_idx}/{len(self.fold_indices)}"
                    )
                ckpt = model_root / f"fold_{fold}" / "best_model.pt"
                if not ckpt.exists():
                    raise FileNotFoundError(f"Checkpoint bulunamadı: {ckpt}")
                state = _load_state_dict(ckpt)
                model.load_state_dict(state)
                del state

                lg = model(ids, mask).view(len(windows), len(M2_EMOTIONS), 5).cpu().numpy()
                logits_sum = lg if logits_sum is None else (logits_sum + lg)
        finally:
            self._cleanup_gpu(model)

        return logits_sum / len(self.fold_indices)

    @torch.inference_mode()
    def _run_pairwise_5cls(
        self,
        spec: dict[str, Any],
        windows: list[str],
        progress_cb=None,
        model_idx: int = 1,
        total_models: int = 4,
    ) -> np.ndarray:
        """Her (pencere, duygu) çifti için 5-fold ortalama logits, shape (W, 8, 5)."""
        tok = self._get_tokenizer(spec["backbone"])
        prefix = spec["prefix"]
        num_w = len(windows)
        num_e = len(M2_EMOTIONS)

        texts_a: list[str] = []
        texts_b: list[str] = []
        for w in windows:
            for emo in M2_EMOTIONS:
                label_tr = M2_LABELS_TR[emo]
                if PAIRWISE_FORMAT == "concat":
                    texts_a.append(f"{prefix}Duygu: {label_tr} | Metin: {w}")
                else:
                    texts_a.append(f"{prefix}{label_tr}")
                    texts_b.append(f"{prefix}{w}")

        if PAIRWISE_FORMAT == "concat":
            enc = tok(
                texts_a,
                truncation=True,
                max_length=MAX_LENGTH,
                padding=True,
                return_attention_mask=True,
                return_token_type_ids=False,
                return_tensors="pt",
            )
        else:
            enc = tok(
                texts_a,
                texts_b,
                truncation=True,
                max_length=MAX_LENGTH,
                padding=True,
                return_attention_mask=True,
                return_token_type_ids=False,
                return_tensors="pt",
            )

        ids_all = enc["input_ids"]
        mask_all = enc["attention_mask"]
        batch_size = int(os.environ.get("AIODIARY_PAIRWISE_BATCH", "16"))

        logits_sum = None
        model_root = self.model_dir / spec["run_id"]
        # Model iskeletini yalnızca 1 kez oluştur (5 fold için tekrar from_pretrained çağrılmaz)
        model = EncoderLinearHead(spec["backbone"], out_dim=5).to(self.device).eval()

        try:
            for f_idx, fold in enumerate(self.fold_indices, start=1):
                if progress_cb:
                    progress_cb(
                        f"M2 puanlıyor: Model {model_idx}/{total_models} ({spec['run_id']}) — Fold {f_idx}/{len(self.fold_indices)}"
                    )
                ckpt = model_root / f"fold_{fold}" / "best_model.pt"
                if not ckpt.exists():
                    raise FileNotFoundError(f"Checkpoint bulunamadı: {ckpt}")
                state = _load_state_dict(ckpt)
                model.load_state_dict(state)
                del state

                chunks: list[np.ndarray] = []
                for start in range(0, ids_all.size(0), batch_size):
                    b_ids = ids_all[start : start + batch_size].to(self.device)
                    b_mask = mask_all[start : start + batch_size].to(self.device)
                    chunks.append(model(b_ids, b_mask).cpu().numpy())

                lg = np.concatenate(chunks, axis=0).reshape(num_w, num_e, 5)
                logits_sum = lg if logits_sum is None else (logits_sum + lg)
        finally:
            self._cleanup_gpu(model)

        return logits_sum / len(self.fold_indices)

    @torch.inference_mode()
    def _run_hierarchical_2stage(
        self,
        spec: dict[str, Any],
        windows: list[str],
        progress_cb=None,
        model_idx: int = 1,
        total_models: int = 4,
    ) -> np.ndarray:
        """
        Her fold için best_presence.pt (8, 2) ve best_intensity.pt (8, 4) çalıştırıp
        5 sınıflı log-olasılık logits (W, 8, 5) üretir ve 5 fold ortalamasını döndürür.
        """
        tok = self._get_tokenizer(spec["backbone"])
        prefixed = [f"{spec['prefix']}{w}" for w in windows]
        enc = tok(
            prefixed,
            truncation=True,
            max_length=MAX_LENGTH,
            padding=True,
            return_attention_mask=True,
            return_token_type_ids=False,
            return_tensors="pt",
        )
        ids = enc["input_ids"].to(self.device)
        mask = enc["attention_mask"].to(self.device)

        num_w = len(windows)
        num_e = len(M2_EMOTIONS)
        model_root = self.model_dir / spec["run_id"]

        # Presence ve Intensity iskeletlerini ayrı ayrı yalnızca 1'er kez oluştur
        p_pres_all: list[np.ndarray] = []
        m_pres = EncoderLinearHead(spec["backbone"], out_dim=num_e * 2).to(self.device).eval()
        try:
            for f_idx, fold in enumerate(self.fold_indices, start=1):
                if progress_cb:
                    progress_cb(
                        f"M2 puanlıyor: Model {model_idx}/{total_models} (hierarchical presence) — Fold {f_idx}/{len(self.fold_indices)}"
                    )
                p_ckpt = model_root / f"fold_{fold}" / "best_presence.pt"
                if not p_ckpt.exists():
                    raise FileNotFoundError(f"Hierarchical checkpoint eksik: {p_ckpt}")
                state = _load_state_dict(p_ckpt)
                m_pres.load_state_dict(state)
                del state
                p_pres_all.append(
                    F.softmax(m_pres(ids, mask).view(num_w, num_e, 2), dim=-1).cpu().numpy()
                )
        finally:
            self._cleanup_gpu(m_pres)

        p_int_all: list[np.ndarray] = []
        m_int = EncoderLinearHead(spec["backbone"], out_dim=num_e * 4).to(self.device).eval()
        try:
            for f_idx, fold in enumerate(self.fold_indices, start=1):
                if progress_cb:
                    progress_cb(
                        f"M2 puanlıyor: Model {model_idx}/{total_models} (hierarchical intensity) — Fold {f_idx}/{len(self.fold_indices)}"
                    )
                i_ckpt = model_root / f"fold_{fold}" / "best_intensity.pt"
                if not i_ckpt.exists():
                    raise FileNotFoundError(f"Hierarchical checkpoint eksik: {i_ckpt}")
                state = _load_state_dict(i_ckpt)
                m_int.load_state_dict(state)
                del state
                p_int_all.append(
                    F.softmax(m_int(ids, mask).view(num_w, num_e, 4), dim=-1).cpu().numpy()
                )
        finally:
            self._cleanup_gpu(m_int)

        logits_sum = None
        for p_pres, p_int in zip(p_pres_all, p_int_all):
            # 5 sınıf olasılık birleştirme: P(1) = P_pres(0), P(2..5) = P_pres(1) * P_int(2..5)
            p_5 = np.zeros((num_w, num_e, 5), dtype=np.float32)
            p_5[:, :, 0] = p_pres[:, :, 0]
            p_5[:, :, 1:] = p_pres[:, :, 1:2] * p_int
            lg_5 = np.log(np.clip(p_5, 1e-12, 1.0))
            logits_sum = lg_5 if logits_sum is None else (logits_sum + lg_5)

        return logits_sum / len(self.fold_indices)

    def _predict_windows_ensemble(self, windows: list[str], progress_cb=None) -> np.ndarray:
        """
        PDF Referans Akışı:
        1) Her modelin 5-fold ortalama logitini kendi T değerine böl.
        2) Softmax ile olasılığa çevir.
        3) Eşit ağırlıklı (0.25 x 4) ortalama al: P_ens = sum(w_m * P_m) -> (W, 8, 5).
        """
        p_ens = None
        total_w = sum(float(s["weight"]) for s in self.specs)
        total_models = len(self.specs)

        for idx, spec in enumerate(self.specs, start=1):
            arch = spec["arch"]
            run_id = spec["run_id"]
            if arch == "multilabel_8head":
                lg = self._run_multilabel_8head(spec, windows, progress_cb, idx, total_models)
            elif arch == "pairwise_5cls":
                lg = self._run_pairwise_5cls(spec, windows, progress_cb, idx, total_models)
            elif arch == "hierarchical_2stage":
                lg = self._run_hierarchical_2stage(spec, windows, progress_cb, idx, total_models)
            else:
                raise ValueError(f"Desteklenmeyen mimari: {arch}")

            temp = float(self.temperatures.get(run_id, spec["default_temp"]))
            probs = np_softmax(lg / max(temp, 1e-6), axis=-1)
            w = float(spec["weight"]) / max(total_w, 1e-6)
            p_ens = (probs * w) if p_ens is None else (p_ens + probs * w)

        return p_ens  # (W, 8, 5)

    def predict_journal(self, text: str, progress_cb=None) -> dict[str, Any]:
        windows = make_sliding_windows(text, window_size=2, stride=1)
        all_window_probs = self._predict_windows_ensemble(windows, progress_cb=progress_cb)  # (W, 8, 5)
        num_w = len(windows)

        results: dict[str, Any] = {}
        for j, m2_emo in enumerate(M2_EMOTIONS):
            web_key = M2_TO_WEB_KEY[m2_emo]
            w_probs = all_window_probs[:, j, :]  # (W, 5)

            tau = HOPE_TAU if web_key == "hope" else NEGATIVE_TAU
            p_final, expected_score, window_weights, window_scores, window_confs = (
                confidence_weighted_pool(w_probs, tau=tau, alpha=CONF_ALPHA)
            )
            decimal_score = round(max(1.0, min(5.0, expected_score)), 1)

            # PDF'te önerilen ev_opt_cuts_qwk kesme noktalarıyla 1-5 tam sayı sınıf puanı
            cuts = self.ev_opt_cuts.get(m2_emo)
            if cuts and len(cuts) == 4:
                ev_cut_score = int(np.digitize(expected_score, np.sort(cuts)) + 1)
            else:
                ev_cut_score = int(np.argmax(p_final) + 1)

            results[web_key] = {
                "score": decimal_score,
                "opt_thresh_score": ev_cut_score,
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
            "models": [s["run_id"] for s in self.specs],
            "folds": [f"fold_{i}" for i in self.fold_indices],
        }

    def unload(self) -> None:
        """Qwen 3 14B (q8_0) öncesi tokenizer ve GPU belleğini tamamen boşaltır."""
        self.tokenizers.clear()
        gc.collect()
        if torch.cuda.is_available():
            torch.cuda.empty_cache()
