import json
import os
import urllib.error
import urllib.request

DEFAULT_URL = "https://hosted-usual-curves-accessories.trycloudflare.com"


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


def call_compare(base_url: str, text: str) -> dict:
    url = base_url.rstrip("/") + "/compare"
    data = json.dumps({"text": text}).encode("utf-8")
    req = urllib.request.Request(
        url,
        data=data,
        headers={
            "Content-Type": "application/json",
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AIODiary-Client/1.0",
        },
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=60) as resp:
        return json.loads(resp.read().decode("utf-8"))


def main():
    env_url = os.environ.get("AIODIARY_API_URL", "").strip()
    if env_url:
        base_url = env_url
    else:
        entered = input(f"Sunucu URL (boş bırakırsanız {DEFAULT_URL}): ").strip()
        base_url = entered or DEFAULT_URL

    print(f"\nBağlanılan sunucu: {base_url}")

    while True:
        text = read_multiline_input()
        if text == "q":
            print("Çıkılıyor...")
            break
        if not text:
            continue

        try:
            result = call_compare(base_url, text)
        except urllib.error.HTTPError as e:
            print(f"\nHATA ({e.code}): {e.read().decode('utf-8', errors='ignore')}")
            continue
        except Exception as e:
            print(f"\nBağlantı hatası: {e}")
            continue

        windows = result.get("windows", [])
        rows = result.get("rows", [])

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
                f"{r['raw']:>6.1f}/5 | "
                f"{r['raw_opt_thresh']:>7}/5 | "
                f"{r['tempcal']:>6.1f}/5 | "
                f"{r['tempcal_opt_thresh']:>7}/5"
            )


if __name__ == "__main__":
    main()
