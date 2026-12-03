# prompt-improver

A Claude Code plugin that adds an **Improve** toggle above the prompt box, next to an animated dithered gradient strip.

While Improve is ON, the next prompt you send does not go to Claude. Haiku rewrites it to be clearer and more specific, keeping your intent and every concrete detail such as names, paths and versions, and the result replaces your draft in the prompt box. You review it, edit it if you like, and press send yourself; that send goes through untouched. The ON or OFF choice is remembered across sessions.

If the app refuses to write into the prompt box, an **Improved prompt** pane opens instead with Send this, Copy and Discard buttons.

## Install

At the prompt of a terminal session:

```
/plugin install prompt-improver --marketplace luinbytes/claude-prompt-improver
```

From a shell:

```bash
claude plugin install prompt-improver --marketplace luinbytes/claude-prompt-improver
```

In the desktop app: click + next to the prompt box, then Plugins, Add marketplace with `luinbytes/claude-prompt-improver`, then Add plugin.

## Notes

* The desktop app only lets plugins see the prompt text at send time, which is why Improve works on send rather than on a button press.
* Each rewrite is one small Haiku call on your Claude usage.

## License

MIT
