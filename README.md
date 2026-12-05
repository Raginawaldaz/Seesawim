# Seesawim

A small terminal text editor inspired by Vim — without the usual mode-switching friction.

**Chinese version:** [README.ZH.md](README.ZH.md)

## Background

I find Vim’s insert / normal mode switching annoying in day-to-day editing, but I still wanted to learn how Vim-style editors feel and work. Seesawim is a personal experiment: keep the useful command language (`hjkl`, counts, `:w`, `:q`), and change how modes are entered.

Instead of Esc / `i` as the main “flip the whole editor” gesture, Seesawim uses a **seesaw layout**:

- **Top:** code viewport (browse and navigate)
- **Bottom:** a dedicated input line (edit text or type `:` commands)

`Ctrl+↑` and `Ctrl+↓` tip the seesaw between command mode and insert mode. When you edit, you type in the bottom line; the buffer above stays in sync.

## Requirements

- Node.js 18+
- A real interactive terminal (Windows Terminal, macOS Terminal, iTerm, etc.)

## Install & run

```bash
npm install
```

### Global command `ssw` (recommended)

From the project directory, run once:

```bash
npm run install-global
```

Then use it from any directory:

```bash
ssw                  # open the bundled demo.txt
ssw notes.txt        # open a file in the current directory
ssw "D:\path\a.txt"  # open an absolute path
```

If `ssw` is not found, make sure Node’s global folder (`npm config get prefix`) is on your PATH. Uninstall with: `npm run uninstall-global`.

> On Windows, `npm link` often fails without symlink privileges; `install-global` avoids that (no admin / Developer Mode required).

### Run inside this project only

```bash
npm start
npm start -- path/to/file.txt
```

PowerShell example (keep a space after `--`):

```powershell
npm start -- "D:\Seesawim\Demo.txt"
```

With no argument, Seesawim opens `demo.txt` in the project root.

> **Terminal tip:** Run Seesawim in an external terminal (Windows Terminal, etc.). The Cursor / VS Code integrated terminal often breaks full-screen TUI apps (garbled UI, dead keys). If `Ctrl+↑/↓` is ignored by your terminal, use the fallbacks: `Ctrl+K` for command mode, `Ctrl+J` for insert mode.
>
> The editor uses the terminal's **alternate screen** and the **real cursor** (hidden in command mode, sitting in the input row in insert / ex). `:q` / `:wq` / `:q!` restore your previous terminal contents. On Windows it speaks xterm VT sequences (Windows Terminal and Windows 10+ conhost).

## Modes

| Mode | How to enter | What it does |
|------|----------------|--------------|
| **Command** | `Ctrl+↑` or `Ctrl+K` | Bottom line is empty (`red` frame). Keys are commands (`hjkl`, counts, `i`, `:`). Real cursor is hidden while the code viewport highlights the current line and block cursor. |
| **Insert** | `Ctrl+↓`, `Ctrl+J`, or `i` | Bottom line shows the current buffer line (`white` frame). The real cursor sits in that row (IME follows it), with a matching mirror caret above; changes sync to the viewport. `Enter` splits the line at the caret (right half moves to a new line below). Backspace at column 0 joins with the previous line. |
| **Ex** | `:` in command mode | Type ex commands in the bottom line (`yellow` frame: `:w`, `:q`, …), then `Enter`. |
| **Search** | `/` or `?` in command mode | Incremental case-insensitive search in the bottom line (`green` frame, extension). Highlights matches live and restores origin on `Esc`. |

`Esc` returns to command mode from insert / ex / search, and in command mode clears any pending count or key prefix (`g`, `d`, `y`) or active search highlights. `Ctrl+C` quits the process.

## Keybindings (MVP)

### Navigation (command mode)

| Key | Action |
|-----|--------|
| `h` / `l` | Move left / right |
| `j` / `k` | Move down / up |
| `0` / `^` / `$` | Line start / first non-blank / line end |
| `gg` / `G` / `N`+`G` | First line / last line / line N |
| `N` + motion | Repeat, e.g. `5j` |
| `w` / `b` / `e` | Word forward / back / end (extension) |
| `/` / `?` | Search forward / backward (case-insensitive, extension) |
| `n` / `N` | Next / previous match (`count` supported, extension) |

### Editing

| Key | Action |
|-----|--------|
| `i` / `a` / `I` / `A` | Insert at cursor / after / first non-blank / end |
| `o` / `O` | Open line below / above and insert |
| `Ctrl+↓` or `Ctrl+J` | Insert mode (seesaw) |
| `Ctrl+↑` or `Ctrl+K` | Command mode |
| `Enter` (insert) | Split at caret; continue on the new line below |
| `Backspace` at col 0 (insert) | Join with previous line |
| `Home` / `End` / `Delete` (insert) | Caret / delete forward |
| `Ctrl+W` (insert) | Delete word before caret (extension) |
| `x` / `dd` / `yy` / `p` / `P` | Delete char / delete lines / yank / put (extension) |
| `u` (command) | Undo (extension; see `settings.yaml`) |
| `Ctrl+R` (command) | Redo |

### Ex commands

| Command | Action |
|---------|--------|
| `:N` | Jump to line N (clamped) |
| `:w` | Save (`"path" NL, NB written`) |
| `:w file` | Save as |
| `:q` | Quit. Unsaved changes: stay in the editor and show `E37` |
| `:wq` / `:x` | Save and quit |
| `:q!` | Quit without saving (restores the previous terminal) |
| `:wq!` | Write and quit |
| `:noh` / `:nohlsearch` | Clear search highlights (extension) |

## Project layout

```
Seesawim/
  src/
    main.js
    core/                 # Always-on editor
      editor.js           # Mode state machine
      buffer.js           # TextBuffer
      cursor.js
      commands.js         # hjkl / i / :
      ex.js               # :w :q :wq :x
      keys.js
      settings.js
      extensions.js       # Extension host
      ui/                 # screen / text / renderer
    extensions/           # Optional features (1/0 in settings.yaml)
      undo/
      count/
      wordMotion/
      lineOps/
      search/
      lineNumbers/
      cursorLine/
      autoClearMessage/
  settings.yaml
  demo.txt
  package.json
```

## Extensions (`settings.yaml`)

Toggle optional features with `1` (on) or `0` (off):

```yaml
extensions:
  undo: 1              # u / Ctrl+R
  count: 1             # digit prefixes like 5j
  wordMotion: 1        # w / b / e, insert Ctrl+W
  lineOps: 1           # x / dd / yy / p / P
  search: 1            # / / ? / n / N / :noh
  lineNumbers: 1
  cursorLine: 1        # current-line marker
  autoClearMessage: 1  # clear status message on next key
```

Missing file or keys fall back to all-on. Core editing still works with every flag set to `0`.

## Status

MVP plus undo/redo, viewport rendering, and a small extension system. No visual mode or syntax highlight yet.

## License

Copyright 2026 Reynolds.

Licensed under the [Apache License, Version 2.0](./LICENSE).
