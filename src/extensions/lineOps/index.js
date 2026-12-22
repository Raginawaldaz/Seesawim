/**
 * Line / char ops: x, dd, yy, p, P (with count prefix).
 * All mutations go through TextBuffer so undo/renderer see changes.
 */

import { takeCount } from '../../core/commands.js';
import { clampCursor } from '../../core/cursor.js';

/**
 * Delete up to `count` characters under/after cursor on the current line.
 * @returns {{ cursor: {row:number,col:number} }}
 */
export function deleteChars(buffer, cursor, count = 1, meta = {}) {
  const c = clampCursor(cursor, buffer);
  const line = buffer.getLine(c.row) ?? '';
  if (c.col >= line.length) return { cursor: c };

  const n = Math.min(Math.max(1, count), line.length - c.col);
  const next = line.slice(0, c.col) + line.slice(c.col + n);
  const after = { row: c.row, col: Math.min(c.col, next.length) };
  buffer.setLine(c.row, next, {
    cursorBefore: meta.cursorBefore ?? c,
    cursorAfter: meta.cursorAfter ?? after,
  });
  return { cursor: after };
}

/**
 * Yank `count` lines starting at cursor.row into a new register array.
 */
export function yankLines(buffer, cursor, count = 1) {
  const c = clampCursor(cursor, buffer);
  const n = Math.max(1, count);
  const start = c.row;
  const end = Math.min(buffer.lineCount, start + n);
  const lines = [];
  for (let r = start; r < end; r++) lines.push(buffer.getLine(r));
  return { register: lines, cursor: c };
}

/**
 * Delete `count` lines starting at cursor.row; keep at least one empty line.
 * @returns {{ register: string[], cursor: {row:number,col:number} }}
 */
export function deleteLines(buffer, cursor, count = 1, meta = {}) {
  const c = clampCursor(cursor, buffer);
  const n = Math.max(1, count);
  const start = c.row;
  const del = Math.min(n, buffer.lineCount - start);
  const register = [];
  for (let r = start; r < start + del; r++) register.push(buffer.getLine(r));

  const before = meta.cursorBefore ?? { row: c.row, col: c.col };
  // If delete would clear the buffer, replace with one '' so undo invert works
  // (replaceLines(row, 1, removed) instead of insert-before-empty).
  const wouldClear = del >= buffer.lineCount;
  const inserted = wouldClear ? [''] : [];
  const remaining = buffer.lineCount - del;
  const landRow = wouldClear ? 0 : Math.min(start, Math.max(0, remaining - 1));
  const after = meta.cursorAfter ?? { row: landRow, col: 0 };

  buffer.replaceLines(start, del, inserted, {
    cursorBefore: before,
    cursorAfter: after,
  });

  return { register, cursor: clampCursor(after, buffer) };
}

/**
 * Put register lines below (p) or above (P) the current line.
 * @param {'below'|'above'} where
 */
export function putLines(buffer, cursor, register, where = 'below', meta = {}) {
  const c = clampCursor(cursor, buffer);
  const lines = Array.isArray(register) ? register.slice() : [];
  if (!lines.length) return { cursor: c };

  const insertAt = where === 'above' ? c.row : c.row + 1;
  const before = meta.cursorBefore ?? { row: c.row, col: c.col };
  const after = { row: insertAt, col: 0 };
  buffer.replaceLines(insertAt, 0, lines, {
    cursorBefore: before,
    cursorAfter: meta.cursorAfter ?? after,
  });
  return { cursor: clampCursor(after, buffer) };
}

export default {
  name: 'lineOps',
  setup(ctx) {
    /** @type {string[]} */
    let register = [];

    function clearPending() {
      if (ctx.state.pendingOp === 'd' || ctx.state.pendingOp === 'y') {
        ctx.state.pendingOp = '';
      }
    }

    ctx.on('modeChange', () => {
      clearPending();
    });

    ctx.addCommandKey((cmdKey) => {
      if (ctx.state.mode !== 'command') return null;

      if (ctx.state.pendingOp === 'd') {
        clearPending();
        if (cmdKey !== 'd') {
          ctx.state.countPrefix = '';
          return null;
        }
        const count = takeCount(ctx.state);
        const before = {
          row: ctx.state.cursor.row,
          col: ctx.state.cursor.col,
        };
        const result = deleteLines(ctx.buffer, ctx.state.cursor, count, {
          cursorBefore: before,
        });
        register = result.register;
        ctx.state.cursor = result.cursor;
        ctx.state.dirty = true;
        return { handled: true, enterInsert: false, enterEx: false, message: null };
      }

      if (ctx.state.pendingOp === 'y') {
        clearPending();
        if (cmdKey !== 'y') {
          ctx.state.countPrefix = '';
          return null;
        }
        const count = takeCount(ctx.state);
        const result = yankLines(ctx.buffer, ctx.state.cursor, count);
        register = result.register;
        return { handled: true, enterInsert: false, enterEx: false, message: null };
      }

      if (cmdKey === 'd' || cmdKey === 'y') {
        ctx.state.pendingOp = cmdKey;
        return { handled: true, enterInsert: false, enterEx: false, message: null };
      }

      if (cmdKey === 'x') {
        const count = takeCount(ctx.state);
        const before = {
          row: ctx.state.cursor.row,
          col: ctx.state.cursor.col,
        };
        const versionBefore = ctx.buffer.version;
        const result = deleteChars(ctx.buffer, ctx.state.cursor, count, {
          cursorBefore: before,
        });
        ctx.state.cursor = result.cursor;
        if (ctx.buffer.version !== versionBefore) ctx.state.dirty = true;
        return { handled: true, enterInsert: false, enterEx: false, message: null };
      }

      if (cmdKey === 'p') {
        takeCount(ctx.state);
        if (!register.length) {
          return { handled: true, enterInsert: false, enterEx: false, message: null };
        }
        const before = {
          row: ctx.state.cursor.row,
          col: ctx.state.cursor.col,
        };
        const result = putLines(ctx.buffer, ctx.state.cursor, register, 'below', {
          cursorBefore: before,
        });
        ctx.state.cursor = result.cursor;
        ctx.state.dirty = true;
        return { handled: true, enterInsert: false, enterEx: false, message: null };
      }

      if (cmdKey === 'P') {
        takeCount(ctx.state);
        if (!register.length) {
          return { handled: true, enterInsert: false, enterEx: false, message: null };
        }
        const before = {
          row: ctx.state.cursor.row,
          col: ctx.state.cursor.col,
        };
        const result = putLines(ctx.buffer, ctx.state.cursor, register, 'above', {
          cursorBefore: before,
        });
        ctx.state.cursor = result.cursor;
        ctx.state.dirty = true;
        return { handled: true, enterInsert: false, enterEx: false, message: null };
      }

      return null;
    });
  },
};
