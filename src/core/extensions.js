import { loadSettings, isEnabled } from './settings.js';
import { allExtensions } from '../extensions/index.js';

/**
 * Create the extension host, load enabled extensions, and return hooks.
 * @param {object} deps
 * @param {object} deps.state
 * @param {import('./buffer.js').TextBuffer} deps.buffer
 * @param {() => void} deps.paint
 * @param {(text: string, kind?: string) => void} deps.setMessage
 * @param {object} [deps.editorApi]
 */
export function createExtensionHost({
  state,
  buffer,
  paint,
  setMessage,
  editorApi = {},
}) {
  const { settings, error: settingsError } = loadSettings();

  /** @type {Map<string, Set<Function>>} */
  const listeners = new Map();
  /** @type {Function[]} */
  const commandKeyHandlers = [];
  /** @type {Function[]} */
  const insertKeyHandlers = [];
  /** @type {Map<string, Function[]>} */
  const modeKeyHandlers = new Map();
  /** @type {Function[]} */
  const exCommandHandlers = [];
  /** @type {Function[]} */
  const gutters = [];
  /** @type {Function[]} */
  const lineDecorators = [];
  /** @type {Function[]} */
  const lineHighlighters = [];
  /** @type {Function[]} */
  const codeCacheKeys = [];
  /** @type {Function[]} */
  const statusSegments = [];

  function on(event, fn) {
    if (!listeners.has(event)) listeners.set(event, new Set());
    listeners.get(event).add(fn);
    return () => listeners.get(event)?.delete(fn);
  }

  function emit(event, payload) {
    const set = listeners.get(event);
    if (!set) return;
    for (const fn of set) {
      try {
        fn(payload);
      } catch {
        /* ignore */
      }
    }
  }

  const ctx = {
    state,
    buffer,
    paint,
    setMessage,
    settings,
    on,
    addCommandKey(fn) {
      commandKeyHandlers.push(fn);
    },
    addInsertKey(fn) {
      insertKeyHandlers.push(fn);
    },
    addModeKey(mode, fn) {
      if (!modeKeyHandlers.has(mode)) modeKeyHandlers.set(mode, []);
      modeKeyHandlers.get(mode).push(fn);
    },
    addExCommand(fn) {
      exCommandHandlers.push(fn);
    },
    addGutter(fn) {
      gutters.push(fn);
    },
    addLineDecorator(fn) {
      lineDecorators.push(fn);
    },
    addLineHighlighter(fn) {
      lineHighlighters.push(fn);
    },
    addCodeCacheKey(fn) {
      codeCacheKeys.push(fn);
    },
    addStatusSegment(fn) {
      statusSegments.push(fn);
    },
    enterCommandMode() {
      editorApi.enterCommandMode?.();
    },
    enterInputMode(opts) {
      editorApi.enterInputMode?.(opts);
    },
    handlePrefixInput(ch, key, opts) {
      return Boolean(editorApi.handlePrefixInput?.(ch, key, opts));
    },
  };

  const enabled = [];
  for (const ext of allExtensions) {
    const flag = settings.extensions[ext.name];
    if (!isEnabled(flag)) continue;
    try {
      ext.setup(ctx);
      enabled.push(ext.name);
    } catch (err) {
      setMessage(
        `extension ${ext.name}: ${err && err.message ? err.message : err}`,
        'error'
      );
    }
  }

  // Forward buffer changes to host listeners
  buffer.on((ev) => emit('change', ev));

  return {
    settings,
    settingsError,
    enabled,
    emit,
    on,
    runCommandKeys(cmdKey, rawKey) {
      for (const fn of commandKeyHandlers) {
        try {
          const result = fn(cmdKey, rawKey);
          if (result && result.handled) return result;
        } catch {
          /* ignore */
        }
      }
      return null;
    },
    runInsertKeys(ch, key) {
      for (const fn of insertKeyHandlers) {
        try {
          const result = fn(ch, key);
          if (result && result.handled) return result;
        } catch {
          /* ignore */
        }
      }
      return null;
    },
    runModeKey(mode, ch, key) {
      const list = modeKeyHandlers.get(mode);
      if (!list) return false;
      for (const fn of list) {
        try {
          if (fn(ch, key)) return true;
        } catch {
          /* ignore */
        }
      }
      return false;
    },
    async runExCommands(raw, api) {
      for (const fn of exCommandHandlers) {
        try {
          const res = await fn(raw, state, api);
          if (res) return res;
        } catch (err) {
          return {
            ok: false,
            message: err && err.message ? err.message : String(err),
          };
        }
      }
      return null;
    },
    hooks: {
      gutters,
      lineDecorators,
      lineHighlighters,
      codeCacheKeys,
      statusSegments,
    },
  };
}
