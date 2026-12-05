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

/**
 * Slice `line` for the code viewport and wrap the cursor cell (or EOL space)
 * in `cursorSpec.openTag` / `cursorSpec.closeTag` while escaping braces safely.
 * @param {string} line
 * @param {number} startCol
 * @param {number} maxWidth
 * @param {null | { col: number, openTag: string, closeTag: string }} [cursorSpec]
 */
export function renderLineSlice(line, startCol, maxWidth, cursorSpec = null) {
  const s = String(line ?? '');
  if (Math.max(0, maxWidth || 0) === 0) return '';
  if (!cursorSpec) {
    return escapeTags(sliceDisplay(s, startCol, maxWidth)) || ' ';
  }

  const targetCol = Math.max(0, Math.min(cursorSpec.col ?? 0, s.length));
  const openTag = cursorSpec.openTag || '';
  const closeTag = cursorSpec.closeTag || '';
  let before = '';
  let cursorStr = '';
  let after = '';
  let cursorDone = false;

  const { col, taken, start, limit } = walkDisplaySlice(
    s,
    startCol,
    maxWidth,
    (text, charStart, charEnd, skipped) => {
      const isTarget = !cursorDone && targetCol >= charStart && targetCol < charEnd;
      if (skipped) {
        if (isTarget) cursorDone = true;
        return;
      }
      if (isTarget) {
        cursorStr = text;
        cursorDone = true;
      } else if (!cursorDone) {
        before += text;
      } else {
        after += text;
      }
    }
  );

  if (!cursorDone && targetCol >= s.length && col >= start && taken + 1 <= limit) {
    cursorStr = ' ';
    cursorDone = true;
  }

  let out = escapeTags(before);
  if (cursorStr) {
    out += `${openTag}${escapeTags(cursorStr)}${closeTag}`;
  }
  out += escapeTags(after);
  return out || ' ';
}
