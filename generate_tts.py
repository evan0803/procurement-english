#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
generate_tts.py — 採購英文複習網站：Neural 音檔批次生成（edge-tts 版）

不需要 API key、不需要註冊、不需要綁卡。
音檔輸出到本機資料夾，直接 commit 進 GitHub repo，由 GitHub Pages 免費託管。

    vocabulary.json  →  edge-tts  →  app/audio/{accent}/example/{id}.mp3

特性：
  * 冪等：以「文字＋語音＋語速」的 hash 判斷，句子沒改就跳過，重跑不浪費時間。
  * 斷點續傳：中途中斷直接重跑即可。
  * 併發生成，452 句大約 2–4 分鐘跑完。
  * 產出 manifest.json，讓前端知道哪些 id 有音檔，避免無謂的 404。

── 使用步驟（Windows / PowerShell 寫法）────────────────────
  1. pip install edge-tts
  2. 在複習網站首頁點「匯出詞彙庫」，得到 vocabulary.json，放到本腳本旁邊
  3. python generate_tts.py --sample         # 先試聽，決定縮寫念法與音色
  4. python generate_tts.py --accent us      # 正式生成
  5. Move-Item audio app\audio               # 放進 repo 的 app/ 底下
  6. 把 index.html 的 AUDIO_CFG.enabled 改成 true，commit + push

  （macOS / Linux 把 python 換成 python3、第 5 步換成 mv audio app/audio）

⚠️ edge-tts 走的是 Microsoft Edge 朗讀功能的內部端點，非官方公開 API。
   自用學習沒問題，但不建議放進公司正式系統。
"""

import os, sys, json, asyncio, hashlib, argparse, re

# Windows 主控台預設 cp950，本腳本的中文訊息與 ✗ … ═ 等符號會丟
# UnicodeEncodeError 直接中斷。先把輸出編碼固定成 UTF-8。
for _stream in (sys.stdout, sys.stderr):
    try:
        _stream.reconfigure(encoding="utf-8", errors="replace")
    except (AttributeError, ValueError):
        pass

try:
    import edge_tts
except ImportError:
    sys.exit("請先安裝：pip install edge-tts")

# ══════════════════════════════════════════════════════════════════
# 設定
# ══════════════════════════════════════════════════════════════════
VOICES = {
    "us": "en-US-AriaNeural",     # 其他選擇：en-US-GuyNeural / en-US-AndrewNeural / en-US-EmmaMultilingualNeural
    "uk": "en-GB-RyanNeural",     # 其他選擇：en-GB-SoniaNeural / en-GB-LibbyNeural
}

# edge-tts 的語速是相對百分比字串。例句接近原速，單字略慢。
RATE = {"example": "-2%", "word": "-10%"}

# 採購縮寫。edge-tts 會跳脫 SSML，所以只能用純文字技巧誘導逐字母朗讀。
SPELL_OUT = [
    "PO","SO","LC","BL","TT","DC","QC","PI","CI","PL","RFQ","RFI","RFP",
    "FOB","CIF","CFR","CPT","CIP","DAP","DDP","EXW","FCA","MOQ","ETA","ETD",
    "NDA","SOW","KPI","TCO","LOI","MOU","OEM","ODM","PPAP","BOM","WBS","SLA","PPE",
]

CONCURRENCY = 6


# ══════════════════════════════════════════════════════════════════
# 文字處理
# ══════════════════════════════════════════════════════════════════
def spell(ab: str, style: str) -> str:
    if style == "dot":   return ".".join(ab) + "."     # PO  → P.O.
    if style == "dash":  return "-".join(ab)           # PO  → P-O
    if style == "space": return " ".join(ab)           # PO  → P O
    return ab                                          # off → 原樣


def clean(text: str, style: str = "dot") -> str:
    """順序很重要：先拆縮寫、再收斂重複句點，最後才處理填空符，
    否則 dot style 的 'E.T.A.' 接上原句號會變成 'E.T.A..'，
    而填空符的 '...' 也會被句點收斂規則吃掉。"""
    t = (text or "").strip()
    t = re.sub(r"\b([A-Z])/([A-Z])\b", r"\1\2", t)     # L/C → LC
    if style != "off":
        for ab in SPELL_OUT:
            t = re.sub(r"\b%s\b" % ab, spell(ab, style), t)
        if style == "dot":
            t = re.sub(r"\.\.+", ".", t)               # E.T.A.. → E.T.A.
    t = re.sub(r"_{2,}", " ... ", t)                   # 填空符 → 停頓
    return re.sub(r"\s+", " ", t).strip()


def content_hash(text: str, voice: str, rate: str) -> str:
    return hashlib.sha256(("%s|%s|%s" % (text, voice, rate)).encode("utf-8")).hexdigest()[:16]


# ══════════════════════════════════════════════════════════════════
# 讀取詞彙
# ══════════════════════════════════════════════════════════════════
def load_vocab(path: str):
    if not os.path.exists(path):
        sys.exit("找不到 %s\n請先在複習網站首頁點「匯出詞彙庫」，把 vocabulary.json 放到本腳本旁邊。" % path)
    with open(path, encoding="utf-8") as f:
        data = json.load(f)
    rows = data.get("vocabulary", data if isinstance(data, list) else [])
    if not rows:
        sys.exit("%s 裡沒有 vocabulary 陣列" % path)
    return rows


def build_jobs(rows, want_words: bool, style: str):
    jobs = []
    for c in rows:
        cid = str(c.get("id") or "").strip()
        if not re.match(r"^[A-Za-z0-9_.-]+$", cid):
            continue
        ex = (c.get("example") or c.get("example_sentence") or "").strip()
        if len(ex.split()) >= 3:
            jobs.append((cid, "example", clean(ex, style)))
        elif c.get("type") in ("sentence_pattern", "grammar_note"):
            en = (c.get("english") or "").strip()
            if len(en.split()) >= 3:
                jobs.append((cid, "example", clean(en, style)))
        if want_words:
            en = (c.get("english") or "").strip()
            if en:
                jobs.append((cid, "word", clean(en, style)))
    return jobs


# ══════════════════════════════════════════════════════════════════
# 生成
# ══════════════════════════════════════════════════════════════════
async def synth(text: str, voice: str, rate: str, out_path: str):
    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    tmp = out_path + ".part"
    comm = edge_tts.Communicate(text, voice, rate=rate)
    await comm.save(tmp)
    if os.path.getsize(tmp) == 0:
        os.remove(tmp)
        raise RuntimeError("回傳空音檔")
    os.replace(tmp, out_path)


async def run(args):
    voice = args.voice or VOICES[args.accent]
    outdir = os.path.join(args.out, args.accent)
    os.makedirs(outdir, exist_ok=True)

    rows = load_vocab(args.vocab)
    jobs = build_jobs(rows, args.words, args.spell_style)
    if args.limit:
        jobs = jobs[: args.limit]

    print("\n=== 準備 ===")
    print("  詞彙 %d 筆 → 待處理 %d 項" % (len(rows), len(jobs)))
    print("  語音 %s ・ 縮寫念法 %s" % (voice, args.spell_style))

    hash_path = os.path.join(outdir, "hashes.json")
    hashes = {}
    if os.path.exists(hash_path) and not args.force:
        try:
            hashes = json.load(open(hash_path, encoding="utf-8"))
        except Exception:
            hashes = {}
    print("  既有索引 %d 筆" % len(hashes))

    manifest = {"word": [], "example": []}
    todo = []
    for cid, kind, text in jobs:
        key = "%s/%s" % (kind, cid)
        h = content_hash(text, voice, RATE[kind])
        path = os.path.join(outdir, kind, cid + ".mp3")
        if hashes.get(key) == h and os.path.exists(path):
            manifest[kind].append(cid)
        else:
            todo.append((cid, kind, text, h, path))

    print("  跳過 %d ・ 待生成 %d" % (len(jobs) - len(todo), len(todo)))
    if not todo:
        print("\n沒有需要更新的項目。")
    else:
        print("\n=== 生成中 ===")
        sem = asyncio.Semaphore(CONCURRENCY)
        done = {"n": 0, "fail": 0}
        lock = asyncio.Lock()

        async def one(cid, kind, text, h, path):
            async with sem:
                for attempt in (1, 2, 3):
                    try:
                        await synth(text, voice, RATE[kind], path)
                        async with lock:
                            hashes["%s/%s" % (kind, cid)] = h
                            manifest[kind].append(cid)
                            done["n"] += 1
                            if done["n"] % 25 == 0:
                                print("  … %d / %d" % (done["n"], len(todo)))
                        return
                    except Exception as e:
                        if attempt == 3:
                            async with lock:
                                done["fail"] += 1
                            print("  ✗ [%s/%s] %s" % (kind, cid, e))
                        else:
                            await asyncio.sleep(1.5 * attempt)

        await asyncio.gather(*(one(*t) for t in todo))
        print("  完成 %d ・ 失敗 %d" % (done["n"], done["fail"]))

    for k in manifest:
        manifest[k] = sorted(set(manifest[k]))
    json.dump(manifest, open(os.path.join(outdir, "manifest.json"), "w", encoding="utf-8"),
              ensure_ascii=False)
    json.dump(hashes, open(hash_path, "w", encoding="utf-8"), ensure_ascii=False)

    total_mb = sum(
        os.path.getsize(os.path.join(dp, f))
        for dp, _, fs in os.walk(outdir) for f in fs if f.endswith(".mp3")
    ) / 1048576.0

    print("\n=== 完成 ===")
    print("  輸出：%s/  （例句 %d ・ 單字 %d ・ 共 %.1f MB）"
          % (outdir, len(manifest["example"]), len(manifest["word"]), total_mb))
    print("\n  下一步：")
    print("    1. 把 %s 整個資料夾放到 repo 的 app/ 底下" % args.out)
    print("    2. git add app/%s && git commit && git push" % args.out)
    print("    3. index.html 裡把 AUDIO_CFG.enabled 改成 true")


async def make_sample(args):
    """生成試聽樣本：同一句 × 四種縮寫念法 × 兩種腔調，聽完再決定設定。"""
    sentence = ("Please confirm the PO number and issue the LC by Friday. "
                "The MOQ is 500 units, FOB Kaohsiung, ETA week 32.")
    outdir = os.path.join(args.out, "_sample")
    os.makedirs(outdir, exist_ok=True)
    tasks = []
    for acc, voice in VOICES.items():
        for style in ("dot", "dash", "space", "off"):
            txt = clean(sentence, style)
            path = os.path.join(outdir, "%s_%s.mp3" % (acc, style))
            print("  %s_%s → %s" % (acc, style, txt))
            tasks.append(synth(txt, voice, RATE["example"], path))
    await asyncio.gather(*tasks)
    print("\n樣本已產生在 %s/" % outdir)
    print("聽完之後用 --spell-style 指定你要的念法（dot / dash / space / off）。")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--accent", choices=["us", "uk"], default="us")
    ap.add_argument("--voice", default=None, help="覆寫語音名稱，例如 en-US-GuyNeural")
    ap.add_argument("--vocab", default="vocabulary.json")
    ap.add_argument("--out", default="audio")
    ap.add_argument("--spell-style", choices=["dot", "dash", "space", "off"], default="dot",
                    help="採購縮寫的朗讀方式（先用 --sample 試聽再決定）")
    ap.add_argument("--words", action="store_true", help="連單字/片語本身也生成（預設只做例句）")
    ap.add_argument("--limit", type=int, default=0)
    ap.add_argument("--force", action="store_true", help="忽略 hash，全部重生成")
    ap.add_argument("--sample", action="store_true", help="只生成試聽樣本")
    ap.add_argument("--list-voices", action="store_true", help="列出所有可用的英文語音")
    args = ap.parse_args()

    if args.list_voices:
        async def lv():
            vs = await edge_tts.list_voices()
            for v in sorted(vs, key=lambda x: x["ShortName"]):
                if v["Locale"].startswith("en-"):
                    print("  %-38s %s" % (v["ShortName"], v.get("Gender", "")))
        asyncio.run(lv()); return

    asyncio.run(make_sample(args) if args.sample else run(args))


if __name__ == "__main__":
    main()
