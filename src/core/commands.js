import {
  moveHorizontal,
  moveVertical,
  moveToLineStart,
  moveToFirstNonBlank,
  moveToLineEnd,
  gotoLine,
  clampCursor,
} from './cursor.js';

/** Read and clear the count prefix; default 1 when empty or extension disabled. */
export function takeCount(state) {
  const raw = state.countPrefix;
  state.countPrefix = '';
  if (!raw) return 1;
  return Math.max(1, parseInt(raw, 10) || 1);
}

/** Clear any pending multi-key command operator on state. */
export function clearCommandPending(state) {
  if (state) state.pendingOp = '';
}

/**
 * Parse and apply a single command-mode keystroke (core motions + insert entry).
 * Count digits are handled by the count extension when enabled.
 * Returns { handled, enterInsert, enterEx, message }.
 */
export function handleCommandKey(state, key) {
  const result = {
    handled: false,
    enterInsert: false,
    enterEx: false,
    message: null,
  };

  const buffer = state.buffer;

  // gg: first g does not consume count; second g uses it (default line 1).
  if (key === 'g') {
    if (state.pendingOp !== 'g') {
      state.pendingOp = 'g';
      result.handled = true;
      return result;
    }
    state.pendingOp = '';
    const count = takeCount(state);
    state.cursor = gotoLine(state.cursor, buffer, count);
    result.handled = true;
    return result;
  }

  if (state.pendingOp === 'g') {
    state.pendingOp = '';
  }

  if (key === 'G') {
    const raw = state.countPrefix;
    const count = takeCount(state);
    if (raw) {
      state.cursor = gotoLine(state.cursor, buffer, count);
    } else {
      state.cursor = gotoLine(state.cursor, buffer, buffer.lineCount);
    }
    result.handled = true;
    return result;
  }

  const count = takeCount(state);

  if (key === 'h' || key === 'l' || key === 'j' || key === 'k') {
    for (let i = 0; i < count; i++) {
      if (key === 'h') state.cursor = moveHorizontal(state.cursor, buffer, -1);
      else if (key === 'l') state.cursor = moveHorizontal(state.cursor, buffer, 1);
      else if (key === 'j') state.cursor = moveVertical(state.cursor, buffer, 1);
      else if (key === 'k') state.cursor = moveVertical(state.cursor, buffer, -1);
    }
    result.handled = true;
    return result;
  }

  if (key === '0') {
    state.cursor = moveToLineStart(state.cursor, buffer);
    result.handled = true;
    return result;
  }

  if (key === '^') {
    state.cursor = moveToFirstNonBlank(state.cursor, buffer);
    result.handled = true;
    return result;
  }

  if (key === '$') {
    state.cursor = moveToLineEnd(state.cursor, buffer);
    result.handled = true;
    return result;
  }

  if (key === 'i') {
    result.handled = true;
    result.enterInsert = true;
    return result;
  }

  if (key === 'a') {
    state.cursor = clampCursor(state.cursor, buffer);
    const line = buffer.getLine(state.cursor.row) ?? '';
    state.cursor = {
      row: state.cursor.row,
      col: Math.min(state.cursor.col + 1, line.length),
    };
    result.handled = true;
    result.enterInsert = true;
    return result;
  }

  if (key === 'I') {
    state.cursor = moveToFirstNonBlank(state.cursor, buffer);
    result.handled = true;
    result.enterInsert = true;
    return result;
  }

  if (key === 'A') {
    state.cursor = moveToLineEnd(state.cursor, buffer);
    result.handled = true;
    result.enterInsert = true;
    return result;
  }

  if (key === 'o') {
    state.cursor = clampCursor(state.cursor, buffer);
    const before = { row: state.cursor.row, col: state.cursor.col };
    const newRow = state.cursor.row + 1;
    buffer.insertLine(newRow, '', {
      cursorBefore: before,
      cursorAfter: { row: newRow, col: 0 },
    });
    state.cursor = { row: newRow, col: 0 };
    state.dirty = true;
    result.handled = true;
    result.enterInsert = true;
    return result;
  }

  if (key === 'O') {
    state.cursor = clampCursor(state.cursor, buffer);
    const before = { row: state.cursor.row, col: state.cursor.col };
    const newRow = state.cursor.row;
    buffer.insertLine(newRow, '', {
      cursorBefore: before,
      cursorAfter: { row: newRow, col: 0 },
    });
    state.cursor = { row: newRow, col: 0 };
    state.dirty = true;
    result.handled = true;
    result.enterInsert = true;
    return result;
  }

  if (key === ':') {
    result.handled = true;
    result.enterEx = true;
    return result;
  }

  // Unknown key after a count prefix or pending operator: drop it (Vim-like)
  if (state.countPrefix || state.pendingOp) {
    state.countPrefix = '';
    state.pendingOp = '';
    result.handled = true;
    result.message = '';
  }
  return result;
}
