import undo from './undo/index.js';
import count from './count/index.js';
import wordMotion from './wordMotion/index.js';
import lineOps from './lineOps/index.js';
import search from './search/index.js';
import lineNumbers from './lineNumbers/index.js';
import cursorLine from './cursorLine/index.js';
import autoClearMessage from './autoClearMessage/index.js';

/** Ordered registry of all known extensions. */
export const allExtensions = [
  count,
  wordMotion,
  lineOps,
  search,
  lineNumbers,
  cursorLine,
  autoClearMessage,
  undo,
];
