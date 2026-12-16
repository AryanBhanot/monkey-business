# Monkey Business

A collection of browser userscripts for [Violentmonkey](https://violentmonkey.github.io/), [Tampermonkey](https://www.tampermonkey.net/), [Greasemonkey](https://www.greasespot.net/) and other compatible userscript managers.

## Scripts

### xkcd.com

| Script | Description | Install |
| :---: | --- | --- |
| <img src="userscripts/xkcd.com/icons/fit-to-screen.png" width="32" alt=""><br>Fit to Screen | Slim header and a comic scaled to fill the window. Press `C` to toggle. | [Install](https://greasyfork.org/en/scripts/601918-xkcd-fit-to-screen) |
| <img src="userscripts/xkcd.com/icons/instant-navigation.png" width="32" alt=""><br>Instant Navigation | Prefetches neighbouring comics and switches between them without a page reload. | [Install](https://greasyfork.org/en/scripts/601920-xkcd-instant-navigation) |
| <img src="userscripts/xkcd.com/icons/keyboard-shortcuts.png" width="32" alt=""><br>Keyboard Shortcuts | Arrows or `A`/`D`, `Home`/`End`, `R` random, `T` alt text, `I` info, `E` Explain xkcd (also an Explain button next to Random), `H` help. | [Install](https://greasyfork.org/en/scripts/601921-xkcd-keyboard-shortcuts) |

### gemini.google.com

| Script | Description | Install |
| :---: | --- | --- |
| <img src="https://www.gstatic.com/lamda/images/gemini_sparkle_4g_512_lt_f94943af3be039176192d.png" width="32" alt=""><br>Default Model | Starts every new chat on your chosen model and thinking level, with a separate default for Task mode. Set it from the gear next to the model picker. | [Install](https://raw.githubusercontent.com/AryanBhanot/monkey-business/main/userscripts/gemini.google.com/gemini-default-model.user.js) |
| <img src="https://www.gstatic.com/lamda/images/gemini_sparkle_4g_512_lt_f94943af3be039176192d.png" width="32" alt=""><br>Faster Load | Makes Gemini finish loading sooner by cutting the time its startup spends waiting for the browser to be idle. | [Install](https://raw.githubusercontent.com/AryanBhanot/monkey-business/main/userscripts/gemini.google.com/gemini-faster-load.user.js) |
| <img src="https://www.gstatic.com/lamda/images/gemini_sparkle_4g_512_lt_f94943af3be039176192d.png" width="32" alt=""><br>Superfast Load | Puts the chat box first at startup: removes trackers, usage logs and promos, and holds background work and the account bar until you can type. Use it instead of Faster Load, not with it. | [Install](https://raw.githubusercontent.com/AryanBhanot/monkey-business/main/userscripts/gemini.google.com/gemini-superfast-load.user.js) |

### play.google.com

| Script | Description | Install |
| :---: | --- | --- |
| <img src="userscripts/play.google.com/icons/play-store-tweaks.png" width="32" alt=""><br>Play Store Tweaks | Extra buttons next to Install (Beta, Copy, APKMirror and more, plus a language/country switcher), all reorderable and hideable. Also foldable, reorderable page sections, foldable reviews, and direct links instead of Google redirects. | [Install](https://raw.githubusercontent.com/AryanBhanot/monkey-business/main/userscripts/play.google.com/play-store-tweaks.user.js) |

The three xkcd scripts are designed to work together but each runs on its own.

## Installing

1. Install a userscript manager in your browser.
2. Click the **Install** link next to the script you want. It opens the script (on [Greasy Fork](https://greasyfork.org/) or as a raw `.user.js` file on GitHub), and your manager offers to install it.
3. Confirm the installation in the manager's prompt.

Scripts include `@updateURL`/`@downloadURL`, so your manager can pick up new versions automatically.

## License

[MIT](LICENSE)
