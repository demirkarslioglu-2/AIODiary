#!/usr/bin/env bash
set -euo pipefail

# AIODiary M2 (mE5-large 8-Head) AI Servisi — Google Compute Engine (Ubuntu) Kurulum Scripti
# Kullanım:
#   chmod +x setup_gce.sh
#   ./setup_gce.sh /home/$USER/final_web_model_single_me5_8head

MODEL_DIR="${1:-$HOME/final_web_model_single_me5_8head}"
APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
VENV_DIR="$APP_DIR/venv"
FOLDS="${AIODIARY_FOLDS:-0,1,2,3,4}"

if [ ! -d "$MODEL_DIR/checkpoints" ] || [ ! -f "$MODEL_DIR/model_config.json" ]; then
  echo "HATA: '$MODEL_DIR' içinde 'checkpoints' veya 'model_config.json' bulunamadı!"
  echo "Önce final_web_model_single_me5_8head klasörünü sunucuya yükleyin ve yolu parametre olarak verin:"
  echo "  ./setup_gce.sh /home/kullanici/final_web_model_single_me5_8head"
  exit 1
fi

echo "[1/4] Sistem paketleri güncelleniyor..."
sudo apt-get update -y
sudo apt-get install -y python3 python3-venv python3-pip

echo "[2/4] Python sanal ortamı ve bağımlılıklar kuruluyor..."
python3 -m venv "$VENV_DIR"
"$VENV_DIR/bin/pip" install --upgrade pip
"$VENV_DIR/bin/pip" install -r "$APP_DIR/requirements.txt"

echo "[3/4] Systemd servisi (aiodiary-ai.service) oluşturuluyor..."
SERVICE_FILE="/etc/systemd/system/aiodiary-ai.service"
sudo tee "$SERVICE_FILE" > /dev/null <<EOF
[Unit]
Description=AIODiary M2 Emotion Inference Service
After=network.target

[Service]
Type=simple
User=$USER
WorkingDirectory=$APP_DIR
Environment="AIODIARY_MODEL_DIR=$MODEL_DIR"
Environment="AIODIARY_FOLDS=$FOLDS"
Environment="AIODIARY_TAU_NEG=0.95"
Environment="AIODIARY_TAU_HOPE=1.65"
Environment="AIODIARY_ALPHA=1.00"
ExecStart=$VENV_DIR/bin/uvicorn server:app --host 0.0.0.0 --port 8000
Restart=always
RestartSec=5

[Install]
WantedBy=multi-user.target
EOF

echo "[4/4] Servis başlatılıyor..."
sudo systemctl daemon-reload
sudo systemctl enable aiodiary-ai
sudo systemctl restart aiodiary-ai

echo ""
echo "Kurulum tamamlandı! Durum kontrolü için:"
echo "  sudo systemctl status aiodiary-ai"
echo "  curl http://127.0.0.1:8000/health"
