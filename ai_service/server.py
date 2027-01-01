from contextlib import asynccontextmanager
import os
import threading
from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, Field

from inference import M2EmotionPredictor
from llm_reporter import OLLAMA_MODEL, generate_clinical_report

predictor: M2EmotionPredictor | None = None
_gpu_lock = threading.Lock()


def _ensure_predictor() -> M2EmotionPredictor:
    global predictor
    if predictor is None:
        predictor = M2EmotionPredictor()
    return predictor


def _unload_predictor() -> None:
    global predictor
    if predictor is not None:
        predictor.unload()
        predictor = None


@asynccontextmanager
async def lifespan(app: FastAPI):
    global predictor
    # Başlangıçta M2'yi hazır tut; /analyze sırasında sırayla GPU'dan boşaltılıp LLM çalışır.
    if os.environ.get("AIODIARY_PRELOAD_M2", "1") == "1":
        predictor = M2EmotionPredictor()
    yield
    _unload_predictor()


app = FastAPI(
    title="AIODiary M2 (4'lü Ensemble) + Qwen 3 14B Clinical Analysis Service",
    version="4.0.0",
    lifespan=lifespan,
)


class PredictRequest(BaseModel):
    text: str = Field(..., min_length=1, description="Danışan günlük metni")


class AnalyzeRequest(BaseModel):
    text: str = Field(..., min_length=1, description="Danışan günlük metni")
    use_llm: bool = Field(
        default=True,
        description="Qwen 3 14B (q8_0) ile klinik özet, duygu-olay eşleşmesi ve kırmızı bayrak üretilsin mi",
    )


@app.get("/health")
def health():
    return {
        "ok": True,
        "m2_loaded": predictor is not None,
        "llm_model": OLLAMA_MODEL,
        "models": predictor.cfg.get("models", []) if predictor else [],
        "folds": [f"fold_{i}" for i in predictor.fold_indices] if predictor else [],
    }


@app.post("/predict")
def predict(req: PredictRequest):
    text = req.text.strip()
    if not text:
        raise HTTPException(status_code=400, detail="Boş metin analiz edilemez.")
    with _gpu_lock:
        m2 = _ensure_predictor()
        result = m2.predict_journal(text)
    return {"ok": True, **result}


@app.post("/analyze")
def analyze(req: AnalyzeRequest):
    """
    Sıralı (GPU paylaşmayan) analiz akışı:
    1) M2 4'lü ensemble (her fold sırayla GPU'ya yüklenip boşaltılır) 8 duygu puanı + log üretir.
    2) Tokenizer ve GPU önbelleği tamamen boşaltılır.
    3) Yerel Ollama üzerinden Qwen 3 14B (q8_0) çağrılır ve özet, olumlu/olumsuz
       ifadeler, duygu-olay eşleşmesi ile kırmızı bayrak kararı üretilir.
    """
    text = req.text.strip()
    if not text:
        raise HTTPException(status_code=400, detail="Boş metin analiz edilemez.")

    llm_report = None
    llm_error = None

    with _gpu_lock:
        m2 = _ensure_predictor()
        m2_result = m2.predict_journal(text)

        if req.use_llm:
            # Qwen 3 14B (q8_0, ~16 GB) için 24 GB L4 VRAM'i tamamen boşalt
            _unload_predictor()
            try:
                llm_report = generate_clinical_report(text, m2_result)
            except Exception as err:
                llm_error = str(err)

    return {
        "ok": True,
        **m2_result,
        "llm_report": llm_report,
        "llm_error": llm_error,
    }
