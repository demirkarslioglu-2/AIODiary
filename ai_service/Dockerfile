FROM python:3.11-slim

WORKDIR /app

COPY requirements.txt .
RUN pip install --no-cache-dir --upgrade pip && \
    pip install --no-cache-dir -r requirements.txt

COPY inference.py server.py ./

ENV AIODIARY_MODEL_DIR=/models/stage_6
ENV AIODIARY_FOLDS=0,1,2,3,4
ENV AIODIARY_TAU_NEG=0.85
ENV AIODIARY_TAU_HOPE=1.60

EXPOSE 8000

CMD ["uvicorn", "server:app", "--host", "0.0.0.0", "--port", "8000"]
