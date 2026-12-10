// 示範頁 index.html 的行為測試：不需安裝套件，跑法 `node --test tests/*.test.mjs`
// 用極簡假 DOM 執行頁面裡的 <script>，不開瀏覽器、不連外。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];
const buttons = [...html.matchAll(/<button type="button" data-k="(\w+)"([^>]*)>/g)]
  .map(m => ({ k: m[1], attrs: m[2] }));

function load() {
  const listeners = new Map();
  const btns = buttons.map(({ k }) => {
    const classes = new Set();
    const attrs = {};
    return {
      dataset: { k },
      classList: {
        toggle: (c, on) => (on ? classes.add(c) : classes.delete(c)),
        contains: c => classes.has(c),
      },
      setAttribute: (n, v) => { attrs[n] = v; },
      getAttribute: n => attrs[n],
      addEventListener: (ev, fn) => listeners.set(k, fn),
    };
  });
  const els = { sum: { innerHTML: '' }, tl: { innerHTML: '' }, msg: { innerHTML: '' } };
  const document = {
    querySelectorAll: sel => {
      assert.equal(sel, '.tabs button');
      return btns;
    },
    getElementById: id => els[id],
  };
  const ctx = vm.createContext({ document });
  vm.runInContext(script + ';globalThis.__D=D;', ctx);
  return { ctx, btns, els, click: k => listeners.get(k)() };
}

test('每個分頁按鈕都對得到資料，資料也都有按鈕（不會點了沒反應或資料孤兒）', () => {
  const { ctx } = load();
  const keys = Object.keys(ctx.__D).sort();
  assert.deepEqual(buttons.map(b => b.k).sort(), keys);
  assert.equal(buttons.length, 4);
});

test('分頁按鈕群組有無障礙名稱（螢幕閱讀器才知道這排按鈕在切換什麼）', () => {
  const m = html.match(/<div class="tabs"([^>]*)>/);
  assert.ok(m, '找不到 .tabs 容器');
  assert.match(m[1], /role="group"/);
  assert.match(m[1], /aria-label="[^"]+"/);
});

test('開頁預設顯示「平常的一天」，且 HTML 初始狀態跟腳本一致', () => {
  const { btns, els } = load();
  const on = btns.filter(b => b.classList.contains('on')).map(b => b.dataset.k);
  assert.deepEqual(on, ['calm']);
  assert.equal(btns.find(b => b.dataset.k === 'calm').getAttribute('aria-pressed'), 'true');
  assert.match(els.sum.innerHTML, /收到 0 則/);
  // HTML 寫死的初始 class/aria-pressed 也要是 calm，避免腳本載入前畫面不一致
  for (const b of buttons) {
    const isCalm = b.k === 'calm';
    assert.equal(/class="on"/.test(b.attrs), isCalm, `${b.k} 初始 class`);
    assert.match(b.attrs, new RegExp(`aria-pressed="${isCalm}"`), `${b.k} 初始 aria-pressed`);
  }
});

test('點每個分頁：只有被點的那顆是 on／aria-pressed=true，內容換成對應資料', () => {
  const { ctx, btns, els, click } = load();
  for (const { k } of buttons) {
    click(k);
    for (const b of btns) {
      const me = b.dataset.k === k;
      assert.equal(b.classList.contains('on'), me, `${k}：${b.dataset.k} 的 on`);
      assert.equal(b.getAttribute('aria-pressed'), String(me), `${k}：${b.dataset.k} 的 aria-pressed`);
    }
    const d = ctx.__D[k];
    assert.equal(els.sum.innerHTML, d.sum);
    assert.equal(els.msg.innerHTML, d.msg);
    assert.equal((els.tl.innerHTML.match(/<li>/g) || []).length, d.tl.length, `${k} 時間軸筆數`);
    for (const [t, who, what] of d.tl) assert.ok(els.tl.innerHTML.includes(`${t}</span>`) && els.tl.innerHTML.includes(who) && els.tl.innerHTML.includes(what));
  }
});

test('時間軸的時間格式正確且依時間先後排列（示範內容不會出現倒退的時刻）', () => {
  const { ctx } = load();
  for (const [k, d] of Object.entries(ctx.__D)) {
    const times = d.tl.map(r => r[0]).filter(t => /^\d/.test(t));
    if (k !== 'rare') assert.equal(times.length, d.tl.length, `${k} 每列都該是時刻`);
    let prev = -1;
    for (const t of times) {
      const m = t.match(/^([01]\d|2[0-3]):([0-5]\d)$/);
      assert.ok(m, `${k} 時刻格式錯：${t}`);
      const min = +m[1] * 60 + +m[2];
      assert.ok(min >= prev, `${k} 時刻倒退：${t}`);
      prev = min;
    }
  }
});

test('「收到 0 則」的日子不能真的放出通知訊息，要你出手的日子才有 @瓊安', () => {
  const { ctx } = load();
  for (const [k, d] of Object.entries(ctx.__D)) {
    const quiet = /收到 0 則/.test(d.sum);
    assert.equal(/@瓊安/.test(d.msg), !quiet, `${k} 摘要與訊息矛盾`);
  }
});
