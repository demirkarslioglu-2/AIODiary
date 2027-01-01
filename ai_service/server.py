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
from llm_reporter import OLLAMA_MODEL, generate_clinical_report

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
            progress_cb("M2 modeli hazırlanıyor...")
        m2 = _ensure_predictor()
        m2_result = m2.predict_journal(text, progress_cb=progress_cb)

        if use_llm:
            if progress_cb:
                progress_cb("GPU belleği boşaltılıyor, Qwen 3 14B raporu yazıyor...")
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


@app.get("/health")
def health():
    return {
        "ok": True,
        "auth_enabled": bool(API_KEY),
        "m2_loaded": predictor is not None,
        "llm_model": OLLAMA_MODEL,
        "models": predictor.cfg.get("models", []) if predictor else [],
        "folds": [f"fold_{i}" for i in predictor.fold_indices] if predictor else [],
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
