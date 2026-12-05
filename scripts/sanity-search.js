/**
 * Non-TUI sanity checks for the search extension:
 * case-insensitive matching, wrap-around, match indexing, incsearch preview,
 * Esc snap-back, n/N + count, and :noh.
 * Run: node scripts/sanity-search.js
 */
import { TextBuffer } from '../src/core/buffer.js';
import { createCursor } from '../src/core/cursor.js';
import searchExt, {
  findLineMatches,
  findNextMatch,
  collectMatchIndex,
  formatMatchStatus,
} from '../src/extensions/search/index.js';

let passed = 0;
let failed = 0;

function assert(cond, msg) {
  if (cond) {
    passed += 1;
    console.log(`  ok  ${msg}`);
  } else {
    failed += 1;
    console.error(`  FAIL ${msg}`);
  }
}

console.log('findLineMatches (case-insensitive, literal, CJK, non-overlapping)');
{
  const m1 = findLineMatches('Foo bar FOO', 'foo');
  assert(
    m1.length === 2 && m1[0].start === 0 && m1[0].end === 3 && m1[1].start === 8 && m1[1].end === 11,
    'case-insensitive ASCII matches'
  );

  const m2 = findLineMatches('a.b[0]+(c) A.B[0]', 'a.b[0]');
  assert(m2.length === 2 && m2[0].start === 0 && m2[1].start === 11, 'literal regex metachars match');

  const m3 = findLineMatches('你好世界你好', '你好');
  assert(m3.length === 2 && m3[0].start === 0 && m3[1].start === 4, 'CJK matches');

  const m4 = findLineMatches('aaaa', 'aa');
  assert(m4.length === 2 && m4[0].start === 0 && m4[1].start === 2, 'non-overlapping matches');

  assert(findLineMatches('abc', '').length === 0, 'empty pattern returns []');
}

console.log('findNextMatch forward/backward & wrap');
{
  const b = TextBuffer.fromString('alpha Beta\ngamma alpha\nDELTA');

  const f1 = findNextMatch(b, { row: 0, col: 0 }, 'ALPHA', 1, { inclusive: true });
  assert(f1 && f1.row === 0 && f1.col === 0 && !f1.wrapped, 'forward inclusive hits origin');

  const f2 = findNextMatch(b, { row: 0, col: 0 }, 'ALPHA', 1, { inclusive: false });
  assert(f2 && f2.row === 1 && f2.col === 6 && !f2.wrapped, 'forward exclusive skips origin');

  const f3 = findNextMatch(b, { row: 1, col: 6 }, 'alpha', 1, { inclusive: false });
  assert(f3 && f3.row === 0 && f3.col === 0 && f3.wrapped, 'forward wraps BOTTOM -> TOP');

  const b1 = findNextMatch(b, { row: 1, col: 6 }, 'alpha', -1, { inclusive: false });
  assert(b1 && b1.row === 0 && b1.col === 0 && !b1.wrapped, 'backward skips current match');

  const b2 = findNextMatch(b, { row: 0, col: 0 }, 'alpha', -1, { inclusive: false });
  assert(b2 && b2.row === 1 && b2.col === 6 && b2.wrapped, 'backward wraps TOP -> BOTTOM');

  const noWrap = findNextMatch(b, { row: 1, col: 6 }, 'alpha', 1, { wrap: false, inclusive: false });
  assert(noWrap === null, 'wrap:false returns null at EOF');
}

console.log('collectMatchIndex & 100k-line cap');
{
  const b = TextBuffer.fromString('foo bar foo\nfoo');
  const { hits, capped } = collectMatchIndex(b, 'FOO');
  assert(!capped && hits.length === 3, 'collects all 3 matches');
  assert(formatMatchStatus(hits, capped, { row: 0, col: 8 }) === '[2/3]', 'cursor on 2nd hit -> [2/3]');
  assert(formatMatchStatus(hits, capped, { row: 0, col: 4 }) === '[3]', 'cursor off match -> [3]');

  const big = new TextBuffer(Array.from({ length: 100_000 }, () => 'hit'));
  const t0 = Date.now();
  const res = collectMatchIndex(big, 'hit', 999);
  const dt = Date.now() - t0;
  assert(res.capped && res.hits.length === 999, 'caps huge match count at 999');
  assert(dt < 1000, `100k-line capped index under 1s (${dt}ms)`);
  assert(formatMatchStatus(res.hits, res.capped, { row: 0, col: 0 }) === '[1/999+]', 'capped status');
}

console.log('search extension interactive lifecycle');
{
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

  // No pattern yet -> n returns E35
  const noPat = runCmd('n');
  assert(noPat && noPat.messageKind === 'error' && noPat.message.includes('E35'), 'n without pattern -> E35');

  // Start / search, live preview jumps, Esc restores exact origin
  runCmd('/');
  assert(state.mode === 'search' && state.modeTheme?.borderFg === 'green', '/ enters green search mode');
  runMode({ typeText: 'render' });
  assert(state.cursor.row === 1 && state.cursor.col === 0, 'incsearch previews match at row 1');
  assert(highlighters[0](2, buffer.getLine(2)).length === 1, 'live highlights visible on row 2');
  assert(statusSegs[0](state) === '[1/2]', 'status segment shows [1/2]');
  runMode({ full: 'escape' });
  assert(
    state.mode === 'command' && state.cursor.row === 0 && state.cursor.col === 2,
    'Esc in search mode cancels and restores origin cursor'
  );
  assert(highlighters[0](1, buffer.getLine(1)) === null, 'Esc clears preview highlights when no prior search');

  // Commit search, step n / N with wrap, and clear via Esc / :noh
  runCmd('/');
  runMode({ typeText: 'RENDER' });
  runMode({ full: 'enter' });
  assert(state.mode === 'command' && state.cursor.row === 1 && state.cursor.col === 0, 'Enter commits search at row 1');

  const n1 = runCmd('n');
  assert(n1.handled && state.cursor.row === 2 && state.cursor.col === 0, 'n moves to row 2');
  assert(statusSegs[0](state) === '[2/2]', 'status segment updates to [2/2]');

  const nWrap = runCmd('n');
  assert(
    state.cursor.row === 1 && nWrap.message.includes('BOTTOM'),
    'n wraps back to row 1 with BOTTOM->TOP message'
  );

  // Count + n (3n from row 1 with 2 matches -> advances 3 steps -> row 2)
  state.countPrefix = '3';
  runCmd('n');
  assert(state.cursor.row === 2 && state.countPrefix === '', '3n steps 3 matches and consumes count');

  // N steps backward
  runCmd('N');
  assert(state.cursor.row === 1, 'N steps backward to row 1');

  // Esc in command mode clears highlights, n re-enables them
  const escClear = runCmd('', { full: 'escape', name: 'escape' });
  assert(escClear && escClear.handled && highlighters[0](1, buffer.getLine(1)) === null, 'Esc clears search highlights');
  runCmd('n');
  assert(highlighters[0](2, buffer.getLine(2)).length === 1, 'n re-enables search highlights');

  // :noh clears highlights, :noh foo -> E488
  const nohRes = await runEx('noh');
  assert(nohRes && nohRes.ok && highlighters[0](2, buffer.getLine(2)) === null, ':noh clears highlights');
  const badNoh = await runEx('noh extra');
  assert(badNoh && !badNoh.ok && badNoh.message.includes('E488'), ':noh with trailing text -> E488');

  // Backward ? search
  state.cursor = createCursor(3, 5);
  runCmd('?');
  runMode({ typeText: 'render' });
  runMode({ full: 'enter' });
  assert(state.cursor.row === 2 && state.cursor.col === 0, '? backward search finds nearest match above');
}

console.log('');
console.log(`Result: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
