import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const blessed = require('neo-blessed');

export function escapeTags(text) {
  return String(text).replace(/[{}]/g, (ch) => (ch === '{' ? '{open}' : '{close}'));
}

export function displayWidth(text) {
  return blessed.unicode.strWidth(String(text ?? ''));
}

export function charDisplayWidth(str, index) {
  const s = String(str ?? '');
  if (index < 0 || index >= s.length) return 0;
  return Math.max(0, blessed.unicode.charWidth(s, index) || 0);
}

/**
 * Compute horizontal scroll offset (in display columns) so the cursor cell
 * remains visible within `availWidth`, snapping back to 0 when the cursor
 * fits in the first screen.
 */
export function computeHScroll(line, cursorCol, prevScroll, availWidth, trailingCell = 1) {
  const s = String(line ?? '');
  const avail = Math.max(1, availWidth || 1);
  const col = Math.max(0, Math.min(cursorCol ?? 0, s.length));
  const caretW = displayWidth(s.slice(0, col));
  const cellW =
    col < s.length
      ? Math.max(1, charDisplayWidth(s, col) || 1)
      : Math.max(1, trailingCell || 1);

  const totalW = displayWidth(s);
  if (totalW <= avail && caretW + cellW <= avail) {
    return 0;
  }

  let hscroll = Number.isFinite(prevScroll) && prevScroll > 0 ? prevScroll : 0;
  if (caretW < hscroll) {
    if (caretW + cellW <= avail) {
      hscroll = 0;
    } else {
      const margin = Math.min(8, Math.floor(avail / 4));
      hscroll = Math.max(0, caretW - margin);
    }
  }
  if (caretW + cellW - hscroll > avail) {
    hscroll = Math.min(caretW, Math.max(0, caretW + cellW - avail));
  }
  return Math.max(0, hscroll);
}

function walkDisplaySlice(str, startCol, maxWidth, visit) {
  const s = String(str ?? '');
  const start = Math.max(0, startCol || 0);
  const limit = Math.max(0, maxWidth || 0);
  if (limit === 0) return { col: 0, taken: 0, start, limit };

  let col = 0;
  let taken = 0;
  for (let i = 0; i < s.length; ) {
    const charStart = i;
    const w = Math.max(0, blessed.unicode.charWidth(s, i) || 0);
    const step = blessed.unicode.isSurrogate(s, i) ? 2 : 1;
    const ch = s.slice(i, i + step);
    i += step;

    if (col + w <= start) {
      col += w;
      visit('', charStart, i, true);
      continue;
    }
    if (col < start) {
      // Wide char straddles `start`: pad the visible remainder so columns align.
      const pad = Math.min(limit - taken, col + w - start);
      if (pad > 0) {
        visit(' '.repeat(pad), charStart, i, false);
        taken += pad;
      }
      col += w;
      if (taken >= limit) break;
      continue;
    }
    if (taken + w > limit) break;
    visit(ch, charStart, i, false);
    taken += w;
    col += w;
  }
  return { col, taken, start, limit };
}

/** Slice `str` by terminal display columns (CJK = 2). */
export function sliceDisplay(str, startCol, maxWidth) {
  if (!str) return '';
  let out = '';
  walkDisplaySlice(str, startCol, maxWidth, (text, _s, _e, skipped) => {
    if (!skipped) out += text;
  });
  return out;
}

const MATCH_OPEN = '{black-fg}{yellow-bg}';
const MATCH_CLOSE = '{/yellow-bg}{/black-fg}';

/**
 * Slice `line` for the code viewport, optionally highlighting match spans and
 * wrapping the cursor cell (or EOL space) while escaping braces safely.
 * @param {string} line
 * @param {number} startCol
 * @param {number} maxWidth
 * @param {null | { col: number, openTag: string, closeTag: string }} [cursorSpec]
 * @param {null | Array<{ start: number, end: number, openTag?: string, closeTag?: string }>} [highlights]
 */
export function renderLineSlice(
  line,
  startCol,
  maxWidth,
  cursorSpec = null,
  highlights = null
) {
  const s = String(line ?? '');
  if (Math.max(0, maxWidth || 0) === 0) return '';
  const rawSpans = Array.isArray(highlights)
    ? highlights.filter((h) => h && h.end > h.start)
    : [];
  if (!cursorSpec && !rawSpans.length) {
    return escapeTags(sliceDisplay(s, startCol, maxWidth)) || ' ';
  }

  const spans =
    rawSpans.length > 1
      ? rawSpans.slice().sort((a, b) => a.start - b.start)
      : rawSpans;
  const hasCursor = !!cursorSpec;
  const targetCol = hasCursor
    ? Math.max(0, Math.min(cursorSpec.col ?? 0, s.length))
    : -1;
  const cursorOpen = cursorSpec?.openTag || '';
  const cursorClose = cursorSpec?.closeTag || '';

  let spanIdx = 0;
  let cursorDone = false;
  let out = '';
  let curKey = 'none';
  let curOpen = '';
  let curClose = '';
  let curText = '';

  function flushSegment() {
    if (!curText) return;
    const escaped = escapeTags(curText);
    out += curOpen ? `${curOpen}${escaped}${curClose}` : escaped;
    curText = '';
  }

  function pushSegment(key, open, close, text) {
    if (!text) return;
    if (key !== curKey) {
      flushSegment();
      curKey = key;
      curOpen = open;
      curClose = close;
    }
    curText += text;
  }

  const { col, taken, start, limit } = walkDisplaySlice(
    s,
    startCol,
    maxWidth,
    (text, charStart, charEnd, skipped) => {
      const isTarget =
        hasCursor && !cursorDone && targetCol >= charStart && targetCol < charEnd;
      if (skipped) {
        if (isTarget) cursorDone = true;
        return;
      }
      if (isTarget) {
        cursorDone = true;
        pushSegment('cursor', cursorOpen, cursorClose, text);
        return;
      }

      while (spanIdx < spans.length && spans[spanIdx].end <= charStart) {
        spanIdx += 1;
      }
      const span = spanIdx < spans.length ? spans[spanIdx] : null;
      if (span && charStart < span.end && charEnd > span.start) {
        const open = span.openTag || MATCH_OPEN;
        const close = span.closeTag || MATCH_CLOSE;
        pushSegment(`match:${open}:${close}`, open, close, text);
      } else {
        pushSegment('none', '', '', text);
      }
    }
  );

  if (hasCursor && !cursorDone && targetCol >= s.length && col >= start && taken + 1 <= limit) {
    pushSegment('cursor', cursorOpen, cursorClose, ' ');
  }

  flushSegment();
  return out || ' ';
}
