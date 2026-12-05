/**
 * One-shot sanity checks for TextBuffer, cursor helpers, wordMotion, lineOps.
 * Run: node scripts/sanity-buffer.js
 */
import { TextBuffer } from '../src/core/buffer.js';
import {
  createCursor,
  moveToLineStart,
  moveToFirstNonBlank,
  moveToLineEnd,
  gotoLine,
} from '../src/core/cursor.js';
import {
  wordForwardOnLine,
  wordBackwardOnLine,
  wordEndOnLine,
  deleteWordBefore,
  charClass,
} from '../src/extensions/wordMotion/index.js';
import {
  deleteChars,
  deleteLines,
  yankLines,
  putLines,
} from '../src/extensions/lineOps/index.js';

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

console.log('TextBuffer basics');
{
  const b = TextBuffer.fromString('hello\nworld');
  assert(b.lineCount === 2, 'two lines from string');
  assert(b.getLine(0) === 'hello', 'getLine 0');
  assert(b.getLine(1) === 'world', 'getLine 1');

  const next = b.splitLine(0, 2);
  assert(next.row === 1 && next.col === 0, 'split cursor');
  assert(b.toString() === 'he\nllo\nworld', `split content (${JSON.stringify(b.toString())})`);

  const joined = b.joinWithPrevious(1);
  assert(joined && joined.row === 0 && joined.col === 2, 'join cursor');
  assert(b.toString() === 'hello\nworld', 'join restores');
}

console.log('CRLF normalize');
{
  const b = TextBuffer.fromString('a\r\nb\rc');
  assert(b.toString() === 'a\nb\nc', 'crlf -> lf');
}

console.log('replaceLines + change events');
{
  const b = TextBuffer.fromString('one\ntwo\nthree');
  const events = [];
  b.on((ev) => events.push(ev));
  b.replaceLines(1, 1, ['TWO', '2.5']);
  assert(b.toString() === 'one\nTWO\n2.5\nthree', 'replace mid');
  assert(events.length === 1, 'one change event');
  assert(events[0].removed.join('|') === 'two', 'removed');
  assert(events[0].inserted.join('|') === 'TWO|2.5', 'inserted');
  assert(b.version === 1, 'version bumped');
}

console.log('setLine no-op');
{
  const b = TextBuffer.fromString('x');
  let n = 0;
  b.on(() => {
    n += 1;
  });
  b.setLine(0, 'x');
  assert(n === 0 && b.version === 0, 'identical setLine is no-op');
  b.setLine(0, 'y');
  assert(n === 1 && b.version === 1, 'real setLine emits');
}

console.log('undo round-trip (manual invert)');
{
  const b = TextBuffer.fromString('abc');
  const log = [];
  b.on((ev) => log.push({ ...ev, removed: ev.removed.slice(), inserted: ev.inserted.slice() }));

  b.splitLine(0, 1); // a | bc
  assert(b.toString() === 'a\nbc', 'after split');

  // Invert last change
  const last = log[log.length - 1];
  b.replaceLines(last.row, last.inserted.length, last.removed);
  assert(b.toString() === 'abc', 'undo split via invert');
}

console.log('100k-line viewport cost (construct only)');
{
  const lines = [];
  for (let i = 0; i < 100_000; i++) lines.push(`line-${i}`);
  const t0 = Date.now();
  const b = new TextBuffer(lines);
  b.setLine(50_000, 'mutated');
  const t1 = Date.now();
  assert(b.lineCount === 100_000, '100k lines');
  assert(b.getLine(50_000) === 'mutated', 'mid mutate');
  assert(t1 - t0 < 2000, `mutate under 2s (${t1 - t0}ms)`);
}

console.log('cursor helpers (0/^/$/gotoLine)');
{
  const b = TextBuffer.fromString('  hello\n\nworld');
  const c0 = createCursor(0, 3);
  assert(moveToLineStart(c0, b).col === 0, '0 -> col 0');
  assert(moveToFirstNonBlank(c0, b).col === 2, '^ -> first non-blank');
  assert(moveToLineEnd(c0, b).col === 7, '$ -> line length');

  const blank = createCursor(1, 5);
  assert(moveToFirstNonBlank(blank, b).col === 0, '^ on blank line -> 0');

  const g = gotoLine(createCursor(2, 99), b, 1);
  assert(g.row === 0 && g.col === 7, 'gotoLine 1 clamps col to line0 len');
  assert(gotoLine(c0, b, 0).row === 0, 'gotoLine 0 clamps to first');
  assert(gotoLine(c0, b, 99).row === 2, 'gotoLine oversized -> last');
  assert(gotoLine(c0, b, 2).row === 1, 'gotoLine 2 -> row 1');
}

console.log('wordMotion boundaries');
{
  assert(charClass('a') === 'word', 'ascii letter is word');
  assert(charClass('_') === 'word', 'underscore is word');
  assert(charClass(' ') === 'blank', 'space is blank');
  assert(charClass(',') === 'punct', 'comma is punct');
  assert(charClass('你') === 'cjk', 'CJK ideograph');

  const ascii = 'hello, world';
  assert(wordForwardOnLine(ascii, 0) === 5, 'w from start of hello -> comma');
  assert(wordForwardOnLine(ascii, 5) === 7, 'w from comma -> world');
  assert(wordBackwardOnLine(ascii, 7) === 5, 'b from world -> comma');
  assert(wordBackwardOnLine(ascii, 5) === 0, 'b from comma -> hello');
  assert(wordEndOnLine(ascii, 0) === 4, 'e from hello -> o');
  assert(wordEndOnLine(ascii, 4) === 5, 'e at end of hello -> comma');

  const cjk = '你好世界';
  assert(wordForwardOnLine(cjk, 0) === 1, 'w: 你 -> 好');
  assert(wordForwardOnLine(cjk, 1) === 2, 'w: 好 -> 世');
  assert(wordBackwardOnLine(cjk, 2) === 1, 'b: 世 -> 好');
  // Each CJK char is its own word; standing on it is already at word-end, so e advances.
  assert(wordEndOnLine(cjk, 0) === 1, 'e on CJK advances to next char end');
  assert(wordEndOnLine(cjk, 1) === 2, 'e again -> 世');
  assert(wordEndOnLine(cjk, 3) === 3, 'e on last CJK stays');

  const mixed = 'hi你好,x';
  assert(wordForwardOnLine(mixed, 0) === 2, 'w after hi -> 你');
  assert(wordForwardOnLine(mixed, 2) === 3, 'w after 你 -> 好');
  assert(wordForwardOnLine(mixed, 3) === 4, 'w after 好 -> comma');

  const del = deleteWordBefore('foo bar', 7);
  assert(del.text === 'foo ' && del.col === 4, 'Ctrl+W deletes bar');
  const del2 = deleteWordBefore('foo bar', 4);
  assert(del2.text === 'bar' && del2.col === 0, 'Ctrl+W deletes foo and space from col 4');
}

console.log('lineOps + undo invert');
{
  const b = TextBuffer.fromString('alpha\nbeta\ngamma\ndelta');
  const log = [];
  b.on((ev) =>
    log.push({
      row: ev.row,
      removed: ev.removed.slice(),
      inserted: ev.inserted.slice(),
      cursorBefore: ev.cursorBefore,
      cursorAfter: ev.cursorAfter,
    })
  );

  // x deletes one char
  let cur = createCursor(0, 1); // on 'l' of alpha
  deleteChars(b, cur, 1);
  assert(b.getLine(0) === 'apha', 'x deletes char under cursor');
  let last = log[log.length - 1];
  b.replaceLines(last.row, last.inserted.length, last.removed);
  assert(b.getLine(0) === 'alpha', 'undo x via invert');

  // yy + p
  log.length = 0;
  cur = createCursor(1, 0);
  const yanked = yankLines(b, cur, 2);
  assert(yanked.register.join('|') === 'beta|gamma', 'yy 2 lines');
  putLines(b, cur, yanked.register, 'below');
  assert(b.toString() === 'alpha\nbeta\nbeta\ngamma\ngamma\ndelta', 'p pastes below');
  last = log[log.length - 1];
  b.replaceLines(last.row, last.inserted.length, last.removed);
  assert(b.toString() === 'alpha\nbeta\ngamma\ndelta', 'undo p via invert');

  // P above
  log.length = 0;
  cur = createCursor(0, 0);
  putLines(b, cur, ['ZZ'], 'above');
  assert(b.getLine(0) === 'ZZ' && b.getLine(1) === 'alpha', 'P pastes above');
  last = log[log.length - 1];
  b.replaceLines(last.row, last.inserted.length, last.removed);
  assert(b.toString() === 'alpha\nbeta\ngamma\ndelta', 'undo P');

  // dd 2 lines + undo
  log.length = 0;
  cur = createCursor(1, 0);
  const del = deleteLines(b, cur, 2);
  assert(del.register.join('|') === 'beta|gamma', 'dd register');
  assert(b.toString() === 'alpha\ndelta', 'dd removed two lines');
  last = log[log.length - 1];
  b.replaceLines(last.row, last.inserted.length, last.removed);
  assert(b.toString() === 'alpha\nbeta\ngamma\ndelta', 'undo dd via invert');

  // dd last remaining content keeps one empty line
  const b2 = TextBuffer.fromString('only');
  const log2 = [];
  b2.on((ev) =>
    log2.push({
      row: ev.row,
      removed: ev.removed.slice(),
      inserted: ev.inserted.slice(),
    })
  );
  deleteLines(b2, createCursor(0, 0), 1);
  assert(b2.lineCount === 1 && b2.getLine(0) === '', 'dd last line leaves empty');
  const last2 = log2[log2.length - 1];
  b2.replaceLines(last2.row, last2.inserted.length, last2.removed);
  assert(b2.toString() === 'only', 'undo dd last line');
}

console.log('');
console.log(`Result: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
