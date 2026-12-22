import test from 'node:test';
import assert from 'node:assert/strict';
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

test('TextBuffer basics, line ops, and CRLF normalization', () => {
  const b = TextBuffer.fromString('hello\nworld');
  assert.equal(b.lineCount, 2);
  assert.equal(b.getLine(0), 'hello');
  assert.equal(b.getLine(1), 'world');

  const next = b.splitLine(0, 2);
  assert.deepEqual(next, { row: 1, col: 0 });
  assert.equal(b.toString(), 'he\nllo\nworld');

  const joined = b.joinWithPrevious(1);
  assert.deepEqual(joined, { row: 0, col: 2 });
  assert.equal(b.toString(), 'hello\nworld');

  const crlf = TextBuffer.fromString('a\r\nb\rc');
  assert.equal(crlf.toString(), 'a\nb\nc');
});

test('TextBuffer change events and no-op setLine', () => {
  const b = TextBuffer.fromString('one\ntwo\nthree');
  const events = [];
  b.on((ev) => events.push(ev));
  b.replaceLines(1, 1, ['TWO', '2.5']);
  assert.equal(b.toString(), 'one\nTWO\n2.5\nthree');
  assert.equal(events.length, 1);
  assert.equal(events[0].removed.join('|'), 'two');
  assert.equal(events[0].inserted.join('|'), 'TWO|2.5');
  assert.equal(b.version, 1);

  let noOps = 0;
  b.on(() => {
    noOps += 1;
  });
  const version = b.version;
  b.setLine(0, 'one');
  assert.equal(noOps, 0);
  assert.equal(b.version, version);
  b.setLine(0, 'ONE');
  assert.equal(noOps, 1);
  assert.equal(b.version, version + 1);
});

test('TextBuffer undo invert and large buffer mutation', () => {
  const b = TextBuffer.fromString('abc');
  const log = [];
  b.on((ev) => log.push({ ...ev, removed: ev.removed.slice(), inserted: ev.inserted.slice() }));

  b.splitLine(0, 1);
  assert.equal(b.toString(), 'a\nbc');
  const last = log[log.length - 1];
  b.replaceLines(last.row, last.inserted.length, last.removed);
  assert.equal(b.toString(), 'abc');

  const lines = Array.from({ length: 100_000 }, (_, i) => `line-${i}`);
  const large = new TextBuffer(lines);
  large.setLine(50_000, 'mutated');
  assert.equal(large.lineCount, 100_000);
  assert.equal(large.getLine(50_000), 'mutated');
});

test('cursor helpers clamp and move correctly', () => {
  const b = TextBuffer.fromString('  hello\n\nworld');
  const c0 = createCursor(0, 3);
  assert.equal(moveToLineStart(c0, b).col, 0);
  assert.equal(moveToFirstNonBlank(c0, b).col, 2);
  assert.equal(moveToLineEnd(c0, b).col, 7);

  const blank = createCursor(1, 5);
  assert.equal(moveToFirstNonBlank(blank, b).col, 0);

  const g = gotoLine(createCursor(2, 99), b, 1);
  assert.deepEqual(g, { row: 0, col: 7 });
  assert.equal(gotoLine(c0, b, 0).row, 0);
  assert.equal(gotoLine(c0, b, 99).row, 2);
  assert.equal(gotoLine(c0, b, 2).row, 1);
});

test('wordMotion boundaries for ASCII, CJK, and mixed text', () => {
  assert.equal(charClass('a'), 'word');
  assert.equal(charClass('_'), 'word');
  assert.equal(charClass(' '), 'blank');
  assert.equal(charClass(','), 'punct');
  assert.equal(charClass('你'), 'cjk');

  const ascii = 'hello, world';
  assert.equal(wordForwardOnLine(ascii, 0), 5);
  assert.equal(wordForwardOnLine(ascii, 5), 7);
  assert.equal(wordBackwardOnLine(ascii, 7), 5);
  assert.equal(wordBackwardOnLine(ascii, 5), 0);
  assert.equal(wordEndOnLine(ascii, 0), 4);
  assert.equal(wordEndOnLine(ascii, 4), 5);

  const cjk = '你好世界';
  assert.equal(wordForwardOnLine(cjk, 0), 1);
  assert.equal(wordForwardOnLine(cjk, 1), 2);
  assert.equal(wordBackwardOnLine(cjk, 2), 1);
  assert.equal(wordEndOnLine(cjk, 0), 1);
  assert.equal(wordEndOnLine(cjk, 1), 2);
  assert.equal(wordEndOnLine(cjk, 3), 3);

  const mixed = 'hi你好,x';
  assert.equal(wordForwardOnLine(mixed, 0), 2);
  assert.equal(wordForwardOnLine(mixed, 2), 3);
  assert.equal(wordForwardOnLine(mixed, 3), 4);

  const del = deleteWordBefore('foo bar', 7);
  assert.deepEqual(del, { text: 'foo ', col: 4 });
  const del2 = deleteWordBefore('foo bar', 4);
  assert.deepEqual(del2, { text: 'bar', col: 0 });
});

test('lineOps helpers mutate through TextBuffer and invert cleanly', () => {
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

  let cur = createCursor(0, 1);
  deleteChars(b, cur, 1);
  assert.equal(b.getLine(0), 'apha');
  let last = log[log.length - 1];
  b.replaceLines(last.row, last.inserted.length, last.removed);
  assert.equal(b.getLine(0), 'alpha');

  log.length = 0;
  cur = createCursor(1, 0);
  const yanked = yankLines(b, cur, 2);
  assert.equal(yanked.register.join('|'), 'beta|gamma');
  putLines(b, cur, yanked.register, 'below');
  assert.equal(b.toString(), 'alpha\nbeta\nbeta\ngamma\ngamma\ndelta');
  last = log[log.length - 1];
  b.replaceLines(last.row, last.inserted.length, last.removed);
  assert.equal(b.toString(), 'alpha\nbeta\ngamma\ndelta');

  log.length = 0;
  cur = createCursor(0, 0);
  putLines(b, cur, ['ZZ'], 'above');
  assert.equal(b.getLine(0), 'ZZ');
  assert.equal(b.getLine(1), 'alpha');
  last = log[log.length - 1];
  b.replaceLines(last.row, last.inserted.length, last.removed);
  assert.equal(b.toString(), 'alpha\nbeta\ngamma\ndelta');

  log.length = 0;
  cur = createCursor(1, 0);
  const del = deleteLines(b, cur, 2);
  assert.equal(del.register.join('|'), 'beta|gamma');
  assert.equal(b.toString(), 'alpha\ndelta');
  last = log[log.length - 1];
  b.replaceLines(last.row, last.inserted.length, last.removed);
  assert.equal(b.toString(), 'alpha\nbeta\ngamma\ndelta');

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
  assert.equal(b2.lineCount, 1);
  assert.equal(b2.getLine(0), '');
  const last2 = log2[log2.length - 1];
  b2.replaceLines(last2.row, last2.inserted.length, last2.removed);
  assert.equal(b2.toString(), 'only');
});
