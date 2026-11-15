/**
 * Word motions (command w/b/e) and insert Ctrl+W delete-word-before.
 * Character classes: blank | word (ASCII alnum/_) | cjk (one char each) | punct.
 */

import { takeCount } from '../../core/commands.js';
import { clampCursor } from '../../core/cursor.js';

const WORD_RE = /[A-Za-z0-9_]/;

/** CJK Unified Ideographs, Hiragana, Katakana, Hangul, CJK symbols/punct. */
export function isCjkChar(ch) {
  if (!ch) return false;
  const cp = ch.codePointAt(0);
  return (
    (cp >= 0x3400 && cp <= 0x4dbf) ||
    (cp >= 0x4e00 && cp <= 0x9fff) ||
    (cp >= 0xf900 && cp <= 0xfaff) ||
    (cp >= 0x3040 && cp <= 0x309f) ||
    (cp >= 0x30a0 && cp <= 0x30ff) ||
    (cp >= 0xac00 && cp <= 0xd7af) ||
    (cp >= 0x3000 && cp <= 0x303f)
  );
}

/**
 * @returns {'blank'|'word'|'cjk'|'punct'}
 */
export function charClass(ch) {
  if (!ch || /\s/.test(ch)) return 'blank';
  if (WORD_RE.test(ch)) return 'word';
  if (isCjkChar(ch)) return 'cjk';
  return 'punct';
}

/** Skip one "word unit" starting at i (must be non-blank). */
function skipWordUnit(line, i) {
  const cls = charClass(line[i]);
  if (cls === 'blank' || i >= line.length) return i;
  if (cls === 'cjk') return i + 1;
  let j = i + 1;
  while (j < line.length && charClass(line[j]) === cls) j += 1;
  return j;
}

/** Start of word unit that contains index i (i on non-blank). */
function wordUnitStart(line, i) {
  const cls = charClass(line[i]);
  if (cls === 'blank' || cls === 'cjk') return i;
  let j = i;
  while (j > 0 && charClass(line[j - 1]) === cls) j -= 1;
  return j;
}

/** Last index of word unit that contains i. */
function wordUnitEnd(line, i) {
  const cls = charClass(line[i]);
  if (cls === 'blank') return i;
  if (cls === 'cjk') return i;
  let j = i;
  while (j + 1 < line.length && charClass(line[j + 1]) === cls) j += 1;
  return j;
}

/**
 * Start of the next word from character index `col`.
 * Returns line.length if none remain on this line.
 */
export function wordForwardOnLine(line, col) {
  const n = line.length;
  let i = Math.max(0, Math.min(col, n));
  if (i >= n) return n;

  if (charClass(line[i]) !== 'blank') {
    i = skipWordUnit(line, i);
  }
  while (i < n && charClass(line[i]) === 'blank') i += 1;
  return i;
}

/**
 * Start of the previous word from `col`.
 */
export function wordBackwardOnLine(line, col) {
  const n = line.length;
  let i = Math.max(0, Math.min(col, n));
  if (i <= 0) return 0;

  i -= 1;
  while (i > 0 && charClass(line[i]) === 'blank') i -= 1;
  if (charClass(line[i]) === 'blank') return 0;
  return wordUnitStart(line, i);
}

/**
 * End index of current/next word (last character of the word).
 */
export function wordEndOnLine(line, col) {
  const n = line.length;
  if (n === 0) return 0;
  let i = Math.max(0, Math.min(col, n - 1));

  if (charClass(line[i]) === 'blank') {
    while (i < n && charClass(line[i]) === 'blank') i += 1;
    if (i >= n) return Math.max(0, n - 1);
    return wordUnitEnd(line, i);
  }

  const end = wordUnitEnd(line, i);
  // Already at word end → move to next word's end
  if (end === i) {
    let j = i + 1;
    while (j < n && charClass(line[j]) === 'blank') j += 1;
    if (j >= n) return end;
    return wordUnitEnd(line, j);
  }
  return end;
}

/** Delete from `col` back to previous word start. */
export function deleteWordBefore(line, col) {
  const c = Math.max(0, Math.min(col, line.length));
  if (c === 0) return { text: line, col: 0 };
  const start = wordBackwardOnLine(line, c);
  return {
    text: line.slice(0, start) + line.slice(c),
    col: start,
  };
}

/** Aliases used by sanity tests / buffer-aware wrappers. */
export function wordForward(cursor, buffer) {
  let { row, col } = clampCursor(cursor, buffer);
  const maxRow = buffer.lineCount - 1;
  for (;;) {
    const line = buffer.getLine(row) ?? '';
    const next = wordForwardOnLine(line, col);
    if (next < line.length) return { row, col: next };
    if (row >= maxRow) return { row, col: line.length };
    row += 1;
    col = 0;
    const nextLine = buffer.getLine(row) ?? '';
    if (nextLine.length === 0) continue;
    if (charClass(nextLine[0]) !== 'blank') return { row, col: 0 };
    const skipped = wordForwardOnLine(nextLine, 0);
    if (skipped < nextLine.length) return { row, col: skipped };
  }
}

export function wordBackward(cursor, buffer) {
  let { row, col } = clampCursor(cursor, buffer);
  for (;;) {
    const line = buffer.getLine(row) ?? '';
    if (col > 0) return { row, col: wordBackwardOnLine(line, col) };
    if (row <= 0) return { row: 0, col: 0 };
    row -= 1;
    const prev = buffer.getLine(row) ?? '';
    if (prev.length === 0) {
      col = 0;
      continue;
    }
    return { row, col: wordBackwardOnLine(prev, prev.length) };
  }
}

export function wordEnd(cursor, buffer) {
  let { row, col } = clampCursor(cursor, buffer);
  const maxRow = buffer.lineCount - 1;
  for (;;) {
    const line = buffer.getLine(row) ?? '';
    if (line.length === 0) {
      if (row >= maxRow) return { row, col: 0 };
      row += 1;
      col = 0;
      continue;
    }

    if (col >= line.length) {
      if (row >= maxRow) return { row, col: Math.max(0, line.length - 1) };
      row += 1;
      col = 0;
      continue;
    }

    const end = wordEndOnLine(line, col);
    // If e would stay put at last char of line and more lines exist with content, continue
    if (end === col && col >= line.length - 1 && row < maxRow) {
      // Already at end of last word on line — go to next line's first word end
      row += 1;
      col = 0;
      continue;
    }
    return { row, col: end };
  }
}

export default {
  name: 'wordMotion',
  setup(ctx) {
    ctx.addCommandKey((cmdKey) => {
      if (cmdKey !== 'w' && cmdKey !== 'b' && cmdKey !== 'e') return null;
      const count = takeCount(ctx.state);
      for (let i = 0; i < count; i++) {
        if (cmdKey === 'w') ctx.state.cursor = wordForward(ctx.state.cursor, ctx.buffer);
        else if (cmdKey === 'b') ctx.state.cursor = wordBackward(ctx.state.cursor, ctx.buffer);
        else ctx.state.cursor = wordEnd(ctx.state.cursor, ctx.buffer);
      }
      return { handled: true, enterInsert: false, enterEx: false, message: null };
    });

    ctx.addInsertKey((_ch, key) => {
      if (!key || key.full !== 'C-w') return null;
      const before = {
        row: ctx.state.cursor.row,
        col: ctx.state.inputCol,
      };
      const { text, col } = deleteWordBefore(ctx.state.inputText, ctx.state.inputCol);
      if (text === ctx.state.inputText && col === ctx.state.inputCol) {
        return { handled: true };
      }
      ctx.state.inputText = text;
      ctx.state.inputCol = col;
      ctx.state.cursor.col = col;
      ctx.buffer.setLine(ctx.state.cursor.row, text, {
        cursorBefore: before,
        cursorAfter: { row: ctx.state.cursor.row, col },
      });
      ctx.state.dirty = true;
      return { handled: true };
    });
  },
};
