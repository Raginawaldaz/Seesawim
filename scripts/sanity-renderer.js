/**
 * Non-TUI sanity checks for viewport cursor slicing, horizontal scrolling,
 * CJK alignment, tag escaping, and pending command-chord transitions.
 * Run: node scripts/sanity-renderer.js
 */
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

console.log('escapeTags & neo-blessed tag safety');
{
  const escaped = escapeTags('{hello}');
  assert(escaped === '{open}hello{close}', `escapeTags uses {open}/{close} (${escaped})`);
  const parsed = blessed.helpers.parseTags(escaped, { program: blessed.program() });
  assert(parsed === '{hello}', `neo-blessed parses {open}/{close} back to literal braces`);
}

console.log('sliceDisplay CJK straddle alignment');
{
  assert(sliceDisplay('你好ab', 0, 4) === '你好', 'start 0 width 4 -> 你好');
  assert(sliceDisplay('你好ab', 1, 4) === ' 好a', 'start 1 pads straddling 你 -> " 好a"');
  assert(sliceDisplay('  ab', 1, 4) === ' ab', 'ascii start 1 width 4 -> " ab"');
  assert(
    displayWidth(sliceDisplay('你好ab', 1, 3)) <= 3,
    'straddle slice never exceeds maxWidth'
  );
  assert(sliceDisplay('你好ab', 1, 2) === ' ', 'straddle with width 2 skips next wide char');
}

console.log('computeHScroll');
{
  assert(computeHScroll('short', 3, 0, 20) === 0, 'short line stays at 0');
  assert(computeHScroll('short', 5, 4, 10) === 0, 'short line at EOL snaps back from prevScroll');
  assert(computeHScroll('0123456789', 10, 0, 10) === 1, 'EOL block at exact width scrolls by 1');
  assert(computeHScroll('0123456789', 5, 4, 10) === 0, 'moving back inside screen snaps to 0');
  assert(computeHScroll('a'.repeat(50), 40, 10, 20) === 21, 'scrolls right to keep col 40 visible');
  assert(computeHScroll('a'.repeat(50), 30, 21, 20) === 21, 'stays steady while cursor inside view');
  assert(computeHScroll('a'.repeat(50), 20, 21, 20) === 15, 'scrolls left smoothly past left edge');
  assert(computeHScroll('ab你cd', 2, 0, 3) === 1, '2-col CJK char at col 2 scrolls so both cols fit');
  assert(computeHScroll('你', 0, 0, 1) === 0, '1-col viewport never advances past CJK cursor start');
}

console.log('renderLineSlice cursor placement');
{
  const spec = (col) => ({
    col,
    openTag: '{black-fg}{white-bg}',
    closeTag: '{/white-bg}{/black-fg}',
  });

  assert(
    renderLineSlice('', 0, 10, spec(0)) === '{black-fg}{white-bg} {/white-bg}{/black-fg}',
    'empty line renders block space cursor'
  );
  assert(
    renderLineSlice('abc', 0, 10, spec(0)) === '{black-fg}{white-bg}a{/white-bg}{/black-fg}bc',
    'cursor at col 0'
  );
  assert(
    renderLineSlice('abc', 0, 10, spec(3)) === 'abc{black-fg}{white-bg} {/white-bg}{/black-fg}',
    'cursor at EOL renders trailing block space'
  );
  assert(
    renderLineSlice('abc', 1, 3, spec(3)) === 'bc{black-fg}{white-bg} {/white-bg}{/black-fg}',
    'scrolled EOL fits inside maxWidth'
  );
  assert(
    renderLineSlice('你好a', 0, 10, spec(1)) === '你{black-fg}{white-bg}好{/white-bg}{/black-fg}a',
    'cursor wraps full 2-col CJK glyph'
  );
  assert(
    renderLineSlice('{x}', 0, 10, spec(0)) === '{black-fg}{white-bg}{open}{/white-bg}{/black-fg}x{close}',
    'cursor on brace escapes cleanly'
  );
  assert(
    renderLineSlice('😀a', 0, 10, spec(0)) === '{black-fg}{white-bg}😀{/white-bg}{/black-fg}a',
    'cursor on surrogate pair does not split code units'
  );

  // Verify {bold} + {black-fg}{white-bg} composes cleanly without leaking white-bg
  const prog = blessed.program();
  const boldLine = `{bold}${renderLineSlice('abc', 0, 10, spec(1))}{/bold}`;
  const ansi = blessed.helpers.parseTags(boldLine, { program: prog });
  assert(
    ansi.includes('\x1b[1ma\x1b[30m\x1b[47mb\x1b[49m\x1b[39mc\x1b[22m'),
    'bold + fg/bg cursor resets bg/fg before c and bold after c'
  );

  // Highlight spans + overlapping cursor priority
  const hlNoCursor = renderLineSlice('hello foo bar', 0, 20, null, [{ start: 6, end: 9 }]);
  assert(
    hlNoCursor === 'hello {black-fg}{yellow-bg}foo{/yellow-bg}{/black-fg} bar',
    'highlights span cleanly when no cursor on row'
  );
  const hlWithCursor = renderLineSlice('hello {foo}', 0, 20, spec(7), [{ start: 6, end: 11 }]);
  assert(
    hlWithCursor ===
      'hello {black-fg}{yellow-bg}{open}{/yellow-bg}{/black-fg}{black-fg}{white-bg}f{/white-bg}{/black-fg}{black-fg}{yellow-bg}oo{close}{/yellow-bg}{/black-fg}',
    'cursor wins inside highlighted span and braces escape safely'
  );
  const boldHlAnsi = blessed.helpers.parseTags(`{bold}${hlWithCursor}{/bold}`, { program: prog });
  assert(
    boldHlAnsi.includes('\x1b[1mhello \x1b[30m\x1b[43m{\x1b[49m\x1b[39m\x1b[30m\x1b[47mf\x1b[49m\x1b[39m\x1b[30m\x1b[43moo}\x1b[49m\x1b[39m\x1b[22m'),
    'bold + yellow highlight + white cursor composes without SGR leak'
  );
}

console.log('renderer integration (mock ui boxes)');
{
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
  assert(state.codeHScroll > 0, `codeHScroll scrolled right (${state.codeHScroll})`);
  assert(
    ui.code.content.includes('{black-fg}{white-bg}M{/white-bg}{/black-fg}'),
    'command mode highlights active char M with white block'
  );
  assert(ui.status.content.includes('x5 d'), 'status shows count and pendingOp');
  assert(ui.ruleTop.style.fg === 'red', 'command mode uses red rules');

  // Switch to insert mode: cyan mirror caret + white rules
  state.mode = 'insert';
  state.inputText = buffer.getLine(0);
  state.inputCol = 22;
  renderer.paintSync();
  assert(
    ui.code.content.includes('{black-fg}{cyan-bg}M{/cyan-bg}{/black-fg}'),
    'insert mode shows cyan mirror caret in code viewport'
  );
  assert(ui.status.content.includes('{black-fg}{cyan-bg} INSERT {/cyan-bg}{/black-fg}'), 'insert pill');
  assert(ui.ruleTop.style.fg === 'white', 'insert mode uses white rules');

  // Switch to ex mode: yellow rules
  state.mode = 'ex';
  state.inputText = ':w';
  state.inputCol = 2;
  renderer.paintSync();
  assert(ui.ruleTop.style.fg === 'yellow', 'ex mode uses yellow rules');
  assert(ui.status.content.includes('{black-fg}{yellow-bg} EX {/yellow-bg}{/black-fg}'), 'ex pill');

  // Move to short line: codeHScroll snaps back to 0
  state.mode = 'command';
  state.cursor = createCursor(1, 2);
  renderer.paintSync();
  assert(state.codeHScroll === 0, 'moving to short line resets codeHScroll to 0');

  // Extension modeTheme + lineHighlighters + statusSegments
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
  assert(ui.ruleTop.style.fg === 'green', 'custom modeTheme sets green border');
  assert(ui.status.content.includes('{black-fg}{green-bg} SEARCH {/green-bg}{/black-fg}'), 'custom mode pill');
  assert(ui.status.content.includes('[1/1]'), 'statusSegments rendered');
  assert(
    ui.code.content.includes('{black-fg}{white-bg}s{/white-bg}{/black-fg}{black-fg}{yellow-bg}hort{/yellow-bg}{/black-fg}'),
    'lineHighlighters renders match around cursor'
  );
  state.modeTheme = null;
}

console.log('commands pendingOp transitions');
{
  const buffer = TextBuffer.fromString('one\ntwo\nthree');
  const state = {
    mode: 'command',
    buffer,
    cursor: createCursor(2, 0),
    countPrefix: '',
    pendingOp: '',
  };

  handleCommandKey(state, 'g');
  assert(state.pendingOp === 'g', 'first g sets pendingOp=g');
  handleCommandKey(state, 'g');
  assert(state.pendingOp === '' && state.cursor.row === 0, 'second g runs gg and clears pendingOp');

  handleCommandKey(state, 'g');
  handleCommandKey(state, 'j');
  assert(state.pendingOp === '' && state.cursor.row === 1, 'g followed by j clears pendingOp');

  handleCommandKey(state, 'g');
  clearCommandPending(state);
  assert(state.pendingOp === '', 'clearCommandPending clears pendingOp');
}

console.log('lineOps pendingOp transitions');
{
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
  assert(state.pendingOp === 'd', 'first d sets state.pendingOp=d');
  state.countPrefix = '2';
  const r2 = runOp('j');
  assert(r2 === null && state.pendingOp === '' && state.countPrefix === '', 'd followed by non-d clears pendingOp and countPrefix');

  runOp('y');
  assert(state.pendingOp === 'y', 'first y sets state.pendingOp=y');
  emitMode('command', 'insert');
  assert(state.pendingOp === '', 'modeChange clears pending d/y');
}

console.log('');
console.log(`Result: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
