/**
 * Blessed / neo-blessed key routing helpers.
 */

/** @returns {'command'|'insert'|null} */
export function modeFromBlessedKey(full) {
  if (full === 'C-up' || full === 'C-k') return 'command';
  if (full === 'C-down' || full === 'C-j') return 'insert';
  return null;
}

/** Normalize blessed ch/key into a single character or name for command mode. */
export function commandKeyFromBlessed(ch, key) {
  if (key && key.full && (key.ctrl || key.meta || key.name === 'escape')) {
    return null;
  }
  if (ch && ch.length === 1) return ch;
  if (key && key.name && key.name.length === 1) return key.name;
  return null;
}

/**
 * Navigation / edit keys for insert (and similar) handling.
 * @returns {'home'|'end'|'delete'|null}
 */
export function navKeyFromBlessed(key) {
  if (!key) return null;
  const full = key.full || '';
  const name = key.name || '';
  if (full === 'home' || name === 'home') return 'home';
  if (full === 'end' || name === 'end') return 'end';
  if (full === 'delete' || name === 'delete') return 'delete';
  return null;
}
