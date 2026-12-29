from contextlib import asynccontextmanager
from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, Field

from inference import Stage6EnsemblePredictor

predictor: Stage6EnsemblePredictor | None = None


@asynccontextmanager
async def lifespan(app: FastAPI):
    global predictor
    predictor = Stage6EnsemblePredictor()
    yield
    predictor = None


app = FastAPI(
    title="AIODiary Stage-6 Emotion Inference Service",
    version="1.0.0",
    lifespan=lifespan,
)


class PredictRequest(BaseModel):
    text: str = Field(..., min_length=1, description="Danışan günlük metni")


@app.get("/health")
def health():
    return {
        "ok": predictor is not None,
        "models": predictor.models_list if predictor else [],
        "folds": predictor.folds if predictor else [],
    }


@app.post("/predict")
def predict(req: PredictRequest):
    if predictor is None:
        raise HTTPException(status_code=503, detail="Model henüz yüklenmedi.")
    text = req.text.strip()
    if not text:
        raise HTTPException(status_code=400, detail="Boş metin analiz edilemez.")
    result = predictor.predict_journal(text)
    return {"ok": True, **result}
