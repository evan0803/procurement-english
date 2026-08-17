# 採購英文複習網站 — 交接說明

> 對象：Claude Code（或任何接手的人）
> 產出日期：2026-08-16
> repo：`evan0803/procurement-english`（GitHub Pages，`main` 分支）

---

## 0. 一分鐘摘要

這一輪做了四件事：**修好 TTS 語調**、**新增跟讀訓練**、**把記憶單位改成語塊並補上克漏字／產出題型**、**修掉五個 bug 並補上回歸測試**。

程式碼與資料庫的部分**已經全部完成**。唯一剩下的是**音檔生成**——那需要在本機執行 `generate_tts.py`，因為產生音檔的服務在原本的開發環境連不到。

---

## 1. 檔案放哪裡

```
procurement-english/
├── app/
│   ├── index.html              ← 覆蓋既有檔案（整份取代）
│   ├── sw.js                   ← 既有檔案，本輪小修（見 8.）
│   └── audio/                  ← 待產生，見第 5 節
├── test/
│   └── app.test.mjs            ← 新增
├── .github/
│   └── workflows/
│       └── test.yml            ← 新增
├── generate_tts.py             ← 新增（工具腳本，不影響網站）
├── package.json                ← 新增
├── package-lock.json           ← 新增（npm install 產生，要進版本庫）
├── .gitignore                  ← 新增，務必先放，見第 2 節警告
└── HANDOVER.md                 ← 本檔
```

> ⚠️ 這個 repo 同時是 GitHub Pages 的網站根，`npm install` 產生的 `node_modules`
> 若被 commit 會一起發佈。**先放 `.gitignore` 再跑 `npm install`。**

另外有一個檔案**不在這個 repo**：

- `SKILL.md` → 覆蓋 `english-email-extract` skill 的同名檔案

---

## 2. 立刻要做的事

```bash
# 1. 放檔案（見第 1 節結構），.gitignore 要先到位
# 2. 跑測試，確認環境沒問題
npm install
npm test          # 預期：32 tests, 32 pass, 0 fail

# 3. 推上去（明列路徑，不要用 git add -A）
git add app test .github generate_tts.py package.json package-lock.json .gitignore HANDOVER.md
git commit -m "SRS: 語塊記憶單位、克漏字/產出題型、跟讀訓練、TTS 與排程修正"
git push
```

測試的時區（`Asia/Taipei`）鎖在 `test/app.test.mjs` 檔案頂端，不是 npm script 的
`TZ=... node` 前綴——那個前綴在 Windows（npm 走 cmd.exe）會直接報
「'TZ' 不是內部或外部命令」。現在本機與 CI（UTC）跑出來的結果一致。

推完之後**在瀏覽器實機驗收**（見第 6 節）。

---

## 3. 資料庫：已經套用的變更

Supabase 專案 `procurement AI`（project ref `idomnpkciupehnpthmgx`）。
**以下三個 migration 都已經執行完畢，不需要再跑一次。**

| Migration | 內容 |
|---|---|
| `add_collocation_column` | `vocabulary` 新增 `collocation text` |
| `add_lapse_tracking` | `study_progress` 新增 `lapses int`、`total_reviews int` |
| `restrict_anon_writes_to_owner` | 收緊 RLS policy |

資料狀態：

- `vocabulary` 452 筆，其中 158 筆 `type='word'` 的 `collocation` **已全數回填**（來源是各自的例句，非虛構）
- `study_progress` 249 筆，`total_reviews` 已用 `repetitions` 回填為起始值

現行 RLS：

| 資料表 | anon 權限 |
|---|---|
| `vocabulary` | 唯讀 |
| `study_progress` | 讀寫，限 `user_id = 'evan'` |
| `daily_stats` | 讀寫，限 `user_id = 'evan'` |

> ⚠️ 如果之後要多人使用，`USER_ID` 是寫死在 `index.html` 裡的常數，policy 也綁死 `'evan'`，兩邊都要一起改。

---

## 4. index.html 這一輪改了什麼

### 4.1 發音（TTS）

- 主動挑選高品質語音（原本只設 `lang`，交給 OS 隨便挑，常拿到機械音）
- 單字 0.85 / 句子 0.95 分流語速（原本一律 0.88，整句放慢會把韻律拉散）
- 採購縮寫拆字朗讀（`PO` → `P-O`）、句型卡的 `___` 不再念成 underscore
- 複習畫面右上新增英式／美式切換鈕，長按可看目前實際選中的語音名稱
- 預留 `AUDIO_CFG` 音檔層接口（第 5 節會用到）

### 4.2 跟讀訓練（Shadowing）

首頁新增入口。三階段協定：聆聽 → 看文字跟讀 → 盲跟。
錄音用瀏覽器原生 `MediaRecorder`，可對照播放（原音 → 自己）。

**刻意與 SRS 完全隔離**：不讀寫 `sm2`、不進 `study_progress`、不影響待複習數。
離開畫面時會主動釋放麥克風（不做的話手機錄音指示燈會一直亮）。

### 4.3 題型（出題方式）

首頁可選：自動升級（預設）／辨識／克漏字／產出。

自動升級規則：

| 條件 | 題型 |
|---|---|
| `reps >= 4` 且 `ef >= 2.4` | 產出（中→英） |
| `reps >= 2` 且 `ef >= 2.0` | 克漏字 |
| 其他 | 辨識（英→中） |

**沒有把卡片拆成三張獨立排程**，是刻意的取捨：那會讓待複習量乘三，並且破壞既有的關卡機制、每日上限與統計。難度靠問法變難，不是靠題數變多。

克漏字的挖空目標就是 `collocation` 欄位。452 筆裡有 450 筆能生成，其餘自動退回辨識卡。

### 4.4 排程（SM-2）語意修正

**這是行為改變最大的一塊。**

| 按鈕 | q | 舊 | 新 |
|---|---|---|---|
| 再複習 | 1 | 失敗 | 失敗・EF −0.2・**當天重排回佇列** |
| 困難 | 2 | **失敗** | **通過**・間隔至少 +1 天・EF −0.15 |
| 良好 | 4 | 通過 | 通過・標準間隔・EF 不變 |
| 輕鬆 | 5 | 通過 | 通過・間隔 ×1.3・EF +0.1 |

修正前 EF 只漲不跌（更新式寫在成功分支裡，且 q=4 的修正量剛好是 0），
實測 249 筆全部 ≥2.5，導致「弱點特訓」形同失效。

過關門檻（`isGraduated`）除了連續通過兩次，**最近一次還必須是「良好」以上**，
避免連按兩次「困難」就解鎖下一關十個新字。用新增的 `lastQ` 欄位判斷。

### 4.5 量測

- **真實留存率** =（總評分 − 失敗）/ 總評分，顯示在首頁。樣本未滿 10 次不顯示
- **Leech 偵測**：累計失敗 ≥5 次標記，建議**改寫卡片**而非硬背

### 4.6 修掉的 bug

| Bug | 症狀 |
|---|---|
| 日期用 UTC | 台北 00:00–08:00 之間整套差一天（連續天數、今日統計、到期判斷） |
| 離線進度遺失 | 載入時伺服器無條件覆蓋本機，離線評的分無聲消失 |
| 克漏字快取不失效 | 重新匯入同 id 的卡後，畫面仍顯示舊句子的挖空 |
| 克漏字挖錯位置 | 挑首尾命中點的最大跨度，會挖到句首無關的同字 |
| 朗讀鈕洩漏答案 | 克漏字／產出模式下按正面喇叭會直接念出答案 |

同時新增**離線可用**：詞彙庫快取到 localStorage，斷網照常複習；
未同步的進度記在待傳佇列，重新連線自動補傳。

---

## 5. 待辦：音檔生成

> ✅ **2026-08-16 已完成美式。** 452 句例句以 `en-US-AriaNeural`、`--spell-style off`
> 生成，放在 `app/audio/us/example/`（13.8 MB，0 失敗），`AUDIO_CFG.enabled` 已改 true。
> 試聽時四種縮寫念法聽不出差異——`us_dot`／`us_dash`／`us_off` 三個樣本長度完全相同，
> Azure Neural 把 `P.O.`／`P-O`／`PO` 正規化成同一種讀法，只有 `space` 多約 0.2 秒停頓，
> 所以選了最不動原文的 `off`。**英式尚未生成**，切到 UK 會 fallback 回瀏覽器 TTS。
> 下面的步驟保留給日後新增詞彙後重跑（腳本冪等，只會補生成新的句子）。

目前發音走瀏覽器內建引擎，語調已改善約六到七成，但**剩下三成是引擎的物理上限**。
要突破必須改用 Neural TTS 預生成音檔——這也是跟讀訓練的基準音來源。

### 為什麼是 edge-tts

不用 API key、不用註冊、不用綁信用卡。品質等同 Azure Neural。

> ⚠️ 它走的是 Microsoft Edge 朗讀功能的內部端點，**非官方公開 API**。
> 自用學習沒問題，但不要放進公司正式系統。若日後需要合規方案，
> 換成 Piper（離線、MIT 授權）即可，腳本只需替換 `synth()` 一個函式。

### 執行步驟

```bash
# 以下是 Windows / PowerShell 寫法（macOS/Linux：python3、mv audio app/audio）
pip install edge-tts

# 1. 匯出詞彙。網站首頁的「匯出詞彙庫」可用，但直接跑這支更快（從 Supabase 撈全表）：
powershell -NoProfile -ExecutionPolicy Bypass -File export_vocab.ps1
#    注意：repo 裡的 data/vocabulary.json 是 100 筆的舊種子檔，不要拿它餵腳本

# 2. 先試聽（會產生 2 腔調 × 4 種縮寫念法 = 8 個樣本）
python generate_tts.py --sample

# 3. 聽完決定縮寫念法，正式生成（約 2–4 分鐘）。--out 直接指到 app/audio 就不用再搬
python generate_tts.py --accent us --spell-style off --out app/audio

# 5. 開啟音檔層：編輯 app/index.html，把 AUDIO_CFG.enabled 改成 true
#      const AUDIO_CFG = { enabled: true, baseUrl: './audio', ext: '.mp3' };

# 6. commit + push
```

### 為什麼需要 `--sample` 這一步

edge-tts 會自行組 SSML 並跳脫輸入文字，**無法用 `<say-as>` 標籤**控制縮寫發音，
只能靠純文字誘導（`P.O.` / `P-O` / `P O` / 原樣）。哪一種在 Azure Neural 上念得最準，
未經實機驗證，所以做成四選一由耳朵決定。

### 檔名約定

```
app/audio/{us|uk}/example/{card.id}.mp3
app/audio/{us|uk}/word/{card.id}.mp3
app/audio/{us|uk}/manifest.json     ← 已生成的 id 清單，避免無謂的 404
app/audio/{us|uk}/hashes.json       ← 冪等索引，句子沒改就跳過
```

找不到音檔會自動退回瀏覽器 TTS，**不會壞掉**。
腳本是冪等的：之後新增詞彙重跑，只會生成新的那幾句。

預估體積：452 句約 15–20 MB，GitHub Pages 免費託管。

---

## 6. 實機驗收清單

以下**全部無法用自動化測試涵蓋**，必須人工確認：

- [ ] 電腦 Chrome：複習卡發音是否自然（差異最明顯，先在這裡測）
- [ ] 進度條右側「US 美式」鈕可點、可切換、長按顯示語音名稱
- [ ] iOS Safari 單獨測一次（語音庫與 Chrome 不同）
- [ ] 跟讀訓練：麥克風權限、錄音、對照播放
- [ ] **麥克風必須 HTTPS**。GitHub Pages 本身是 HTTPS，但不要用 `file://` 開檔測試
- [ ] 手機測完後確認錄音指示燈有熄滅（驗證麥克風釋放）
- [ ] 飛航模式下開啟，確認離線模式可複習

---

## 7. 測試

```bash
npm test        # node --test test/app.test.mjs（時區鎖在測試檔頂端）
```

32 個測試，唯一相依是 `jsdom`。
測試會自動尋找 `app/index.html`（找不到才退而找根目錄）。

**這些測試不是為了覆蓋率**，每一組都對應一個真的發生過的 bug，
註解裡寫明當初壞在哪。改動排程、題型、克漏字邏輯之後務必重跑。

CI 已設定（`.github/workflows/test.yml`），push 到 `main` 或開 PR 會自動執行。

---

## 8. 已知風險與注意事項

**既有 249 筆的 EF 全部偏高**（最低 2.5，因為舊版 EF 只漲不跌）。
新規則要靠之後幾輪複習才會分化，短期內「弱點特訓」仍然不準。

**留存率一開始會看起來變好**，因為「困難」不再算失敗。
這是修正而不是進步，別讀成學習成效提升。

**時區修正會造成一次不連續**。若曾在台北凌晨 0–8 點複習過，
今日統計可能出現一天的落差。只會發生一次。

**部署有相依性**。資料庫 migration 已經跑了，所以必須用這一版 `index.html`。
舊版不會壞（新欄位有預設值），但不會累計失敗次數，留存率會卡在起始值。

**跟讀錄音在 iPhone 上錄到 0 段：兩個真因（2026-08-16 定案）**。實機用
`?debug=1` 的除錯面板取證後定案，前面關於格式的三輪推測都不是病因：

1. **慢速麥克風下的連按兩下。** iPhone 的 `getUserMedia` 實測 1467ms，那段期間
   按鈕毫無回饋，使用者會再按一次；舊的防重入只看 `SH.rec.state`，那時錄音器
   還沒建好，於是同一條串流上跑起兩個 MediaRecorder。桌機幾乎瞬間完成，永遠踩不到。
   → `SH.starting` 閘門 + 按鈕顯示「⏳ 準備中…」。
2. **麥克風串流放久了會啞掉（真正的主因）。** 第二輪取證 10 次取樣：
   串流年齡 0.3s 的 7 次全部成功，19.4s / 27.6s / 27.9s 的 3 次全部 0 段，
   且失敗當下軌道仍回報 `readyState=live`、`muted=false`——iOS 會把閒置的
   麥克風串流靜靜掐掉，狀態旗標完全看不出來，任何「檢查健康後沿用」都會漏。
   與階段無關（第二階段也失敗過），也與播放狀態無關（失敗時全部 paused）。
   → **每次錄音一律重抓串流，錄完立刻釋放**（`shEnsureStream()` 不再有沿用分支）。
   代價是每次 1～2 秒，按鈕顯示「⏳ 準備中…」；副作用是錄音指示燈會早點熄滅。

   附帶保留：`shStopAllPlayback()` 在開錄前停掉所有播放、換階段／換句子時也停播。
   這是第一輪取證時「我的=PLAYING@5.9」推導出來的，後來證明不是主因，
   但同時播放與錄音本來就該避免，予以保留。

**教訓：跨裝置而只在單一平台重現的問題，先做取證頁再動手。** 這兩個真因靠推測都猜不到，
而每一輪盲修都要等使用者實機回報，成本極高。診斷頁保留在 `app/mic-test.html`。

**iOS 錄音格式：不要明寫（2026-08-16 二修）**。第一次修完，症狀從「播不出來」
變成「沒收到音訊」——明寫 `audio/mp4` 會讓 iOS 錄出 0 byte。現在 Safari 一律不指定
格式（交給原生預設），`start()` 帶 1 秒 timeslice（iOS 只在 stop 才給資料時常常整包空），
麥克風軌道若 `ended` 或 `muted` 會重抓。錄到空音訊時會自動退避並在提示裡帶出當時的
格式與段數。**這一區三種寫法都踩過雷，改之前先看測試檔那兩組案例。**

**iOS Safari 播不動自己錄的音（2026-08-16 修）**。實機回報：iPhone 錄完一次，
按播放只跳「無法播放錄音」，看起來像錄音壞掉，實際是回放。兩個 iOS 限制疊在一起：
`blob:` URL 播 MediaRecorder 產物常被拒；每次 `new Audio()` 也不被信任（只放行被手勢
解鎖過的元素）。現在改成重用同一個 `<audio>`，`blob:` 失敗就轉 `data:` URL 重播並記住
偏好；`shPickMime()` 在 Safari 改為優先 `audio/mp4`。錯誤提示會帶上錯誤名稱，方便下次回報。

**Service Worker 快取只收成功的回應（2026-08-16 修）**。`app/sw.js` 原本對同網域資源
是 cache-first 且不看狀態碼就寫快取。音檔尚未生成前 `./audio/*.mp3` 會回 404，
若把 404 存進快取，之後真的放上音檔仍會一直吃到舊的 404。
現已改成只快取 `res.ok` 的回應，並把 `VERSION` 提到 `v2` 清掉既有快取。
**生成音檔那一輪不需要再動 sw.js。**

**兩份重複的縮寫邏輯**。`generate_tts.py` 的 `clean()` 與 `index.html` 的
`cleanForSpeech()` 是同一套規則的兩個實作，改一邊要記得改另一邊。
建議等音檔生成完、縮寫念法定案後，再抽成共用的 JSON 設定。

---

## 9. 刻意沒做的事

| 項目 | 原因 |
|---|---|
| 改用 FSRS | 452 張卡的量級享受不到優勢，先讓留存率跑兩週看數字再決定 |
| 模組化／React 重寫 | 單人自用工具，重寫風險大於收益 |
| 卡片拆成三張獨立排程 | 待複習量會乘三，並破壞既有關卡與統計機制 |
| 句型骨架參數化、語氣強度變體 | 屬於內容生成而非工程問題，且應先看留存率數據 |
| 克漏字快取上限 | 452 筆規模下無實質影響 |

---

## 10. 下一步的判斷依據

先把東西用起來，**盯首頁的真實留存率**：

| 留存率 | 意義 | 動作 |
|---|---|---|
| ≥ 90% | 偏簡單 | 調降自動升級門檻，讓題型更早變難 |
| 80–90% | 健康 | 不動 |
| < 70% | 偏難 | 新卡進太快，調低每日上限；或檢查 leech 清單改寫卡片 |

自動升級的門檻（`reps >= 2`、`ef >= 2.0` 等）、每日 20 張上限、克漏字 6 字上限，
**這些數字都是估的，沒有實證依據**。留存率就是校準它們的基準。
在有兩週數據之前，不建議再加新功能。
