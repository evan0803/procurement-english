// 採購英文複習網站 — 回歸測試
//
// 執行：npm test  （＝ node --test test/app.test.mjs）
// 需求：npm i -D jsdom
//
// 這些測試不是為了覆蓋率，而是釘住「曾經真的壞過」的地方。
// 每一組都對應一個實際發生過的 bug，改動後若有人再踩到就會紅燈。

// 曆日相關的測試綁定台北時區。時區設定寫在這裡而不是 npm script 的
// `TZ=... node` 前綴，因為 Windows 的 npm 走 cmd.exe，那個前綴會直接報
// 「'TZ' 不是內部或外部命令」。寫在這裡本機與 CI（UTC）行為才一致。
process.env.TZ = 'Asia/Taipei';

import { test, describe, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';

// repo 目前是 app/index.html；若之後移到根目錄也能自動找到。
const CANDIDATES = ['../app/index.html', '../index.html', './index.html'];
const HTML = (() => {
  for (const rel of CANDIDATES) {
    const abs = fileURLToPath(new URL(rel, import.meta.url));
    if (existsSync(abs)) return abs;
  }
  throw new Error('找不到 index.html，試過：' + CANDIDATES.join(', '));
})();

let win;

before(() => {
  const dom = new JSDOM(readFileSync(HTML, 'utf8'), {
    runScripts: 'dangerously',
    pretendToBeVisual: true,
    // jsdom 沒有 origin 時會停用 localStorage 並丟 SecurityError
    url: 'https://evan0803.github.io/procurement-english/app/',
    beforeParse(w) {
      w.fetch = () => Promise.reject(new Error('offline in test'));
      w.speechSynthesis = { getVoices: () => [], cancel() {}, speak() {}, onvoiceschanged: null };
      w.SpeechSynthesisUtterance = function () {};
    },
  });
  win = dom.window;
});

const run = (src) => win.eval(src);

const card = (over = {}) => ({
  id: 't1', type: 'word', category: '測試',
  english: 'expedite', chinese: '加速',
  collocation: 'expedite the shipment',
  example: 'Please expedite the shipment before Friday.',
  example_zh: '請在週五前加快出貨。',
  sm2: { reps: 0, interval: 0, ef: 2.5, next: null, lapses: 0, reviews: 0, lastQ: null },
  ...over,
});

// ────────────────────────────────────────────────────────────────
describe('日期：必須用本地曆日，不能用 UTC', () => {
  // Bug：todayStr() 原本是 toISOString().slice(0,10)。台北午夜到早上 8 點
  // 會回傳前一天，導致連續天數、今日統計、到期判斷全部差一天。
  const cases = [
    ['2026-08-17T07:30:00+08:00', '2026-08-17'],
    ['2026-08-17T00:05:00+08:00', '2026-08-17'],
    ['2026-03-01T00:30:00+08:00', '2026-03-01'],   // 跨月
    ['2026-12-31T23:00:00+08:00', '2026-12-31'],   // 跨年
  ];
  for (const [iso, expected] of cases) {
    test(`localDateStr(${iso}) === ${expected}`, () => {
      assert.equal(run(`localDateStr(new Date('${iso}'))`), expected);
    });
  }

  test('排程產生的到期日格式正確', () => {
    const next = run(`(() => { const c = ${JSON.stringify(card())}; sm2(c, 4); return c.sm2.next; })()`);
    assert.match(next, /^\d{4}-\d{2}-\d{2}$/);
  });
});

// ────────────────────────────────────────────────────────────────
describe('評分語意：只有「再複習」算失敗', () => {
  const grade = (seq) => run(`(() => {
    const c = ${JSON.stringify(card())};
    ${seq.map(q => `sm2(c, ${q});`).join(' ')}
    return c.sm2;
  })()`);

  test('再複習(1) 算失敗，lapses 增加、reps 歸零', () => {
    const s = grade([4, 4, 1]);
    assert.equal(s.lapses, 1);
    assert.equal(s.reps, 0);
  });

  test('困難(2) 算通過，lapses 不動、reps 照加', () => {
    const s = grade([2, 2]);
    assert.equal(s.lapses, 0);
    assert.equal(s.reps, 2);
  });

  test('失敗會把 EF 壓下來（舊版 EF 只漲不跌）', () => {
    assert.ok(grade([1]).ef < 2.5);
    assert.ok(grade([2]).ef < 2.5);
  });

  test('連按困難時間隔必須成長，不能卡在 1 天', () => {
    // Bug：round(1 * 1.2) === 1，短間隔被四捨五入吃掉，卡片永遠出不來。
    const ivs = run(`(() => {
      const c = ${JSON.stringify(card())}; const out = [];
      for (let i = 0; i < 5; i++) { sm2(c, 2); out.push(c.sm2.interval); }
      return out;
    })()`);
    for (let i = 1; i < ivs.length; i++) assert.ok(ivs[i] > ivs[i - 1], `間隔未成長：${ivs}`);
  });
});

// ────────────────────────────────────────────────────────────────
describe('過關門檻：不能被「困難」灌水', () => {
  // Bug：把困難改成通過之後，reps 會因困難而增加，而 isGraduated 只看 reps，
  // 於是連按兩次困難就能解鎖下一關十個新字。
  const grad = (seq) => run(`(() => {
    const c = ${JSON.stringify(card())};
    ${seq.map(q => `sm2(c, ${q});`).join(' ')}
    return isGraduated(c);
  })()`);

  test('連按兩次困難不得過關', () => assert.equal(grad([2, 2]), false));
  test('連按三次困難仍不得過關', () => assert.equal(grad([2, 2, 2]), false));
  test('連續兩次良好可過關', () => assert.equal(grad([4, 4]), true));
  test('困難兩次後接一次良好才過關', () => assert.equal(grad([2, 2, 4]), true));

  test('舊資料沒有 lastQ 時不阻擋（向後相容）', () => {
    const legacy = card({ sm2: { reps: 3, interval: 5, ef: 2.5, next: '2026-08-16', lapses: 0, reviews: 3 } });
    assert.equal(run(`isGraduated(${JSON.stringify(legacy)})`), true);
  });
});

// ────────────────────────────────────────────────────────────────
describe('自動升級：吃力的卡不該被推去更難的題型', () => {
  // Bug：只看 reps，於是一直按困難的卡 reps 照爬，被升級到克漏字甚至產出。
  const mode = (reps, ef) => run(`effectiveQmode(${JSON.stringify(card({
    sm2: { reps: 0, interval: 5, ef: 2.5, next: '2026-08-16', lapses: 0, reviews: 5, lastQ: 4 },
  }))})`.replace('"reps":0', `"reps":${reps}`).replace('"ef":2.5', `"ef":${ef}`));

  test('新卡走辨識', () => assert.equal(mode(0, 2.5), 'recog'));
  test('熟了且不吃力 → 克漏字', () => assert.equal(mode(2, 2.5), 'cloze'));
  test('reps 夠但 EF 低 → 退回辨識', () => assert.equal(mode(2, 1.9), 'recog'));
  test('很熟且輕鬆 → 產出', () => assert.equal(mode(4, 2.5), 'prod'));
  test('reps 很高但很吃力 → 仍退回辨識', () => assert.equal(mode(6, 1.6), 'recog'));
});

// ────────────────────────────────────────────────────────────────
describe('克漏字', () => {
  const cz = (c) => run(`buildCloze(${JSON.stringify(c)})`);

  test('挖空的是搭配，不是隨便一個字', () => {
    const r = cz(card({ id: 'c1' }));
    assert.equal(r.answer, 'expedite the shipment');
  });

  test('標點留在空格外面', () => {
    // Bug：曾經把句號一起挖掉，變成 [equipment sourcing.]
    const r = cz(card({ id: 'c2', collocation: 'equipment sourcing',
      english: 'equipment sourcing',
      example: 'My expertise lies in mechanical and equipment sourcing.' }));
    assert.ok(!r.answer.includes('.'), `答案含標點：${r.answer}`);
    assert.ok(r.after.startsWith('.'));
  });

  test('挑關鍵詞最密集處，而非第一個命中', () => {
    // Bug：曾經挖到句首那個 rate，而不是 fully burdened rate
    const r = cz(card({ id: 'c3', english: 'fully burdened rate',
      collocation: 'the fully burdened rate',
      example: 'The rate we use is always the fully burdened rate, including benefits.' }));
    assert.ok(r.answer.includes('burdened'), `挖錯位置：${r.answer}`);
  });

  test('不得挖掉超過半句', () => {
    const r = cz(card({ id: 'c4' }));
    const total = 'Please expedite the shipment before Friday.'.split(/\s+/).length;
    assert.ok(r.words <= Math.ceil(total / 2), `挖太多：${r.words}/${total}`);
  });

  test('沒有例句時回傳 null（呼叫端會退回辨識卡）', () => {
    assert.equal(cz(card({ id: 'c5', example: '', collocation: null })), null);
  });

  test('內容更新後快取必須失效', () => {
    // Bug：_clozeMemo 以 id 為 key 且從不清除，重新匯入同 id 的卡會顯示舊句子。
    const out = run(`(() => {
      const c = ${JSON.stringify(card({ id: 'memo1' }))};
      const a = buildCloze(c).answer;
      c.example = 'We asked them to expedite the delivery this morning.';
      c.collocation = 'expedite the delivery';
      invalidateClozeCache();
      return [a, buildCloze(c).answer];
    })()`);
    assert.notEqual(out[0], out[1]);
    assert.equal(out[1], 'expedite the delivery');
  });
});

// ────────────────────────────────────────────────────────────────
describe('離線進度不得被伺服器蓋掉', () => {
  // Bug：載入時是 progMap[id] || sm2Cache[id]，伺服器無條件優先，
  // 離線評的分在下次同步時無聲消失。
  test('待同步佇列會記錄未推送的卡片', () => {
    const n = run(`(() => {
      const before = pendingCount();
      markPending('offline-card');
      const after = pendingCount();
      clearPending('offline-card');
      return [before, after, pendingCount()];
    })()`);
    assert.equal(n[1], n[0] + 1);
    assert.equal(n[2], n[0]);
  });
});

// ────────────────────────────────────────────────────────────────
describe('Leech 與留存率', () => {
  test('達門檻才標記為反覆失敗', () => {
    assert.equal(run(`isLeech(${JSON.stringify(card({ sm2: { reps: 0, interval: 1, ef: 2, next: 'x', lapses: 4, reviews: 9, lastQ: 1 } }))})`), false);
    assert.equal(run(`isLeech(${JSON.stringify(card({ sm2: { reps: 0, interval: 1, ef: 2, next: 'x', lapses: 5, reviews: 9, lastQ: 1 } }))})`), true);
  });

  test('樣本太少時不顯示留存率，避免誤導', () => {
    assert.equal(run(`trueRetention([${JSON.stringify(card({ sm2: { reps: 1, interval: 1, ef: 2.5, next: 'x', lapses: 0, reviews: 3, lastQ: 4 } }))}])`), null);
  });

  test('留存率 = (總評分 - 失敗) / 總評分', () => {
    const r = run(`trueRetention([${JSON.stringify(card({ sm2: { reps: 1, interval: 1, ef: 2.5, next: 'x', lapses: 2, reviews: 20, lastQ: 4 } }))}])`);
    assert.equal(r.pct, 90);
  });
});

// ────────────────────────────────────────────────────────────────
describe('三種題型都要能完整渲染', () => {
  for (const [label, reps, ef] of [['辨識', 0, 2.5], ['克漏字', 2, 2.5], ['產出', 4, 2.5]]) {
    test(`${label}卡：正面與背面都不拋錯`, () => {
      const out = run(`(() => {
        const c = ${JSON.stringify(card())};
        c.sm2.reps = ${reps}; c.sm2.ef = ${ef}; c.sm2.next = '2026-08-16';
        DB.cards = [c]; DB.loaded = true;
        S = { queue: [c], idx: 0, reviewed: 0, flipped: false, cats: [], dates: [], types: [] };
        showCard();
        const front = document.getElementById('fc-en').textContent;
        const spk = document.getElementById('fc-spk-front').style.display;
        flipCard();
        return { mode: S.mode, front, spk, back: document.getElementById('fc-ex-text').innerHTML };
      })()`);
      assert.ok(out.front.length > 0, '正面是空的');
      assert.ok(out.back.length > 0, '背面是空的');
      // 克漏字/產出模式的正面朗讀鈕會直接送出答案，必須隱藏
      if (out.mode !== 'recog') assert.equal(out.spk, 'none', '朗讀鈕沒藏起來，會洩漏答案');
    });
  }
});

// ────────────────────────────────────────────────────────────────
describe('跟讀回放：iOS 播不動 blob: 時要能自救', () => {
  // Bug：iPhone 上錄完一次，按播放只跳「無法播放錄音」，看起來像錄音壞掉。
  // 實際是 iOS Safari 對 MediaRecorder 產出的 blob: URL 支援不穩，
  // 必須改走 data: URL；且播放器要重用同一個 <audio>（iOS 只放行被手勢解鎖過的那個）。
  const stub = (prefer) => `
    window.__played = [];
    window.Audio = function () {
      this.play = () => {
        window.__played.push(String(this.src));
        return String(this.src).startsWith('blob:')
          ? Promise.reject({ name: 'NotSupportedError' })   // 模擬 iOS 的行為
          : Promise.resolve();
      };
      this.pause = () => {};
      this.removeAttribute = () => {};
    };
    window.FileReader = function () {
      this.readAsDataURL = () => { this.result = 'data:audio/mp4;base64,AAAA'; this.onload(); };
    };
    SH.myAudio = null; SH.dataUrl = null; SH.preferDataUrl = ${prefer};
    SH.blob = { type: 'audio/mp4' }; SH.blobUrl = 'blob:fake-recording';
  `;

  test('blob: 被拒之後自動改用 data: 重播', async () => {
    const r = await run(`(async () => {
      ${stub(false)}
      await shPlayMine();
      await new Promise(res => setTimeout(res, 0));
      return { played: window.__played, prefer: SH.preferDataUrl };
    })()`);
    assert.equal(r.played.length, 2, `應該試兩次（blob → data），實際：${r.played.length}`);
    assert.ok(r.played[0].startsWith('blob:'), '第一次應先試 blob:');
    assert.ok(r.played[1].startsWith('data:'), `退回時沒有改用 data:，實際：${r.played[1]}`);
    assert.equal(r.prefer, true, '沒有記住偏好，下次還會再撞一次');
  });

  test('記住偏好後直接走 data:，不再空試 blob:', async () => {
    const r = await run(`(async () => {
      ${stub(true)}
      await shPlayMine();
      await new Promise(res => setTimeout(res, 0));
      return window.__played;
    })()`);
    assert.equal(r.length, 1);
    assert.ok(r[0].startsWith('data:'));
  });

  test('播放元素重用同一個，不是每次 new Audio', () => {
    const same = run(`(() => { SH.myAudio = null; const a = shAudioEl(); return a === shAudioEl(); })()`);
    assert.equal(same, true);
  });

  test('Safari 不指定錄音格式，交給瀏覽器原生預設', () => {
    // Bug：明寫 audio/webm 會錄出 Safari 自己播不了的檔；改成明寫 audio/mp4
    // 又變成整包 0 byte。兩種都踩過，只有「不指定」沒出過事。
    const picked = run(`(() => {
      const orig = navigator.userAgent;
      Object.defineProperty(navigator, 'userAgent', { configurable: true,
        value: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1' });
      window.MediaRecorder = function () {};
      window.MediaRecorder.isTypeSupported = () => true;   // 全部都說支援，看它挑哪個
      const m = shPickMime();
      Object.defineProperty(navigator, 'userAgent', { configurable: true, value: orig });
      return m;
    })()`);
    assert.equal(picked, '', `Safari 不該指定格式，實際指定了：${picked}`);
  });
});

// ────────────────────────────────────────────────────────────────
describe('跟讀錄音：空音訊與失效的麥克風串流', () => {
  // Bug：iPhone 上錄完跳「沒收到音訊」。成因有二——iOS 只在 stop 那刻給資料時
  // 常常整包空的（要 timeslice），以及播放其他音訊後麥克風軌道會變 muted。
  const recStub = `
    window.__gum = 0;
    window.__started = null;
    const track = (state) => ({ readyState: state.readyState || 'live', muted: !!state.muted, stop() { this.readyState = 'ended'; } });
    window.__mkStream = (opts) => ({ getAudioTracks: () => [track(opts || {})], getTracks() { return this.getAudioTracks(); } });
    navigator.mediaDevices = {
      getUserMedia: async () => { window.__gum++; return window.__mkStream({}); }
    };
    window.MediaRecorder = function (stream, opts) {
      this.stream = stream; this.state = 'inactive';
      this.mimeType = (opts && opts.mimeType) || 'audio/mp4';
      this.start = (slice) => { window.__started = slice === undefined ? 'no-timeslice' : slice; this.state = 'recording'; };
      this.stop = () => { this.state = 'inactive'; if (this.onstop) this.onstop(); };
    };
    window.MediaRecorder.isTypeSupported = () => true;
    SH.stream = null; SH.rec = null; SH.chunks = [];
    SH.myAudio = null; SH.starting = false;
    URL.createObjectURL = () => 'blob:test'; URL.revokeObjectURL = () => {};
    SH.skipMime = false; SH.forceFreshStream = false;
  `;

  test('錄音要帶 timeslice，不能只等 stop 才拿資料', async () => {
    const started = await run(`(async () => { ${recStub} await shToggleRec(); clearTimeout(SH.recTimer); return window.__started; })()`);
    assert.notEqual(started, 'no-timeslice', 'start() 沒帶 timeslice，iOS 會錄到空的');
    assert.ok(Number(started) > 0);
  });

  test('錄到空音訊時，下一次自動改用瀏覽器預設格式並重抓串流', async () => {
    const r = await run(`(async () => {
      ${recStub}
      await shToggleRec();
      SH.chunks = [];            // 模擬 iOS：一段資料都沒收到
      SH.rec.stop();
      clearTimeout(SH.recTimer);
      return { skipMime: SH.skipMime, fresh: SH.forceFreshStream, blob: SH.blob };
    })()`);
    assert.equal(r.skipMime, true, '沒有改成不指定格式，下次還會再錄一次空的');
    assert.equal(r.fresh, true, '沒有標記重抓串流');
    assert.equal(r.blob, null);
  });

  test('麥克風軌道被靜音時要重抓，不能沿用', async () => {
    const gum = await run(`(async () => {
      ${recStub}
      SH.stream = window.__mkStream({ muted: true });   // iOS 播完別的音訊後的狀態
      await shToggleRec();
      clearTimeout(SH.recTimer);
      return window.__gum;
    })()`);
    assert.equal(gum, 1, 'muted 的軌道被沿用了，錄出來會是空的');
  });

  test('取用麥克風很慢時連按兩下，只能起一個錄音器', async () => {
    // Bug：iPhone 的 getUserMedia 實測要 1467ms，那段期間按鈕沒有任何變化，
    // 使用者會再按一次。舊版的防重入只看 SH.rec.state，那時錄音器還沒建好，
    // 於是同一條串流上跑起兩個 MediaRecorder，錄出來是空的。
    // 桌機的 getUserMedia 幾乎瞬間完成，所以只有手機會踩到。
    const r = await run(`(async () => {
      ${recStub}
      window.__made = 0;
      const Orig = window.MediaRecorder;
      window.MediaRecorder = function (s, o) { window.__made++; return new Orig(s, o); };
      window.MediaRecorder.isTypeSupported = () => true;
      navigator.mediaDevices.getUserMedia = () => new Promise(res =>
        setTimeout(() => { window.__gum++; res(window.__mkStream({})); }, 300));  // 模擬慢速
      const p1 = shToggleRec();
      const p2 = shToggleRec();          // 使用者在等待期間又按了一次
      await Promise.all([p1, p2]);
      clearTimeout(SH.recTimer);
      return { 建立的錄音器: window.__made, 索取麥克風: window.__gum };
    })()`);
    assert.equal(r.建立的錄音器, 1, `同時起了 ${r.建立的錄音器} 個錄音器`);
    assert.equal(r.索取麥克風, 1);
  });

  test('播放中開錄：先停播放並重抓串流', async () => {
    // Bug（實機除錯面板取證）：第三階段第一次錄音是 0 段。當下狀態
    // 「我的=PLAYING@5.9」——上一段錄音還在播就開錄，iOS 一段資料都不給。
    // 成功的幾次都是全部 paused + 新鮮串流，所以有東西在播就要停掉並重抓。
    const r = await run(`(async () => {
      ${recStub}
      let paused = false;
      SH.myAudio = { paused: false, pause() { paused = true; this.paused = true; }, removeAttribute() {} };
      SH.stream = window.__mkStream({});          // 軌道本身看起來是好的
      await shToggleRec();
      clearTimeout(SH.recTimer);
      return { 播放被停掉: paused, 重抓次數: window.__gum };
    })()`);
    assert.equal(r.播放被停掉, true, '沒有先停掉正在播放的音訊');
    assert.equal(r.重抓次數, 1, '播放過後沒有重抓串流，iOS 上會錄到空的');
  });

  test('換階段時要停掉還在播的音訊', () => {
    const paused = run(`(() => {
      let p = false;
      SH.myAudio = { paused: false, pause() { p = true; this.paused = true; }, removeAttribute() {} };
      SH.queue = [{ id: 'x', english: 'test one two', example: 'This is a test sentence.' }];
      SH.idx = 0; SH.stage = 2; SH.listens = 2;
      shNextStage();
      return p;
    })()`);
    assert.equal(paused, true, '換到第三階段時，上一段錄音還在播');
  });

  test('每次錄音都重抓串流，即使舊的看起來還健康', async () => {
    // Bug（實機除錯面板，10 次取樣）：串流年齡 0.3s 的 7 次全部成功；
    // 19.4s / 27.6s / 27.9s 的 3 次全部錄到 0 段——而且失敗當下軌道仍回報
    // readyState=live、muted=false。iOS 會把閒置的麥克風串流靜靜掐掉，
    // 狀態旗標看不出來，所以「檢查健康後沿用」一定會漏，只能每次重抓。
    const r = await run(`(async () => {
      ${recStub}
      SH.stream = window.__mkStream({});                // live 且未靜音，看起來完全健康
      await shToggleRec();
      clearTimeout(SH.recTimer);
      return { 重抓次數: window.__gum, 用的是新串流: SH.stream !== null };
    })()`);
    assert.equal(r.重抓次數, 1, '沿用了看起來健康的舊串流，iOS 上會錄到 0 段');
  });

  test('錄完就釋放麥克風（指示燈不該一直亮）', async () => {
    const released = await run(`(async () => {
      ${recStub}
      await shToggleRec();
      SH.chunks = [{ size: 10 }];
      SH.rec.stop();
      return SH.stream === null;
    })()`);
    assert.equal(released, true, '錄完沒有釋放麥克風');
  });
});
