/**
 * Case-insensitive in-file search extension:
 * Command mode: / (forward), ? (backward), n / N (repeat, honors count), Esc (clear highlights).
 * Ex mode: :noh / :nohlsearch.
 */

import { takeCount } from '../../core/commands.js';
import { clampCursor } from '../../core/cursor.js';

const MAX_COUNT_MATCHES = 999;

/**
 * Find all non-overlapping case-insensitive literal matches on a single line.
 * @param {string} line
 * @param {string} pattern
 * @returns {Array<{ start: number, end: number }>}
 */
export function findLineMatches(line, pattern) {
  const pat = String(pattern ?? '');
  if (!pat) return [];
  const s = String(line ?? '');
  const hay = s.toLowerCase();
  const needle = pat.toLowerCase();
  if (!needle || hay.length < needle.length) return [];

  const sameLen = hay.length === s.length;
  const matches = [];
  let idx = 0;
  while (idx <= hay.length - needle.length) {
    const hit = hay.indexOf(needle, idx);
    if (hit === -1) break;
    const end = sameLen ? hit + needle.length : Math.min(s.length, hit + pat.length);
    if (sameLen || s.slice(hit, end).toLowerCase() === needle) {
      matches.push({ start: hit, end });
    }
    idx = hit + Math.max(1, needle.length);
  }
  return matches;
}

/**
 * Find the next or previous match span across `buffer` with optional wrap-around.
 * @param {import('../../core/buffer.js').TextBuffer} buffer
 * @param {{ row: number, col: number }} fromPos
 * @param {string} pattern
 * @param {1|-1} [dir]
 * @param {{ wrap?: boolean, inclusive?: boolean }} [options]
 * @returns {null | { row: number, col: number, end: number, wrapped: boolean }}
 */
export function findNextMatch(buffer, fromPos, pattern, dir = 1, options = {}) {
  const pat = String(pattern ?? '');
  if (!pat || !buffer || buffer.lineCount <= 0) return null;

  const wrap = options.wrap !== false;
  const inclusive = Boolean(options.inclusive);
  const pos = clampCursor(fromPos || { row: 0, col: 0 }, buffer);
  const lineCount = buffer.lineCount;

  if (dir >= 0) {
    const minFirstCol = inclusive ? pos.col : pos.col + 1;
    for (let r = pos.row; r < lineCount; r++) {
      const spans = findLineMatches(buffer.getLine(r), pat);
      const minCol = r === pos.row ? minFirstCol : 0;
      for (const m of spans) {
        if (m.start >= minCol) {
          return { row: r, col: m.start, end: m.end, wrapped: false };
        }
      }
    }
    if (!wrap) return null;
    for (let r = 0; r <= pos.row; r++) {
      const spans = findLineMatches(buffer.getLine(r), pat);
      for (const m of spans) {
        if (r < pos.row || m.start < minFirstCol) {
          return { row: r, col: m.start, end: m.end, wrapped: true };
        }
      }
    }
    return null;
  }

  // Backward search
  const maxFirstCol = inclusive ? pos.col : pos.col - 1;
  for (let r = pos.row; r >= 0; r--) {
    const spans = findLineMatches(buffer.getLine(r), pat);
    for (let i = spans.length - 1; i >= 0; i--) {
      const m = spans[i];
      if (r < pos.row || m.start <= maxFirstCol) {
        return { row: r, col: m.start, end: m.end, wrapped: false };
      }
    }
  }
  if (!wrap) return null;
  for (let r = lineCount - 1; r >= pos.row; r--) {
    const spans = findLineMatches(buffer.getLine(r), pat);
    for (let i = spans.length - 1; i >= 0; i--) {
      const m = spans[i];
      if (r > pos.row || m.start > maxFirstCol) {
        return { row: r, col: m.start, end: m.end, wrapped: true };
      }
    }
  }
  return null;
}

/**
 * Scan buffer up to `maxMatches` to summarize `[current/total]` near cursor.
 */
export function collectMatchIndex(
  buffer,
  pattern,
  maxMatches = MAX_COUNT_MATCHES
) {
  const pat = String(pattern ?? '');
  const hits = [];
  if (!pat || !buffer) return { hits, capped: false };

  for (let r = 0; r < buffer.lineCount; r++) {
    const spans = findLineMatches(buffer.getLine(r), pat);
    for (const m of spans) {
      if (hits.length >= maxMatches) {
        return { hits, capped: true };
      }
      hits.push({ row: r, start: m.start, end: m.end });
    }
  }
  return { hits, capped: false };
}

export function formatMatchStatus(hits, capped, cursor) {
  if (!hits.length) return '[0]';
  let current = 0;
  for (let i = 0; i < hits.length; i++) {
    const h = hits[i];
    if (h.row === cursor.row && cursor.col >= h.start && cursor.col < h.end) {
      current = i + 1;
      break;
    }
  }
  const totalLabel = capped ? `${hits.length}+` : `${hits.length}`;
  return current > 0 ? `[${current}/${totalLabel}]` : `[${totalLabel}]`;
}

export default {
  name: 'search',
  setup(ctx) {
    const search = {
      pattern: '',
      dir: 1,
      active: false,
      origin: null,
    };

    let cachedIndex = {
      version: -1,
      pattern: '',
      hits: [],
      capped: false,
    };

    function getMatchIndex(pat) {
      if (
        cachedIndex.version === ctx.buffer.version &&
        cachedIndex.pattern === pat
      ) {
        return cachedIndex;
      }
      const { hits, capped } = collectMatchIndex(ctx.buffer, pat);
      cachedIndex = {
        version: ctx.buffer.version,
        pattern: pat,
        hits,
        capped,
      };
      return cachedIndex;
    }

    function restoreOrigin(origin) {
      if (!origin) return;
      ctx.state.cursor = { ...origin.cursor };
      ctx.state.codeHScroll = origin.codeHScroll;
    }

    function enterSearch(dir) {
      search.origin = {
        cursor: { ...ctx.state.cursor },
        codeHScroll: ctx.state.codeHScroll || 0,
        prevPattern: search.pattern,
        prevActive: search.active,
      };
      search.dir = dir;
      ctx.enterInputMode({
        mode: 'search',
        pill: '{black-fg}{green-bg} SEARCH {/green-bg}{/black-fg}',
        borderFg: 'green',
        prompt: '{green-fg}>{/green-fg}',
        inputText: dir === -1 ? '?' : '/',
        inputCol: 1,
      });
    }

    function previewFromInput(inputText) {
      const origin = search.origin;
      if (!origin) return;
      const pat = String(inputText ?? '').slice(1);
      if (!pat) {
        search.pattern = origin.prevPattern;
        search.active = false;
        restoreOrigin(origin);
        ctx.state.message = '';
        ctx.state.messageKind = 'info';
        return;
      }

      search.pattern = pat;
      search.active = true;
      const hit = findNextMatch(ctx.buffer, origin.cursor, pat, search.dir, {
        wrap: true,
        inclusive: true,
      });
      if (hit) {
        ctx.state.cursor = { row: hit.row, col: hit.col };
        ctx.state.message = '';
        ctx.state.messageKind = 'info';
      } else {
        restoreOrigin(origin);
        ctx.state.message = `Not found: ${pat}`;
        ctx.state.messageKind = 'error';
      }
    }

    function cancelSearch() {
      const origin = search.origin;
      search.origin = null;
      if (origin) {
        restoreOrigin(origin);
        search.pattern = origin.prevPattern;
        search.active = origin.prevActive;
      }
      ctx.enterCommandMode();
    }

    function commitSearch() {
      const origin = search.origin || {
        cursor: { ...ctx.state.cursor },
        codeHScroll: ctx.state.codeHScroll || 0,
        prevPattern: search.pattern,
        prevActive: search.active,
      };
      search.origin = null;

      const typed = String(ctx.state.inputText ?? '').slice(1);
      const pat = typed || origin.prevPattern;
      if (!pat) {
        search.active = false;
        ctx.enterCommandMode();
        return;
      }

      search.pattern = pat;
      const inclusive = typed.length > 0;
      const hit = findNextMatch(ctx.buffer, origin.cursor, pat, search.dir, {
        wrap: true,
        inclusive,
      });

      if (!hit) {
        search.active = false;
        restoreOrigin(origin);
        ctx.enterCommandMode();
        ctx.setMessage(`E486: Pattern not found: ${pat}`, 'error');
        return;
      }

      search.active = true;
      ctx.state.cursor = { row: hit.row, col: hit.col };
      ctx.enterCommandMode();
      if (hit.wrapped) {
        ctx.setMessage(
          search.dir === 1
            ? 'Search hit BOTTOM, continuing at TOP'
            : 'Search hit TOP, continuing at BOTTOM',
          'info'
        );
      }
    }

    function stepSearch(stepDir) {
      const count = takeCount(ctx.state);
      if (!search.pattern) {
        return {
          handled: true,
          enterInsert: false,
          enterEx: false,
          message: 'E35: No previous search pattern',
          messageKind: 'error',
        };
      }

      const effectiveDir = search.dir * stepDir >= 0 ? 1 : -1;
      let pos = { ...ctx.state.cursor };
      let wrapped = false;
      for (let i = 0; i < count; i++) {
        const hit = findNextMatch(ctx.buffer, pos, search.pattern, effectiveDir, {
          wrap: true,
          inclusive: false,
        });
        if (!hit) {
          return {
            handled: true,
            enterInsert: false,
            enterEx: false,
            message: `E486: Pattern not found: ${search.pattern}`,
            messageKind: 'error',
          };
        }
        pos = { row: hit.row, col: hit.col };
        if (hit.wrapped) wrapped = true;
      }

      search.active = true;
      ctx.state.cursor = pos;
      return {
        handled: true,
        enterInsert: false,
        enterEx: false,
        message: wrapped
          ? effectiveDir === 1
            ? 'Search hit BOTTOM, continuing at TOP'
            : 'Search hit TOP, continuing at BOTTOM'
          : null,
        messageKind: 'info',
      };
    }

    ctx.on('modeChange', ({ from }) => {
      if (from === 'search') {
        search.origin = null;
      }
    });

    ctx.addModeKey('search', (ch, key) => {
      const prefix = search.dir === -1 ? '?' : '/';
      return ctx.handlePrefixInput(ch, key, {
        prefix,
        onChange: previewFromInput,
        onSubmit: commitSearch,
        onCancel: cancelSearch,
      });
    });

    ctx.addCommandKey((cmdKey, rawKey) => {
      if (ctx.state.mode !== 'command') return null;

      if (
        (rawKey?.full === 'escape' || rawKey?.name === 'escape') &&
        search.active
      ) {
        search.active = false;
        return { handled: true, enterInsert: false, enterEx: false, message: null };
      }

      if (cmdKey === '/') {
        enterSearch(1);
        return { handled: true, enterInsert: false, enterEx: false, message: null };
      }
      if (cmdKey === '?') {
        enterSearch(-1);
        return { handled: true, enterInsert: false, enterEx: false, message: null };
      }
      if (cmdKey === 'n') {
        return stepSearch(1);
      }
      if (cmdKey === 'N') {
        return stepSearch(-1);
      }
      return null;
    });

    ctx.addExCommand((raw) => {
      const m = /^(nohlsearch|noh)(?:\s+(.*))?$/i.exec(String(raw || '').trim());
      if (!m) return null;
      if (m[2] && m[2].trim()) {
        return { ok: false, message: 'E488: Trailing characters' };
      }
      search.active = false;
      return { ok: true, message: '' };
    });

    ctx.addLineHighlighter((_row, line) => {
      if (!search.active || !search.pattern) return null;
      return findLineMatches(line, search.pattern);
    });

    ctx.addCodeCacheKey(() => {
      if (!search.active || !search.pattern) return '';
      return `search:${search.pattern}`;
    });

    ctx.addStatusSegment((state) => {
      if (!search.active || !search.pattern) return '';
      const { hits, capped } = getMatchIndex(search.pattern);
      return formatMatchStatus(hits, capped, state.cursor);
    });
  },
};
