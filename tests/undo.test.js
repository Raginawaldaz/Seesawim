import test from 'node:test';
import assert from 'node:assert/strict';
import { TextBuffer } from '../src/core/buffer.js';
import { handleCommandKey } from '../src/core/commands.js';
import { syncInsertToBuffer, openLineForInsert } from '../src/core/insertOps.js';
import undoExt from '../src/extensions/undo/index.js';

function setupUndo(content, cursor = { row: 0, col: 0 }) {
  const buffer = TextBuffer.fromString(content);
  const state = {
    mode: 'command',
    buffer,
    cursor: { ...cursor },
    dirty: false,
    savedText: buffer.toString(),
    inputText: '',
    inputCol: 0,
  };
  const listeners = new Map();
  const commandKeys = [];

  function on(event, fn) {
    if (!listeners.has(event)) listeners.set(event, []);
    listeners.get(event).push(fn);
  }
  function emit(event, payload) {
    for (const fn of listeners.get(event) || []) fn(payload);
  }
  function setMode(next) {
    const from = state.mode;
    state.mode = next;
    emit('modeChange', { from, to: next });
  }
  function runCmd(cmdKey, full = cmdKey) {
    for (const fn of commandKeys) {
      const result = fn(cmdKey, { full });
      if (result && result.handled) return result;
    }
    return null;
  }

  buffer.on((ev) => emit('change', ev));
  undoExt.setup({
    state,
    buffer,
    paint() {},
    setMessage() {},
    on,
    addCommandKey(fn) {
      commandKeys.push(fn);
    },
  });

  return { buffer, state, setMode, runCmd };
}

test('insert session is one undo group and redo restores it', () => {
  const { buffer, state, setMode, runCmd } = setupUndo('hello world');

  setMode('insert');
  buffer.setLine(0, 'helloX world', {
    cursorBefore: { row: 0, col: 5 },
    cursorAfter: { row: 0, col: 6 },
  });
  buffer.setLine(0, 'helloXY world', {
    cursorBefore: { row: 0, col: 6 },
    cursorAfter: { row: 0, col: 7 },
  });
  buffer.splitLine(0, 7, { cursorBefore: { row: 0, col: 7 } });
  state.cursor = { row: 1, col: 0 };
  setMode('command');

  assert.equal(buffer.toString(), 'helloXY\n world');

  const undo = runCmd('u');
  assert.equal(undo.handled, true);
  assert.equal(buffer.toString(), 'hello world');
  assert.equal(state.dirty, false);

  const redo = runCmd('', 'C-r');
  assert.equal(redo.handled, true);
  assert.equal(buffer.toString(), 'helloXY\n world');
  assert.equal(state.dirty, true);

  runCmd('u');
  assert.equal(buffer.toString(), 'hello world');
  assert.equal(state.dirty, false);

  const empty = runCmd('u');
  assert.equal(empty.message, 'Already at oldest change');
});

test('o plus typed text undo and redo as one group', () => {
  const { buffer, state, setMode, runCmd } = setupUndo('abc', { row: 0, col: 1 });

  const open = handleCommandKey(state, 'o');
  assert.equal(open.openLine, 'below');
  assert.equal(buffer.toString(), 'abc');
  assert.equal(state.dirty, false);

  setMode('insert');
  openLineForInsert(state, open.openLine);
  state.inputText = 'x';
  state.inputCol = 1;
  syncInsertToBuffer(state);
  setMode('command');

  assert.equal(buffer.toString(), 'abc\nx');
  assert.equal(state.dirty, true);

  runCmd('u');
  assert.equal(buffer.toString(), 'abc');
  assert.deepEqual(state.cursor, { row: 0, col: 1 });
  assert.equal(state.dirty, false);

  runCmd('', 'C-r');
  assert.equal(buffer.toString(), 'abc\nx');
  assert.deepEqual(state.cursor, { row: 1, col: 1 });
  assert.equal(state.dirty, true);

  runCmd('u');
  assert.equal(buffer.toString(), 'abc');
  assert.equal(state.dirty, false);
});

test('O plus typed text undo and redo as one group', () => {
  const { buffer, state, setMode, runCmd } = setupUndo('abc\nx', { row: 1, col: 1 });

  const open = handleCommandKey(state, 'O');
  assert.equal(open.openLine, 'above');

  setMode('insert');
  openLineForInsert(state, open.openLine);
  state.inputText = 'Y';
  state.inputCol = 1;
  syncInsertToBuffer(state);
  setMode('command');

  assert.equal(buffer.toString(), 'abc\nY\nx');

  runCmd('u');
  assert.equal(buffer.toString(), 'abc\nx');
  assert.deepEqual(state.cursor, { row: 1, col: 1 });
  assert.equal(state.dirty, false);

  runCmd('', 'C-r');
  assert.equal(buffer.toString(), 'abc\nY\nx');
  assert.deepEqual(state.cursor, { row: 1, col: 1 });
  assert.equal(state.dirty, true);
});

test('opening a line and leaving insert immediately undoes in one step', () => {
  const { buffer, state, setMode, runCmd } = setupUndo('abc', { row: 0, col: 2 });

  const open = handleCommandKey(state, 'o');
  setMode('insert');
  openLineForInsert(state, open.openLine);
  setMode('command');
  assert.equal(buffer.toString(), 'abc\n');

  runCmd('u');
  assert.equal(buffer.toString(), 'abc');
  assert.deepEqual(state.cursor, { row: 0, col: 2 });
  assert.equal(state.dirty, false);
});

test('dirty state tracks the saved snapshot across undo and redo', () => {
  const { buffer, state, setMode, runCmd } = setupUndo('hello');
  state.savedText = 'hello';

  function type(text) {
    setMode('insert');
    state.inputText = text;
    state.inputCol = text.length;
    syncInsertToBuffer(state);
    setMode('command');
  }

  type('hello!');
  assert.equal(state.dirty, true);

  state.savedText = buffer.toString();
  state.dirty = false;

  type('hello!!');
  assert.equal(state.dirty, true);

  runCmd('u');
  assert.equal(buffer.toString(), 'hello!');
  assert.equal(state.dirty, false);

  runCmd('u');
  assert.equal(buffer.toString(), 'hello');
  assert.equal(state.dirty, true);

  runCmd('', 'C-r');
  assert.equal(buffer.toString(), 'hello!');
  assert.equal(state.dirty, false);

  runCmd('', 'C-r');
  assert.equal(buffer.toString(), 'hello!!');
  assert.equal(state.dirty, true);
});
