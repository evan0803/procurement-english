#!/usr/bin/env python3
"""從 Supabase 匯出詞彙表成 vocabulary.json，給 generate_tts.py 用（GitHub Actions 跑的版本）。
連線設定從 app/index.html 讀，全 repo 只有那一份。分頁抓取，超過 1000 筆也不會漏。"""
import json, re, sys, urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent
PAGE = 1000


def main():
    html = (ROOT / "app" / "index.html").read_text(encoding="utf-8")
    url, key = (re.search(n + r"\s*=\s*'([^']+)'", html).group(1) for n in ("SB_URL", "SB_KEY"))
    rows = []
    while True:
        req = urllib.request.Request(
            "%s/rest/v1/vocabulary?select=id,type,english,example&order=id&limit=%d&offset=%d" % (url, PAGE, len(rows)),
            headers={"apikey": key, "Authorization": "Bearer " + key})
        with urllib.request.urlopen(req, timeout=60) as r:
            page = json.load(r)
        rows += page
        if len(page) < PAGE:
            break
    # 防呆：抓到的筆數比現有音檔還少很多，多半是讀取異常，寧可停下也不要把音檔清單洗掉
    known = len(json.loads((ROOT / "app/audio/us/manifest.json").read_text(encoding="utf-8"))["example"])
    if len(rows) < known * 0.8:
        sys.exit("只抓到 %d 筆，現有音檔 %d 個，疑似讀取異常，停止。" % (len(rows), known))
    (ROOT / "vocabulary.json").write_text(json.dumps({"vocabulary": rows}, ensure_ascii=False), encoding="utf-8")
    print("匯出 %d 筆" % len(rows))


if __name__ == "__main__":
    main()
