import test from 'node:test';
import assert from 'node:assert/strict';
import { TextBuffer } from '../src/core/buffer.js';
import { handleCommandKey } from '../src/core/commands.js';
import { runExCommand } from '../src/core/ex.js';
import { syncInsertToBuffer, openLineForInsert } from '../src/core/insertOps.js';
import lineOpsExt from '../src/extensions/lineOps/index.js';

test('syncInsertToBuffer only marks dirty when content changes', () => {
  const buffer = TextBuffer.fromString('abc');
  const state = {
    buffer,
    cursor: { row: 0, col: 1 },
    dirty: false,
    inputText: 'abc',
    inputCol: 1,
  };

  assert.equal(syncInsertToBuffer(state), false);
  assert.equal(state.dirty, false);
  assert.equal(buffer.version, 0);

  state.inputText = 'axbc';
  state.inputCol = 2;
  assert.equal(syncInsertToBuffer(state), true);
  assert.equal(state.dirty, true);
  assert.equal(buffer.getLine(0), 'axbc');
  assert.deepEqual(state.cursor, { row: 0, col: 2 });
});

test('lineOps x at end of line is a no-op and does not mark dirty', () => {
  const buffer = TextBuffer.fromString('abc');
  const state = {
    mode: 'command',
    buffer,
    cursor: { row: 0, col: 3 },
    dirty: false,
    countPrefix: '',
    pendingOp: '',
  };
  const handlers = [];
  lineOpsExt.setup({
    state,
    buffer,
    on() {},
    addCommandKey(fn) {
      handlers.push(fn);
    },
  });

  const result = handlers[0]('x');
  assert.equal(result.handled, true);
  assert.equal(buffer.toString(), 'abc');
  assert.equal(buffer.version, 0);
  assert.equal(state.dirty, false);

  state.cursor = { row: 0, col: 0 };
  handlers[0]('x');
  assert.equal(buffer.getLine(0), 'bc');
  assert.equal(buffer.version, 1);
  assert.equal(state.dirty, true);
});

test('o and O request an open line without mutating before insert mode', () => {
  const buffer = TextBuffer.fromString('abc');
  const state = {
    mode: 'command',
    buffer,
    cursor: { row: 0, col: 1 },
    dirty: false,
    countPrefix: '',
    pendingOp: '',
  };

  const below = handleCommandKey(state, 'o');
  assert.equal(below.enterInsert, true);
  assert.equal(below.openLine, 'below');
  assert.equal(buffer.toString(), 'abc');
  assert.equal(state.dirty, false);

  const above = handleCommandKey(state, 'O');
  assert.equal(above.enterInsert, true);
  assert.equal(above.openLine, 'above');
  assert.equal(buffer.toString(), 'abc');
  assert.equal(state.dirty, false);

  state.mode = 'insert';
  const cursor = openLineForInsert(state, 'above');
  assert.deepEqual(cursor, { row: 0, col: 0 });
  assert.equal(buffer.toString(), '\nabc');
  assert.equal(state.inputText, '');
  assert.equal(state.inputCol, 0);
  assert.equal(state.dirty, true);
});

test('Ex quit and x respect dirty state and saved path', async () => {
  const calls = { save: [], quit: 0 };
  const api = {
    async save(arg) {
      calls.save.push(arg);
      return { path: arg || 'file.txt', lines: 1, bytes: 3 };
    },
    async quit() {
      calls.quit += 1;
    },
  };

  const dirtyState = { dirty: true };
  const blocked = await runExCommand(dirtyState, 'q', api);
  assert.equal(blocked.ok, false);
  assert.match(blocked.message, /E37/);
  assert.equal(calls.quit, 0);

  const forced = await runExCommand(dirtyState, 'q!', api);
  assert.equal(forced.quit, true);
  assert.equal(calls.quit, 1);

  const cleanState = { dirty: false };
  const xClean = await runExCommand(cleanState, 'x', api);
  assert.equal(xClean.quit, true);
  assert.equal(calls.save.length, 0);
  assert.equal(calls.quit, 2);

  const xDirty = await runExCommand(dirtyState, 'x', api);
  assert.equal(xDirty.quit, true);
  assert.equal(calls.save.length, 1);
  assert.equal(calls.quit, 3);

  const write = await runExCommand(dirtyState, 'w "out.txt"', api);
  assert.equal(write.ok, true);
  assert.deepEqual(calls.save.slice(1), ['out.txt']);
});
