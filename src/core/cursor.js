/** Cursor position with clamping against a TextBuffer. */

export function createCursor(row = 0, col = 0) {
  return { row, col };
}

/**
 * @param {{row:number,col:number}} cursor
 * @param {{ lineCount: number, getLine: (i:number) => string }} buffer
 */
export function clampCursor(cursor, buffer) {
  const maxRow = Math.max(0, (buffer?.lineCount || 1) - 1);
  const row = Math.max(0, Math.min(cursor.row, maxRow));
  const lineLen = (buffer.getLine(row) ?? '').length;
  const col = Math.max(0, Math.min(cursor.col, Math.max(0, lineLen)));
  return { row, col };
}

export function moveBy(cursor, buffer, dRow, dCol) {
  let { row, col } = cursor;
  row += dRow;
  col += dCol;
  return clampCursor({ row, col }, buffer);
}

export function moveVertical(cursor, buffer, delta) {
  const maxRow = Math.max(0, (buffer?.lineCount || 1) - 1);
  const row = Math.max(0, Math.min(cursor.row + delta, maxRow));
  const lineLen = (buffer.getLine(row) ?? '').length;
  const col = Math.max(0, Math.min(cursor.col, Math.max(0, lineLen)));
  return { row, col };
}

export function moveHorizontal(cursor, buffer, delta) {
  const maxRow = Math.max(0, (buffer?.lineCount || 1) - 1);
  const row = Math.max(0, Math.min(cursor.row, maxRow));
  const lineLen = (buffer.getLine(row) ?? '').length;
  const col = Math.max(0, Math.min(cursor.col + delta, Math.max(0, lineLen)));
  return { row, col };
}

/** Column 0 on the current row. */
export function moveToLineStart(cursor, buffer) {
  return clampCursor({ row: cursor.row, col: 0 }, buffer);
}

/** First non-whitespace character; blank line → column 0. */
export function moveToFirstNonBlank(cursor, buffer) {
  const row = clampCursor(cursor, buffer).row;
  const line = buffer.getLine(row) ?? '';
  let col = 0;
  while (col < line.length && /\s/.test(line[col])) col += 1;
  if (col >= line.length) col = 0;
  return { row, col };
}

/** End of line (character index == length), matching Insert End / A. */
export function moveToLineEnd(cursor, buffer) {
  const row = clampCursor(cursor, buffer).row;
  const lineLen = (buffer.getLine(row) ?? '').length;
  return { row, col: lineLen };
}

/**
 * Go to a 1-based line number; clamp to valid rows.
 * Preserves col intent like moveVertical (clamp to new line length).
 */
export function gotoLine(cursor, buffer, line1Based) {
  const maxRow = Math.max(0, (buffer?.lineCount || 1) - 1);
  const n = Number(line1Based);
  const target = Number.isFinite(n) ? Math.trunc(n) : 1;
  const row = Math.max(0, Math.min(target - 1, maxRow));
  const lineLen = (buffer.getLine(row) ?? '').length;
  const col = Math.max(0, Math.min(cursor.col, Math.max(0, lineLen)));
  return { row, col };
}
