# prompt-bar

A Claude Code mod that adds one bar above the prompt box:

- **Rings** for how full the context window is (Context) and how much of the 5-hour (5 uur) and 7-day (7 dagen) usage limits you've used, with the time until each limit resets. Green under 60%, amber from 60%, red from 85%; in the Desktop app a nearly spent limit also turns its figure red and says *bijna op*. In the Desktop app they're drawn as rings. In the terminal they're solid meters (`context ███░░░░░  42%`) that adapt to the window: 8-cell meters from 100 columns, 5-cell from 64, and a compact `ctx ◔  42% · 5u ○   7% · 7d ◑  51% · ● 38m` line below that. Percentages are fixed-width, so the bar never shifts as numbers change. Colours come from your Claude Code theme (light, dark, colour-blind), and with `NO_COLOR` or no colour terminal the meters and figures still read on their own. The limits show `–` until Claude Code has a reading, and stay `–` if you're on an API key rather than a subscription.
- **Prompt cache**: `warm · 38 min` with a ring counting down the hour, or `koud` (cold). The cache ring turns amber in its last 15 minutes and red (*bijna koud*) in its last 5. This uses Claude Code's own cache expiry time (one hour after your last request when the 1-hour cache is in use) and re-reads it every 15 seconds.
- **Master prompt** button: rewrites the draft in your prompt box into a stronger, more ambitious prompt and puts it back in the box for you to read before sending. **Undo** puts your original draft back.

The bar reads Claude Code's own numbers (`$.session.usage()` and the `session.measure` event) and makes no model calls. Only Master prompt (the button or `/master`) calls the model. It first asks your current model with the conversation as context, which the prompt cache serves while it's warm. If there is no conversation yet, it makes a plain call to `opus`.

## Using it

- **Terminal:** type your draft, then click **Master prompt**, or press `ctrl+x tab` to focus the bar and then `m`. `u` is Undo.
- **Desktop app (and VS Code, mobile):** the app draws its own prompt box, which mods can't read, so the bar has a field of its own under the rings. Type your draft there and press the violet **✦ Master prompt** button (or Enter in the field, or its Enter ↵ control). The stronger version lands in your prompt box to read before sending. If the app's box refuses it, it stays in the bar's field, is offered as the prompt box's grey suggestion (Tab to take it) and copied to your clipboard, whichever the app allows.
- **Anywhere:** `/master` followed by your draft, e.g. `/master make a todo app`, does the same.
- If you keep typing while a rewrite runs, the mod leaves your newer draft alone.
- Collapse the bar with `ctrl+x ctrl+a` or its `[-]`.

- **Close and reopen:** the ✕ at the right of the bar closes it to a small **▴ Prompt bar** button just above the prompt box; click it to bring the bar back (in the terminal also `x` and `b` while the bar has focus). What you typed in the bar's field stays.

## Install

At the prompt of a Claude Code terminal session:

```
/plugin install prompt-bar --marketplace emirhanbakar/prompt-bar
```

Or from a shell:

```
claude plugin install prompt-bar --marketplace emirhanbakar/prompt-bar
```

Answer `y` to add the marketplace, then pick the user scope. Installed at the user scope, it also loads in the Desktop app's local Code sessions. In the Desktop app itself, where `/plugin` doesn't run: click + next to the prompt box, then Plugins, Add marketplace with `emirhanbakar/prompt-bar`, then Add plugin.

This repository is private: installing needs a machine signed in to GitHub with access to it (an SSH key, or `gh auth login` then `gh auth setup-git`).

To update later: `claude plugin update prompt-bar`, then `/reload-plugins`.

To run it from a local folder instead, put `{ "env": { "CLAUDE_CODE_PLUGIN_DIRS": "/path/to/prompt-bar" } }` in `~/.claude/settings.json`, or start one session with `claude --plugin-dir /path/to/prompt-bar`.

## Develop

```
claude plugin validate .
claude plugin test .
```

## In the regular Claude chat

Master prompt also works in claude.ai and the Claude app, through your personal preferences or a skill. See `claude-chat/HANDLEIDING.md` (Dutch).
