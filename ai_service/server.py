from contextlib import asynccontextmanager
import gc
import hmac
import os
import threading
import time
import uuid
from typing import Any
from fastapi import Depends, FastAPI, Header, HTTPException
from pydantic import BaseModel, Field

from inference import M2EmotionPredictor
from llm_reporter import (
    OLLAMA_MODEL,
    generate_clinical_report,
    generate_session_prep_report,
    generate_weekly_report,
)

ALLOWED_LLM_MODELS: list[dict[str, str]] = [
    {"id": OLLAMA_MODEL, "label": f"Qwen 3 14B ({OLLAMA_MODEL})"},
    {"id": "gemma4:26b-a4b", "label": "Gemma 4 26B-A4B (gemma4:26b-a4b)"},
]
_LLM_CONFIG_PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), "active_llm.txt")


def _get_active_llm_model() -> str:
    allowed_ids = {m["id"] for m in ALLOWED_LLM_MODELS}
    try:
        if os.path.exists(_LLM_CONFIG_PATH):
            with open(_LLM_CONFIG_PATH, "r", encoding="utf-8") as f:
                saved = f.read().strip()
                if saved in allowed_ids:
                    return saved
    except Exception:
        pass
    return OLLAMA_MODEL


def _set_active_llm_model(model_id: str) -> str:
    allowed_ids = {m["id"] for m in ALLOWED_LLM_MODELS}
    if model_id not in allowed_ids:
        raise ValueError(f"Desteklenmeyen LLM modeli: {model_id}")
    with open(_LLM_CONFIG_PATH, "w", encoding="utf-8") as f:
        f.write(model_id)
    return model_id

API_KEY = os.environ.get("AIODIARY_API_KEY", "").strip()


def _verify_api_key(
    x_api_key: str | None = Header(default=None, alias="X-API-Key"),
) -> None:
    if not API_KEY:
        return
    if not x_api_key or not hmac.compare_digest(x_api_key, API_KEY):
        raise HTTPException(
            status_code=401,
            detail="Geçersiz veya eksik AIODIARY_API_KEY.",
        )

predictor: M2EmotionPredictor | None = None
_gpu_lock = threading.Lock()
_jobs_lock = threading.Lock()
_jobs: dict[str, dict[str, Any]] = {}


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


def _update_job(job_id: str, **kwargs: Any) -> None:
    with _jobs_lock:
        if job_id in _jobs:
            _jobs[job_id].update(kwargs)
            _jobs[job_id]["updated_at"] = time.time()


def _prune_old_jobs(max_age_sec: float = 300.0) -> None:
    """Güvenlik ağı: Poll edilmeyen bitmiş işleri en geç 5 dk içinde RAM'den siler."""
    now = time.time()
    removed = False
    with _jobs_lock:
        expired = [
            jid
            for jid, j in _jobs.items()
            if j.get("status") in ("done", "error")
            and (now - float(j.get("updated_at", now))) > max_age_sec
        ]
        for jid in expired:
            job = _jobs.pop(jid, None)
            if isinstance(job, dict):
                job["result"] = None
                job.clear()
            removed = True
    if removed:
        gc.collect()


def _wipe_job(job_id: str) -> bool:
    """İş verisini (günlük pencereleri, metin ve rapor sonucu dahil) RAM'den hemen siler."""
    with _jobs_lock:
        job = _jobs.pop(job_id, None)
        if job is None:
            return False
        job["result"] = None
        job["error"] = None
        job.clear()
    gc.collect()
    return True


def _run_analysis_pipeline(
    text: str,
    use_llm: bool,
    progress_cb=None,
) -> dict[str, Any]:
    llm_report = None
    llm_error = None

    with _gpu_lock:
        if progress_cb:
            progress_cb("DEF-1 modeli hazırlanıyor...")
        m2 = _ensure_predictor()
        m2_result = m2.predict_journal(text, progress_cb=progress_cb)

        if use_llm:
            active_llm = _get_active_llm_model()
            if progress_cb:
                progress_cb("DEF-1 klinik özet raporunu hazırlıyor...")
            _unload_predictor()
            try:
                llm_report = generate_clinical_report(text, m2_result, model_name=active_llm)
            except Exception as err:
                llm_error = str(err)

    return {
        "ok": True,
        **m2_result,
        "llm_report": llm_report,
        "llm_error": llm_error,
    }


def _job_worker(job_id: str, text: str, use_llm: bool) -> None:
    _update_job(job_id, status="running", stage="Sırada bekleniyor / analiz başlıyor...")
    try:
        result = _run_analysis_pipeline(
            text=text,
            use_llm=use_llm,
            progress_cb=lambda msg: _update_job(job_id, stage=msg),
        )
        _update_job(job_id, status="done", stage="Tamamlandı.", result=result, error=None)
    except Exception as err:
        _update_job(job_id, status="error", stage="Hata oluştu.", error=str(err))
    finally:
        # Ham günlük metnini işçi bellek alanından hemen temizle
        del text
        gc.collect()


@asynccontextmanager
async def lifespan(app: FastAPI):
    global predictor
    if os.environ.get("AIODIARY_PRELOAD_M2", "1") == "1":
        predictor = M2EmotionPredictor()
    yield
    _unload_predictor()


app = FastAPI(
    title="AIODiary M2 (4'lü Ensemble) + Qwen 3 14B Clinical Analysis Service",
    version="4.1.0",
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


class WeeklySummaryRequest(BaseModel):
    week_label: str = Field(..., min_length=1)
    days_written: int = Field(..., ge=1, le=7)
    emotion_stats: list[dict[str, Any]] = Field(default_factory=list)
    daily_summaries: list[dict[str, Any]] = Field(default_factory=list)


@app.post("/weekly-summary", dependencies=[Depends(_verify_api_key)])
def weekly_summary(req: WeeklySummaryRequest):
    """Pazartesi-Pazar haftalık özet değerlendirmesini aktif LLM ile üretir."""
    with _gpu_lock:
        active_llm = _get_active_llm_model()
        _unload_predictor()
        try:
            report = generate_weekly_report(
                week_label=req.week_label,
                days_written=req.days_written,
                emotion_stats=req.emotion_stats,
                daily_summaries=req.daily_summaries,
                model_name=active_llm,
            )
        except Exception as err:
            raise HTTPException(status_code=502, detail=str(err))
        finally:
            gc.collect()
    return {"ok": True, "weekly_report": report}


class SessionPrepSummaryRequest(BaseModel):
    period_label: str = Field(..., min_length=1)
    days_written: int = Field(..., ge=1)
    emotion_stats: list[dict[str, Any]] = Field(default_factory=list)
    daily_records: list[dict[str, Any]] = Field(default_factory=list)


@app.post("/session-prep-summary", dependencies=[Depends(_verify_api_key)])
def session_prep_summary(req: SessionPrepSummaryRequest):
    """İki görüşme arasındaki dönem için olay ağırlıklı + duygu destekli rapor üretir."""
    with _gpu_lock:
        active_llm = _get_active_llm_model()
        _unload_predictor()
        try:
            report = generate_session_prep_report(
                period_label=req.period_label,
                days_written=req.days_written,
                emotion_stats=req.emotion_stats,
                daily_records=req.daily_records,
                model_name=active_llm,
            )
        except Exception as err:
            raise HTTPException(status_code=502, detail=str(err))
        finally:
            gc.collect()
    return {"ok": True, "session_prep_report": report}


@app.get("/health")
def health():
    return {
        "ok": True,
        "auth_enabled": bool(API_KEY),
        "m2_loaded": predictor is not None,
        "llm_model": _get_active_llm_model(),
        "models": predictor.cfg.get("models", []) if predictor else [],
        "folds": [f"fold_{i}" for i in predictor.fold_indices] if predictor else [],
    }


class LlmModelUpdateRequest(BaseModel):
    model: str = Field(..., min_length=1)


@app.get("/llm-model", dependencies=[Depends(_verify_api_key)])
def get_llm_model():
    return {
        "ok": True,
        "model": _get_active_llm_model(),
        "options": ALLOWED_LLM_MODELS,
    }


@app.post("/llm-model", dependencies=[Depends(_verify_api_key)])
def set_llm_model(req: LlmModelUpdateRequest):
    try:
        updated = _set_active_llm_model(req.model.strip())
    except ValueError as err:
        raise HTTPException(status_code=400, detail=str(err))
    return {
        "ok": True,
        "model": updated,
        "options": ALLOWED_LLM_MODELS,
    }


@app.post("/predict", dependencies=[Depends(_verify_api_key)])
def predict(req: PredictRequest):
    text = req.text.strip()
    if not text:
        raise HTTPException(status_code=400, detail="Boş metin analiz edilemez.")
    with _gpu_lock:
        m2 = _ensure_predictor()
        result = m2.predict_journal(text)
    return {"ok": True, **result}


@app.post("/analyze", dependencies=[Depends(_verify_api_key)])
def analyze(req: AnalyzeRequest):
    text = req.text.strip()
    if not text:
        raise HTTPException(status_code=400, detail="Boş metin analiz edilemez.")
    return _run_analysis_pipeline(text=text, use_llm=req.use_llm)


@app.post("/analyze-async", dependencies=[Depends(_verify_api_key)])
def analyze_async(req: AnalyzeRequest):
    """
    Vercel timeout'unu önlemek için analizi arka planda başlatır ve anında job_id döndürür.
    """
    text = req.text.strip()
    if not text:
        raise HTTPException(status_code=400, detail="Boş metin analiz edilemez.")

    _prune_old_jobs()
    job_id = uuid.uuid4().hex
    now = time.time()
    with _jobs_lock:
        _jobs[job_id] = {
            "job_id": job_id,
            "status": "queued",
            "stage": "İş kuyruğa alındı...",
            "result": None,
            "error": None,
            "created_at": now,
            "updated_at": now,
        }

    t = threading.Thread(
        target=_job_worker,
        args=(job_id, text, req.use_llm),
        daemon=True,
    )
    t.start()

    return {
        "ok": True,
        "job_id": job_id,
        "status": "queued",
        "stage": "İş kuyruğa alındı...",
    }


@app.get("/jobs/{job_id}", dependencies=[Depends(_verify_api_key)])
def get_job(job_id: str):
    _prune_old_jobs()
    with _jobs_lock:
        job = _jobs.get(job_id)
        if not job:
            raise HTTPException(status_code=404, detail="İş bulunamadı veya süresi doldu.")
        return {
            "ok": True,
            "job_id": job["job_id"],
            "status": job["status"],
            "stage": job["stage"],
            "error": job["error"],
            "result": job["result"] if job["status"] == "done" else None,
        }


@app.delete("/jobs/{job_id}", dependencies=[Depends(_verify_api_key)])
def delete_job(job_id: str):
    """
    Sonuç Supabase'e şifreli olarak kaydedildikten sonra çağrılır;
    günlük metni / pencere logları / rapor sonucunu RAM'den anında siler.
    """
    wiped = _wipe_job(job_id)
    return {"ok": True, "wiped": wiped}
