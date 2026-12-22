import { clampCursor } from './cursor.js';

export function syncInsertToBuffer(state) {
  const { buffer } = state;
  const before = { row: state.cursor.row, col: state.cursor.col };
  const versionBefore = buffer.version;
  buffer.setLine(state.cursor.row, state.inputText, {
    cursorBefore: before,
    cursorAfter: { row: state.cursor.row, col: state.inputCol },
  });
  state.cursor.col = state.inputCol;
  const changed = buffer.version !== versionBefore;
  if (changed) state.dirty = true;
  return changed;
}

export function openLineForInsert(state, where) {
  const { buffer } = state;
  const before = clampCursor(state.cursor, buffer);
  const row = where === 'above' ? before.row : before.row + 1;
  const after = { row, col: 0 };
  buffer.insertLine(row, '', {
    cursorBefore: before,
    cursorAfter: after,
  });
  state.cursor = after;
  state.inputText = '';
  state.inputCol = 0;
  state.inputHScroll = 0;
  state.dirty = true;
  return after;
}
