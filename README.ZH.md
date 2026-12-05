# Seesawim

一个受 Vim 启发的小型终端文本编辑器——尽量去掉「模式来回切」的烦躁感。

**English version:** [README.md](./README.md)

## 背景

我觉得 Vim 的插入 / 普通模式切换在日常编辑里很烦人，但又很想亲身体验一下 Vim 式编辑器到底是怎么回事。Seesawim 是一次个人实验：保留有用的指令语言（`hjkl`、数字重复、`:w`、`:q`），同时改掉进入模式的方式。

主交互不是靠 Esc / `i` 把整个编辑器「翻面」，而是采用 **跷跷板式布局**：

- **上方：** 代码视口（浏览、移动）
- **下方：** 专用输入行（改文字或敲 `:` 命令）

用 `Ctrl+↑` / `Ctrl+↓` 在指令模式和输入模式之间切换。编辑时在下面一行打字，上面的缓冲区会同步更新。

## 环境要求

- Node.js 18+
- 可交互的真实终端（Windows Terminal、macOS Terminal、iTerm 等）

## 安装与启动

```bash
npm install
```

### 全局命令 `ssw`（推荐）

在项目目录执行一次：

```bash
npm run install-global
```

之后任意目录都能用：

```bash
ssw                  # 打开项目自带的 demo.txt
ssw notes.txt        # 打开当前目录下的文件
ssw "D:\path\a.txt"  # 打开绝对路径
```

若提示找不到 `ssw`，确认 Node 的全局目录（`npm config get prefix`）已在 PATH 里。卸载：`npm run uninstall-global`。

> Windows 上若 `npm link` 因 symlink 权限失败，请用上面的 `install-global`（不依赖管理员 / 开发者模式）。

### 仅在本项目内启动

```bash
npm start
npm start -- path/to/file.txt
```

PowerShell 示例（注意 `--` 后有空格）：

```powershell
npm start -- "D:\Seesawim\Demo.txt"
```

不传参数时，默认打开项目根目录的 `demo.txt`。

> **终端提示：** 请在 **Windows Terminal**、系统自带终端等外部终端里运行。Cursor / VS Code 内置终端对全屏 TUI（neo-blessed）支持很差，经常出现画面错乱、按键无响应。若 `Ctrl+↑/↓` 无效，可用备用键：`Ctrl+K` 进指令模式，`Ctrl+J` 进输入模式。
>
> 编辑器使用终端的 **备用屏幕**，并使用 **真实光标**（指令模式隐藏，输入 / Ex 模式停在底部输入行）。`:q` / `:wq` / `:q!` 会恢复进入编辑器之前的终端内容。Windows 上使用 xterm VT 序列（Windows Terminal 与 Windows 10+ 控制台）。

## 模式说明

| 模式 | 如何进入 | 做什么 |
|------|----------|--------|
| **指令（Command）** | `Ctrl+↑` 或 `Ctrl+K` | 底部输入行清空（`红色` 边框）。按键当指令（`hjkl`、数字前缀、`i`、`:`）。真实光标隐藏，上方代码视口高亮当前行与块状光标。 |
| **输入（Insert）** | `Ctrl+↓`、`Ctrl+J` 或 `i` | 底部显示当前行全文（`白色` 边框），真实光标停在该行（输入法跟随），上方视口同步显示镜像光标。在此编辑并同步到上方。`Enter` 在光标处断行（右半段落到下一行）。行首 `Backspace` 与上一行合并。 |
| **Ex** | 指令模式下按 `:` | 在底部（`黄色` 边框）输入 `:w`、`:q` 等，回车执行。 |
| **搜索（Search）** | 指令模式下按 `/` 或 `?` | 在底部（`绿色` 边框，扩展）进行不区分大小写的增量搜索；上方视口实时高亮匹配并预览跳转，`Esc` 退回原位。 |

从输入 / Ex / 搜索回到指令模式可用 `Esc`；在指令模式下按 `Esc` 会取消未完成的数字前缀或键序列（`g`、`d`、`y`），若无未完成序列则清除搜索高亮。`Ctrl+C` 直接退出进程。

## 快捷键（MVP）

### 移动（指令模式）

| 按键 | 作用 |
|------|------|
| `h` / `l` | 左 / 右 |
| `j` / `k` | 下 / 上 |
| `0` / `^` / `$` | 行首 / 首个非空 / 行尾 |
| `gg` / `G` / `N`+`G` | 文件首行 / 末行 / 第 N 行 |
| `N` + 动作 | 重复，例如 `5j` |
| `w` / `b` / `e` | 词前进 / 后退 / 词尾（扩展） |
| `/` / `?` | 向前 / 向后搜索（不区分大小写，扩展） |
| `n` / `N` | 下一个 / 上一个匹配（支持数字次数，扩展） |

### 编辑

| 按键 | 作用 |
|------|------|
| `i` / `a` / `I` / `A` | 当前位置 / 其后 / 首个非空 / 行尾进入输入 |
| `o` / `O` | 下方 / 上方开新行并进入输入 |
| `Ctrl+↓` 或 `Ctrl+J` | 进入输入模式（跷跷板） |
| `Ctrl+↑` 或 `Ctrl+K` | 进入指令模式 |
| `Enter`（输入模式） | 在光标处断行，继续编辑新行 |
| 行首 `Backspace`（输入模式） | 与上一行合并 |
| `Home` / `End` / `Delete`（输入模式） | 行首尾 / 向后删除 |
| `Ctrl+W`（输入模式） | 删除光标前一个词（扩展） |
| `x` / `dd` / `yy` / `p` / `P` | 删字符 / 删行 / 复制行 / 粘贴（扩展） |
| `u`（指令模式） | 撤销（扩展，见 `settings.yaml`） |
| `Ctrl+R`（指令模式） | 重做 |

### Ex 命令

| 命令 | 作用 |
|------|------|
| `:N` | 跳到第 N 行（自动 clamp） |
| `:w` | 保存（状态栏显示 `"路径" NL, NB written`） |
| `:w 文件` | 另存为 |
| `:q` | 退出。有未保存改动时留在编辑器并显示 `E37` |
| `:wq` / `:x` | 保存并退出 |
| `:q!` | 不保存强制退出（恢复进入前的终端） |
| `:wq!` | 写入并退出 |
| `:noh` / `:nohlsearch` | 清除搜索高亮（扩展） |

## 项目结构

```
Seesawim/
  src/
    main.js
    core/                 # 始终启用的核心
      editor.js           # 模式状态机
      buffer.js           # TextBuffer
      cursor.js
      commands.js         # hjkl / i / :
      ex.js               # :w :q :wq :x
      keys.js
      settings.js
      extensions.js       # 扩展宿主
      ui/                 # screen / text / renderer
    extensions/           # 可选功能（settings.yaml 里 1/0）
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

## 扩展（`settings.yaml`）

用 `1`（开）/ `0`（关）切换可选功能：

```yaml
extensions:
  undo: 1              # u / Ctrl+R
  count: 1             # 数字前缀，如 5j
  wordMotion: 1        # w / b / e，输入模式 Ctrl+W
  lineOps: 1           # x / dd / yy / p / P
  search: 1            # / / ? / n / N / :noh
  lineNumbers: 1
  cursorLine: 1        # 当前行标记
  autoClearMessage: 1  # 下一次按键清除状态栏消息
```

文件缺失或缺少某个键时默认全部开启。所有开关设为 `0` 时核心编辑仍可用。

## 现状

MVP，已有撤销/重做、视口渲染与小型扩展系统。尚无可视模式或语法高亮。

## 许可

Copyright 2026 Reynolds.

采用 [Apache License, Version 2.0](./LICENSE) 授权。
