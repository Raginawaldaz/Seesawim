import test from 'node:test';
import assert from 'node:assert/strict';
import { TextBuffer } from '../src/core/buffer.js';
import { createCursor } from '../src/core/cursor.js';
import searchExt, {
  findLineMatches,
  findNextMatch,
  collectMatchIndex,
  formatMatchStatus,
} from '../src/extensions/search/index.js';

test('findLineMatches is case-insensitive, literal, CJK-safe, and non-overlapping', () => {
  const m1 = findLineMatches('Foo bar FOO', 'foo');
  assert.deepEqual(m1, [
    { start: 0, end: 3 },
    { start: 8, end: 11 },
  ]);

  const m2 = findLineMatches('a.b[0]+(c) A.B[0]', 'a.b[0]');
  assert.deepEqual(
    m2.map((m) => m.start),
    [0, 11]
  );

  const m3 = findLineMatches('你好世界你好', '你好');
  assert.deepEqual(
    m3.map((m) => m.start),
    [0, 4]
  );

  const m4 = findLineMatches('aaaa', 'aa');
  assert.deepEqual(
    m4.map((m) => m.start),
    [0, 2]
  );

  assert.deepEqual(findLineMatches('abc', ''), []);
});

test('findNextMatch handles forward, backward, wrap, and no-wrap', () => {
  const b = TextBuffer.fromString('alpha Beta\ngamma alpha\nDELTA');

  const f1 = findNextMatch(b, { row: 0, col: 0 }, 'ALPHA', 1, { inclusive: true });
  assert.equal(f1.row, 0);
  assert.equal(f1.col, 0);
  assert.equal(f1.wrapped, false);

  const f2 = findNextMatch(b, { row: 0, col: 0 }, 'ALPHA', 1, { inclusive: false });
  assert.equal(f2.row, 1);
  assert.equal(f2.col, 6);
  assert.equal(f2.wrapped, false);

  const f3 = findNextMatch(b, { row: 1, col: 6 }, 'alpha', 1, { inclusive: false });
  assert.equal(f3.row, 0);
  assert.equal(f3.col, 0);
  assert.equal(f3.wrapped, true);

  const b1 = findNextMatch(b, { row: 1, col: 6 }, 'alpha', -1, { inclusive: false });
  assert.equal(b1.row, 0);
  assert.equal(b1.col, 0);
  assert.equal(b1.wrapped, false);

  const b2 = findNextMatch(b, { row: 0, col: 0 }, 'alpha', -1, { inclusive: false });
  assert.equal(b2.row, 1);
  assert.equal(b2.col, 6);
  assert.equal(b2.wrapped, true);

  const noWrap = findNextMatch(b, { row: 1, col: 6 }, 'alpha', 1, {
    wrap: false,
    inclusive: false,
  });
  assert.equal(noWrap, null);
});

test('collectMatchIndex and status formatting respect the match cap', () => {
  const b = TextBuffer.fromString('foo bar foo\nfoo');
  const { hits, capped } = collectMatchIndex(b, 'FOO');
  assert.equal(capped, false);
  assert.equal(hits.length, 3);
  assert.equal(formatMatchStatus(hits, capped, { row: 0, col: 8 }), '[2/3]');
  assert.equal(formatMatchStatus(hits, capped, { row: 0, col: 4 }), '[3]');

  const big = new TextBuffer(Array.from({ length: 100_000 }, () => 'hit'));
  const res = collectMatchIndex(big, 'hit', 999);
  assert.equal(res.capped, true);
  assert.equal(res.hits.length, 999);
  assert.equal(formatMatchStatus(res.hits, res.capped, { row: 0, col: 0 }), '[1/999+]');
});

test('search extension supports preview, cancel, commit, repeat, and :noh', async () => {
  const buffer = TextBuffer.fromString('First line\nRender code\nrender status\nLast line');
  const state = {
    mode: 'command',
    modeTheme: null,
    buffer,
    cursor: createCursor(0, 2),
    countPrefix: '',
    pendingOp: '',
    message: '',
    messageKind: 'info',
    inputText: '',
    inputCol: 0,
    codeHScroll: 0,
  };

  const listeners = new Map();
  const cmdHandlers = [];
  const modeHandlers = new Map();
  const exHandlers = [];
  const highlighters = [];
  const cacheKeys = [];
  const statusSegs = [];
  let prefixOpts = null;

  const ctx = {
    state,
    buffer,
    paint() {},
    setMessage(msg, kind = 'info') {
      state.message = msg || '';
      state.messageKind = kind;
    },
    on(ev, fn) {
      if (!listeners.has(ev)) listeners.set(ev, []);
      listeners.get(ev).push(fn);
    },
    addCommandKey(fn) {
      cmdHandlers.push(fn);
    },
    addModeKey(mode, fn) {
      modeHandlers.set(mode, fn);
    },
    addExCommand(fn) {
      exHandlers.push(fn);
    },
    addLineHighlighter(fn) {
      highlighters.push(fn);
    },
    addCodeCacheKey(fn) {
      cacheKeys.push(fn);
    },
    addStatusSegment(fn) {
      statusSegs.push(fn);
    },
    enterCommandMode() {
      state.mode = 'command';
      state.modeTheme = null;
      state.inputText = '';
      state.inputCol = 0;
    },
    enterInputMode({ mode, pill, borderFg, prompt, inputText, inputCol }) {
      state.mode = mode;
      state.modeTheme = { pill, borderFg, prompt };
      state.inputText = inputText;
      state.inputCol = inputCol;
    },
    handlePrefixInput(_ch, key, opts) {
      prefixOpts = opts;
      if (key.full === 'escape') {
        opts.onCancel();
        return true;
      }
      if (key.full === 'enter') {
        opts.onSubmit();
        return true;
      }
      if (key.typeText != null) {
        state.inputText = opts.prefix + key.typeText;
        state.inputCol = state.inputText.length;
        opts.onChange?.(state.inputText);
        return true;
      }
      return false;
    },
  };

  searchExt.setup(ctx);

  const runCmd = (k, raw = {}) => {
    for (const fn of cmdHandlers) {
      const r = fn(k, raw);
      if (r && r.handled) return r;
    }
    return null;
  };
  const runMode = (key) => modeHandlers.get(state.mode)(null, key);
  const runEx = async (raw) => {
    for (const fn of exHandlers) {
      const r = await fn(raw, state, {});
      if (r) return r;
    }
    return null;
  };

  const noPat = runCmd('n');
  assert.equal(noPat.messageKind, 'error');
  assert.match(noPat.message, /E35/);

  runCmd('/');
  assert.equal(state.mode, 'search');
  assert.equal(state.modeTheme.borderFg, 'green');
  runMode({ typeText: 'render' });
  assert.deepEqual(state.cursor, { row: 1, col: 0 });
  assert.equal(highlighters[0](2, buffer.getLine(2)).length, 1);
  assert.equal(statusSegs[0](state), '[1/2]');
  runMode({ full: 'escape' });
  assert.equal(state.mode, 'command');
  assert.deepEqual(state.cursor, { row: 0, col: 2 });
  assert.equal(highlighters[0](1, buffer.getLine(1)), null);

  runCmd('/');
  runMode({ typeText: 'RENDER' });
  runMode({ full: 'enter' });
  assert.equal(state.mode, 'command');
  assert.deepEqual(state.cursor, { row: 1, col: 0 });

  const n1 = runCmd('n');
  assert.equal(n1.handled, true);
  assert.deepEqual(state.cursor, { row: 2, col: 0 });
  assert.equal(statusSegs[0](state), '[2/2]');

  const nWrap = runCmd('n');
  assert.deepEqual(state.cursor, { row: 1, col: 0 });
  assert.match(nWrap.message, /BOTTOM/);

  state.countPrefix = '3';
  runCmd('n');
  assert.equal(state.cursor.row, 2);
  assert.equal(state.countPrefix, '');

  runCmd('N');
  assert.equal(state.cursor.row, 1);

  const escClear = runCmd('', { full: 'escape', name: 'escape' });
  assert.equal(escClear.handled, true);
  assert.equal(highlighters[0](1, buffer.getLine(1)), null, 'Esc clears search highlights');
  runCmd('n');
  assert.equal(highlighters[0](2, buffer.getLine(2)).length, 1);

  const nohRes = await runEx('noh');
  assert.equal(nohRes.ok, true);
  assert.equal(highlighters[0](2, buffer.getLine(2)), null);
  const badNoh = await runEx('noh extra');
  assert.equal(badNoh.ok, false);
  assert.match(badNoh.message, /E488/);

  state.cursor = createCursor(3, 5);
  runCmd('?');
  runMode({ typeText: 'render' });
  runMode({ full: 'enter' });
  assert.deepEqual(state.cursor, { row: 2, col: 0 });
});
