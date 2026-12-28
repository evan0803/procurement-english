// 「每天 5 句」試用頁：釘住選題組成、兩鍵排程與舊頁一致、進度讀取失敗不得覆蓋。
process.env.TZ = 'Asia/Taipei';
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';

const open = (file, fetchImpl) => new JSDOM(readFileSync(new URL('../app/' + file, import.meta.url), 'utf8'), {
  runScripts: 'dangerously', pretendToBeVisual: true, url: 'https://evan0803.github.io/procurement-english/app/' + file,
  beforeParse(w) {
    w.fetch = fetchImpl || (() => Promise.reject(new Error('offline')));
    w.speechSynthesis = { getVoices: () => [], cancel() {}, speak() {} };
    w.SpeechSynthesisUtterance = function () {};
    w.scrollTo = () => {};
    w.HTMLMediaElement.prototype.pause = () => {};
    w.HTMLMediaElement.prototype.play = () => Promise.resolve();
  },
}).window;
const plain = o => JSON.parse(JSON.stringify(o));
let q, idx;
before(() => { q = open('quick.html'); idx = open('index.html'); });

const old = (id, next, reps) => ({ id, example: 'x', sm2: { reps, next } });
const fresh = (id, d) => ({ id, example: 'x', created_at: d, sm2: { reps: 0, next: null } });
const pick = (all, skip = []) => { q.__a = all; q.__s = skip; return plain(q.eval("pickRound(__a,'2026-12-28',new Set(__s)).map(c=>c.id)")); };

test('一輪 = 3 舊 + 2 新；最不熟與最近匯入優先；未到期不出', () => {
  const all = [old('o1','2026-09-01',4), old('o2','2026-09-02',1), old('o3','2026-09-01',3), old('o4','2026-09-03',3),
    old('future','2027-01-01',1), fresh('n1','2026-06-01'), fresh('n2','2026-12-06'), fresh('n3','2026-11-01')];
  assert.deepEqual(pick(all), ['o2','n2','o3','n3','o4']);
  assert.deepEqual(pick(all, ['o2','n2']), ['o3','n3','o4','n1','o1']);
});
test('舊卡中有自然語音檔的先出', () => {
  q.__a = [old('a','2026-01-01',1), old('b','2026-01-01',4), old('c','2026-01-01',2)];
  assert.deepEqual(plain(q.eval("pickRound(__a,'2026-12-28',new Set(),new Set(['b'])).map(c=>c.id)")), ['b','a','c']);
});
test('一邊不足時由另一邊補滿', () => {
  assert.equal(pick([1,2,3,4,5,6].map(i => fresh('n'+i,'2026-01-0'+i))).length, 5);
  assert.equal(pick([1,2,3,4,5,6].map(i => old('o'+i,'2026-01-01',1))).length, 5);
});
test('兩鍵排程與 index.html 的 sm2() 完全一致', () => {
  for (const s of [{reps:0,interval:0},{reps:1,interval:1},{reps:3,interval:15},{reps:4,interval:38}])
    for (const ok of [true, false]) {
      const st = { ef: 2.5, next: null, lapses: 0, reviews: 2, lastQ: null, ...s };
      q.__x = plain(st); idx.__x = { sm2: plain(st) };
      assert.deepEqual(plain(q.eval(`schedule(__x,${ok})`)), plain(idx.eval(`sm2(__x,${ok ? 4 : 1}).sm2`)));
    }
});
test('重點詞標示會跳脫 HTML', () => {
  q.__c = { example: 'Ask <b> to expedite the shipment now.', collocation: 'expedite the shipment', english: 'expedite' };
  assert.equal(q.eval('highlight(__c)'), 'Ask &lt;b&gt; to <mark>expedite the shipment</mark> now.');
});
test('進度讀取失敗時不得把卡片當成新卡，也不得寫回雲端', async () => {
  let posts = 0;
  const w = open('quick.html', (u, o = {}) => {
    if (o.method === 'POST') posts++;
    if (String(u).includes('vocabulary?')) return Promise.resolve({ ok: true, text: async () => JSON.stringify([{ id: 'a', example: 'x' }]) });
    return Promise.reject(new Error('fail'));
  });
  await new Promise(r => setTimeout(r, 30));
  assert.equal(posts, 0);
  assert.equal(w.document.getElementById('v-load').hidden, false);
});
