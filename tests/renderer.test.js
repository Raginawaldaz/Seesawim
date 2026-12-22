import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'module';
import { TextBuffer } from '../src/core/buffer.js';
import { createCursor } from '../src/core/cursor.js';
import { handleCommandKey, clearCommandPending } from '../src/core/commands.js';
import lineOpsExt from '../src/extensions/lineOps/index.js';
import { createRenderer } from '../src/core/ui/renderer.js';
import {
  escapeTags,
  displayWidth,
  sliceDisplay,
  computeHScroll,
  renderLineSlice,
} from '../src/core/ui/text.js';

const require = createRequire(import.meta.url);
const blessed = require('neo-blessed');
const program = Object.create(blessed.Program.prototype);

test('escapeTags produces braces neo-blessed parses back literally', () => {
  const escaped = escapeTags('{hello}');
  assert.equal(escaped, '{open}hello{close}');
  const parsed = blessed.helpers.parseTags(escaped, { program });
  assert.equal(parsed, '{hello}');
});

test('sliceDisplay keeps CJK characters aligned on display columns', () => {
  assert.equal(sliceDisplay('你好ab', 0, 4), '你好');
  assert.equal(sliceDisplay('你好ab', 1, 4), ' 好a');
  assert.equal(sliceDisplay('  ab', 1, 4), ' ab');
  assert.ok(displayWidth(sliceDisplay('你好ab', 1, 3)) <= 3);
  assert.equal(sliceDisplay('你好ab', 1, 2), ' ');
});

test('computeHScroll keeps the cursor cell visible', () => {
  assert.equal(computeHScroll('short', 3, 0, 20), 0);
  assert.equal(computeHScroll('short', 5, 4, 10), 0);
  assert.equal(computeHScroll('0123456789', 10, 0, 10), 1);
  assert.equal(computeHScroll('0123456789', 5, 4, 10), 0);
  assert.equal(computeHScroll('a'.repeat(50), 40, 10, 20), 21);
  assert.equal(computeHScroll('a'.repeat(50), 30, 21, 20), 21);
  assert.equal(computeHScroll('a'.repeat(50), 20, 21, 20), 15);
  assert.equal(computeHScroll('ab你cd', 2, 0, 3), 1);
  assert.equal(computeHScroll('你', 0, 0, 1), 0);
});

test('renderLineSlice places cursor and highlights without tag or SGR leaks', () => {
  const spec = (col) => ({
    col,
    openTag: '{black-fg}{white-bg}',
    closeTag: '{/white-bg}{/black-fg}',
  });

  assert.equal(
    renderLineSlice('', 0, 10, spec(0)),
    '{black-fg}{white-bg} {/white-bg}{/black-fg}'
  );
  assert.equal(
    renderLineSlice('abc', 0, 10, spec(0)),
    '{black-fg}{white-bg}a{/white-bg}{/black-fg}bc'
  );
  assert.equal(
    renderLineSlice('abc', 0, 10, spec(3)),
    'abc{black-fg}{white-bg} {/white-bg}{/black-fg}'
  );
  assert.equal(
    renderLineSlice('abc', 1, 3, spec(3)),
    'bc{black-fg}{white-bg} {/white-bg}{/black-fg}'
  );
  assert.equal(
    renderLineSlice('你好a', 0, 10, spec(1)),
    '你{black-fg}{white-bg}好{/white-bg}{/black-fg}a'
  );
  assert.equal(
    renderLineSlice('{x}', 0, 10, spec(0)),
    '{black-fg}{white-bg}{open}{/white-bg}{/black-fg}x{close}'
  );
  assert.equal(
    renderLineSlice('😀a', 0, 10, spec(0)),
    '{black-fg}{white-bg}😀{/white-bg}{/black-fg}a'
  );

  const boldLine = `{bold}${renderLineSlice('abc', 0, 10, spec(1))}{/bold}`;
  const ansi = blessed.helpers.parseTags(boldLine, { program });
  assert.ok(
    ansi.includes('\x1b[1ma\x1b[30m\x1b[47mb\x1b[49m\x1b[39mc\x1b[22m')
  );

  const hlNoCursor = renderLineSlice('hello foo bar', 0, 20, null, [{ start: 6, end: 9 }]);
  assert.equal(
    hlNoCursor,
    'hello {black-fg}{yellow-bg}foo{/yellow-bg}{/black-fg} bar'
  );
  const hlWithCursor = renderLineSlice('hello {foo}', 0, 20, spec(7), [
    { start: 6, end: 11 },
  ]);
  assert.equal(
    hlWithCursor,
    'hello {black-fg}{yellow-bg}{open}{/yellow-bg}{/black-fg}{black-fg}{white-bg}f{/white-bg}{/black-fg}{black-fg}{yellow-bg}oo{close}{/yellow-bg}{/black-fg}'
  );
  const boldHlAnsi = blessed.helpers.parseTags(`{bold}${hlWithCursor}{/bold}`, {
    program,
  });
  assert.ok(
    boldHlAnsi.includes(
      '\x1b[1mhello \x1b[30m\x1b[43m{\x1b[49m\x1b[39m\x1b[30m\x1b[47mf\x1b[49m\x1b[39m\x1b[30m\x1b[43moo}\x1b[49m\x1b[39m\x1b[22m'
    )
  );
});

test('renderer paints modes, hooks, and horizontal scroll through mock UI', () => {
  const mkBox = (extra = {}) => ({
    content: '',
    style: {},
    setContent(v) {
      this.content = v;
    },
    ...extra,
  });
  const ui = {
    screen: {
      width: 20,
      height: 10,
      render() {},
      program: {
        hideCursor() {},
        showCursor() {},
        cup() {},
        flush() {},
      },
    },
    title: mkBox(),
    code: mkBox({ lpos: { height: 5 } }),
    status: mkBox(),
    ruleTop: mkBox(),
    inputRow: mkBox({ lpos: { yi: 8, xi: 0 } }),
    ruleBottom: mkBox(),
  };

  const buffer = TextBuffer.fromString('0123456789ABCDEFGHIJKLMN\nshort');
  const state = {
    mode: 'command',
    buffer,
    cursor: createCursor(0, 22),
    countPrefix: '5',
    pendingOp: 'd',
    filePath: 'demo.txt',
    dirty: false,
    message: '',
    messageKind: 'info',
    inputText: '',
    inputCol: 0,
    inputHScroll: 0,
    codeHScroll: 0,
  };

  const hooks = {
    gutters: [() => ' 1 '],
    lineDecorators: [(_row, body) => body],
    lineHighlighters: [
      (_row, line) => {
        if (!state.modeTheme || state.mode !== 'search') return null;
        const idx = line.indexOf('short');
        return idx >= 0 ? [{ start: idx, end: idx + 5 }] : null;
      },
    ],
    codeCacheKeys: [() => (state.mode === 'search' ? 's:short' : '')],
    statusSegments: [() => (state.mode === 'search' ? '[1/1]' : '')],
  };

  const renderer = createRenderer(ui, () => state, hooks);
  renderer.paintSync();
  assert.ok(state.codeHScroll > 0);
  assert.ok(
    ui.code.content.includes('{black-fg}{white-bg}M{/white-bg}{/black-fg}')
  );
  assert.ok(ui.status.content.includes('x5 d'));
  assert.equal(ui.ruleTop.style.fg, 'red');

  state.mode = 'insert';
  state.inputText = buffer.getLine(0);
  state.inputCol = 22;
  renderer.paintSync();
  assert.ok(
    ui.code.content.includes('{black-fg}{cyan-bg}M{/cyan-bg}{/black-fg}')
  );
  assert.ok(
    ui.status.content.includes('{black-fg}{cyan-bg} INSERT {/cyan-bg}{/black-fg}')
  );
  assert.equal(ui.ruleTop.style.fg, 'white');

  state.mode = 'ex';
  state.inputText = ':w';
  state.inputCol = 2;
  renderer.paintSync();
  assert.equal(ui.ruleTop.style.fg, 'yellow');
  assert.ok(
    ui.status.content.includes('{black-fg}{yellow-bg} EX {/yellow-bg}{/black-fg}')
  );

  state.mode = 'command';
  state.cursor = createCursor(1, 2);
  renderer.paintSync();
  assert.equal(state.codeHScroll, 0);

  state.mode = 'search';
  state.modeTheme = {
    pill: '{black-fg}{green-bg} SEARCH {/green-bg}{/black-fg}',
    borderFg: 'green',
    prompt: '{green-fg}>{/green-fg}',
  };
  state.inputText = '/short';
  state.inputCol = 6;
  state.cursor = createCursor(1, 0);
  renderer.paintSync();
  assert.equal(ui.ruleTop.style.fg, 'green');
  assert.ok(
    ui.status.content.includes('{black-fg}{green-bg} SEARCH {/green-bg}{/black-fg}')
  );
  assert.ok(ui.status.content.includes('[1/1]'));
  assert.ok(
    ui.code.content.includes(
      '{black-fg}{white-bg}s{/white-bg}{/black-fg}{black-fg}{yellow-bg}hort{/yellow-bg}{/black-fg}'
    )
  );
  state.modeTheme = null;
});

test('command pending operators handle gg and cancellation', () => {
  const buffer = TextBuffer.fromString('one\ntwo\nthree');
  const state = {
    mode: 'command',
    buffer,
    cursor: createCursor(2, 0),
    countPrefix: '',
    pendingOp: '',
  };

  handleCommandKey(state, 'g');
  assert.equal(state.pendingOp, 'g');
  handleCommandKey(state, 'g');
  assert.equal(state.pendingOp, '');
  assert.equal(state.cursor.row, 0);

  handleCommandKey(state, 'g');
  handleCommandKey(state, 'j');
  assert.equal(state.pendingOp, '');
  assert.equal(state.cursor.row, 1);

  handleCommandKey(state, 'g');
  clearCommandPending(state);
  assert.equal(state.pendingOp, '');
});

test('lineOps pending d/y operators cancel correctly', () => {
  const buffer = TextBuffer.fromString('one\ntwo\nthree');
  const state = {
    mode: 'command',
    buffer,
    cursor: createCursor(0, 0),
    countPrefix: '',
    pendingOp: '',
    dirty: false,
  };
  const listeners = new Map();
  const cmdHandlers = [];
  lineOpsExt.setup({
    state,
    buffer,
    on(ev, fn) {
      if (!listeners.has(ev)) listeners.set(ev, []);
      listeners.get(ev).push(fn);
    },
    addCommandKey(fn) {
      cmdHandlers.push(fn);
    },
  });
  const runOp = (k) => cmdHandlers[0](k);
  const emitMode = (from, to) => {
    for (const fn of listeners.get('modeChange') || []) fn({ from, to });
  };

  runOp('d');
  assert.equal(state.pendingOp, 'd');
  state.countPrefix = '2';
  const r2 = runOp('j');
  assert.equal(r2, null);
  assert.equal(state.pendingOp, '');
  assert.equal(state.countPrefix, '');

  runOp('y');
  assert.equal(state.pendingOp, 'y');
  emitMode('command', 'insert');
  assert.equal(state.pendingOp, '');
});
