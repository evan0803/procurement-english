// 「每天 5 句」quick.html：釘住排程、選題、填空位置、改判與同步這些壞了會默默傷到進度的地方。
process.env.TZ = 'Asia/Taipei';
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';

const TODAY = '2026-12-29';
const tick = (ms = 30) => new Promise(r => setTimeout(r, ms));
const open = (file, { fetchImpl, store } = {}) => new JSDOM(readFileSync(new URL('../app/' + file, import.meta.url), 'utf8'), {
  runScripts: 'dangerously', pretendToBeVisual: true, url: 'https://evan0803.github.io/procurement-english/app/' + file,
  beforeParse(w) {
    Object.entries(store || {}).forEach(([k, v]) => w.localStorage.setItem(k, JSON.stringify(v)));
    w.fetch = fetchImpl || (() => Promise.reject(new Error('offline')));
    w.speechSynthesis = { getVoices: () => [], cancel() {}, speak() {} };
    w.SpeechSynthesisUtterance = function () {};
    w.scrollTo = () => {};
    w.HTMLMediaElement.prototype.pause = () => {};
    w.HTMLMediaElement.prototype.play = () => Promise.resolve();
  },
}).window;
const plain = o => JSON.parse(JSON.stringify(o));
const sm2 = (o = {}) => ({ reps: 0, interval: 0, ef: 2.5, next: null, lapses: 0, reviews: 0, lastQ: null, ...o });
let q, idx;
before(() => { q = open('quick.html'); idx = open('index.html'); });

// ── 排程 ──
test('準時複習時，三種結果與 index.html 的 sm2() 完全一致', () => {
  const today = q.eval('localDateStr()');
  for (const s of [{ reps: 0, interval: 0, next: today, lapses: 1 }, { reps: 1, interval: 1, next: today }, { reps: 3, interval: 15, next: today }, { reps: 4, interval: 38, ef: 2.7, next: today }])
    for (const [v, grade] of [['fail', 1], ['hard', 2], ['good', 4]]) {
      q.__x = sm2(s); idx.__x = { sm2: sm2(s) };
      assert.deepEqual(plain(q.eval(`schedule(__x,'${v}','${today}')`)), plain(idx.eval(`sm2(__x,${grade}).sm2`)), v + JSON.stringify(s));
    }
});
test('第一次見面就會，3 天後再確認；漏過再答對，明天就考', () => {
  const run = (s, v) => { q.__x = s; return plain(q.eval(`schedule(__x,'${v}','${TODAY}')`)); };
  assert.equal(run(sm2(), 'good').interval, 3);
  assert.equal(run(sm2(), 'hard').interval, 1);
  assert.equal(run(run(sm2(), 'fail'), 'good').interval, 1);
  assert.equal(run({ ...run(sm2(), 'good'), next: TODAY }, 'good').interval, 8);
});
test('逾期還答得出來，把逾期天數的一半算進間隔；最長一年', () => {
  const run = (s, v = 'good') => { q.__x = sm2(s); return plain(q.eval(`schedule(__x,'${v}','${TODAY}')`)); };
  assert.equal(run({ reps: 3, interval: 15, next: '2026-09-04' }).interval, Math.round((15 + 58) * 2.5));
  assert.equal(run({ reps: 4, interval: 200, next: '2026-09-04' }).interval, 365);
  assert.equal(run({ reps: 3, interval: 15, next: '2026-09-04' }, 'fail').next, TODAY);
  assert.equal(run({ reps: 1, interval: 1, next: TODAY }, 'easy').interval, 180);
});

// ── 選題 ──
const card = (id, o = {}) => ({ id, type: 'phrase', english: id, example: 'We ' + id + ' it today.', created_at: '2026-01-01', ...o, sm2: sm2(o.sm2) });
const pick = (cards, unknown = [], n = 5) => { q.__a = cards; q.__u = unknown; return plain(q.eval(`pickRound(__a,'${TODAY}',new Set(),new Set(__u),${n}).map(c=>c.id)`)); };
const due = (id, next, interval, o) => card(id, { ...o, sm2: { reps: 2, interval, next, reviews: 2 } });
test('正在記的先出，新句的量看複習消化得了多少', () => {
  const fresh = ['n1', 'n2', 'n3'].map(i => card(i)), stale = ['s1', 's2', 's3', 's4'].map(i => due(i, '2026-08-20', 15));
  const follow = n => Array.from({ length: n }, (_, i) => due('f' + i, '2026-12-2' + (8 - i % 3), 1 + i));
  assert.deepEqual(pick([...stale, ...fresh]), ['n1', 'n2', 's1', 's2', 's3']);
  assert.deepEqual(pick([...stale, ...fresh, ...follow(2)]), ['f0', 'f1', 'n1', 'n2', 's1']);
  assert.deepEqual(pick([...stale, ...fresh, ...follow(4)]), ['f0', 'f1', 'f2', 'f3', 'n1']);
  assert.deepEqual(pick([...stale, ...fresh, ...follow(7)]), ['f0', 'f1', 'f2', 'f3', 'f4']);
});
test('同一句話只出一次，留練過最多次的；未到期的不出', () => {
  const same = { example: 'This is the final deliverable.' };
  assert.deepEqual(pick([card('a', same), card('b', { ...same, example: 'This is the final deliverable' , sm2: { reps: 2, interval: 6, next: '2027-01-05', reviews: 3 } })]), []);
});
test('標過還不會的優先，太長的句子排後面，越近匯入越前面', () => {
  const long = Array(30).fill('word').join(' ');
  assert.deepEqual(pick([card('long', { example: long, created_at: '2026-12-20' }), card('old'), card('new', { created_at: '2026-12-06' }), card('mark')], ['mark']), ['mark', 'new', 'old', 'long']);
});

// ── 填空位置 ──
test('空格要包到目標字與它的介系詞，拼回去必須等於原句', () => {
  const cases = [
    [{ type: 'word', english: 'streamline', collocation: 'streamline the approval process', example: 'We need to streamline the approval process.' }, 'streamline the approval process'],
    [{ type: 'phrase', english: 'coordinate with the marketing team', collocation: 'coordinate with', example: "I'll coordinate with the marketing team." }, 'coordinate with'],
    [{ type: 'phrase', english: 'compensate customers for the delay', collocation: 'compensate for', example: 'The company agreed to compensate customers for the delay.' }, 'compensate customers for'],
    [{ type: 'phrase', english: 'push back', collocation: null, example: 'Expect some pushback from the board.' }, 'pushback'],
    [{ type: 'phrase', english: 'in terms of', collocation: null, example: 'In terms of key success factors, there are two.' }, 'In terms of'],
    [{ type: 'phrase', english: 'market price', collocation: null, example: 'Your quote is above market price. Can you reconsider?' }, 'market price'],
  ];
  cases.forEach(([c, want], i) => {
    q.__c = { id: 'c' + i, ...c };
    const g = plain(q.eval('buildCloze(__c)'));
    assert.equal(g.answer, want);
    assert.equal(g.before + g.answer + g.after, c.example);
  });
});

// ── 開啟、作答、改判、同步 ──
const rows = ['a', 'b', 'c', 'd', 'e', 'f'].map(i => ({ id: i, type: 'phrase', english: 'verb' + i, chinese: '', example: `We verb${i} the plan today.`, example_zh: '中', collocation: null, created_at: '2026-01-01' }));
const reply = (vocab, prog, posts) => (u, o = {}) => {
  u = String(u);
  if (o.method === 'POST') { posts.push([u.split('/v1/')[1], JSON.parse(o.body)]); return Promise.resolve({ ok: true, text: async () => '' }); }
  if (u.includes('vocabulary?')) return vocab ? Promise.resolve({ ok: true, text: async () => JSON.stringify(vocab) }) : Promise.reject(new Error('x'));
  if (u.includes('study_progress?')) return prog ? Promise.resolve({ ok: true, text: async () => JSON.stringify(prog) }) : Promise.reject(new Error('x'));
  if (u.includes('daily_stats?')) return Promise.resolve({ ok: true, text: async () => '[]' });
  return Promise.reject(new Error('x'));
};
const settled = { prcmt_quick_rows: rows, prcmt_sm2_v2: { a: sm2({ reps: 3, interval: 15, next: '2026-08-20', reviews: 3 }) } };

test('手機有快取就立刻出題，不等網路；沒網路也能作答並記欠', async () => {
  const w = open('quick.html', { store: settled });
  assert.equal(w.eval('view'), 'listen');
  await tick();
  w.eval('started=true;question(false);settle("good")');
  await tick();
  assert.equal(Object.keys(JSON.parse(w.localStorage.getItem('prcmt_pending_v1'))).length, 1);
});
test('進度讀取失敗不得把學過的當成沒學過，也不得寫回雲端', async () => {
  const posts = [], w = open('quick.html', { fetchImpl: reply(rows, null, posts) });
  await tick();
  assert.equal(posts.length, 0);
  assert.equal(w.eval('view'), 'load');
});
test('只有詞彙快取、進度快取不見時，要等雲端', () => {
  assert.equal(open('quick.html', { store: { prcmt_quick_rows: rows } }).eval('view'), 'load');
});
test('改判從作答前重算：次數只算一次，最後送出的是「不會」', async () => {
  const posts = [], w = open('quick.html', { store: settled, fetchImpl: reply(rows, [{ vocabulary_id: 'a', ease_factor: 2.5, interval_days: 15, repetitions: 3, next_review: '2026-08-20', lapses: 0, total_reviews: 3 }], posts) });
  await tick();
  w.eval('started=true;question(false);settle("good");settle("easy");settle("fail")');
  await tick();
  const id = w.eval('cur.id'), last = posts.filter(p => p[0] === 'study_progress').map(p => p[1][0]).filter(r => r.vocabulary_id === id).at(-1);
  assert.equal(last.repetitions, 0);
  assert.equal(last.total_reviews, (id === 'a' ? 3 : 0) + 1);
  assert.equal(posts.filter(p => p[0] === 'daily_stats').at(-1)[1].reviewed, 1);
  assert.deepEqual(plain(w.eval('[round.passed, round.miss[cur.id], round.queue.indexOf(cur.id)]')), [0, 1, 2]);
});
test('合併：評分次數多的是新的；一樣多而本機還沒上傳，以本機為準', () => {
  const w = open('quick.html', { store: { ...settled, prcmt_sm2_v2: { a: sm2({ reps: 9, reviews: 4 }), b: sm2({ reps: 9, reviews: 4 }), c: sm2({ reps: 9, reviews: 4 }), d: sm2({ reps: 9, reviews: 4 }) }, prcmt_pending_v1: { c: 1, d: 1 } } });
  w.__p = [['a', 3], ['b', 5], ['c', 4], ['d', 5]].map(([i, n]) => ({ vocabulary_id: i, ease_factor: 2.5, interval_days: 1, repetitions: 1, next_review: '2027-01-01', lapses: 0, total_reviews: n }));
  w.__r = rows;
  w.eval('merge(__r,__p)');
  assert.deepEqual(plain(w.eval("['a','b','c','d'].map(i=>find(i).sm2.reps)")), [9, 1, 9, 1]);
});
test('做到一半關掉，再開接著做', () => {
  const day = q.eval('localDateStr()');
  const w = open('quick.html', { store: { ...settled, prcmt_quick_round: { day, queue: ['c', 'd'], total: 5, passed: 3, miss: {}, kind: {}, log: ['a', 'b', 'e'] } } });
  assert.deepEqual(plain(w.eval('[round.queue, round.total, round.passed]')), [['c', 'd'], 5, 3]);
  assert.match(w.document.getElementById('l-ask').textContent, /還剩 2 句/);
});
test('句子內容一律當文字顯示，不當 HTML', () => {
  const w = open('quick.html', { store: { ...settled, prcmt_quick_rows: [{ ...rows[0], id: 'x', example: 'We verba <img src=x onerror=alert(1)> today.' }] } });
  w.eval('started=true;question(false);settle("good");answer(false)');
  assert.equal(w.document.querySelectorAll('#t-en img').length, 0);
});
