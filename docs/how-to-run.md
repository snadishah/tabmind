# How to run TabMind

Everything from a fresh download to a working extension, on macOS, Linux or Windows.

- [Install the tools](#1-install-the-tools)
- [Get and build it](#2-get-and-build-it)
- [Add it to your browser](#3-add-it-to-your-browser)
- [Try the demo](#4-try-the-demo)
- [Use it with your own tabs](#5-use-it-with-your-own-tabs)
- [Change the code](#6-change-the-code)
- [Run the tests](#7-run-the-tests)
- [Update, back up, remove](#8-update-back-up-remove)
- [When something goes wrong](#9-when-something-goes-wrong)

## 1. Install the tools

| Tool | Version | Check it with |
| --- | --- | --- |
| [Node.js](https://nodejs.org) | 26.13 or later, but not 27 | `node -v` |
| pnpm | 12.30.1 | `pnpm -v` |
| Chrome or Edge 120+, or Firefox 142+ | | |

Node does not include pnpm. Install it once:

```bash
npm install -g pnpm@12.30.1
```

npm may print a warning about install scripts. pnpm works without them.

## 2. Get and build it

If you already have the project folder, open a terminal in it and skip the first two commands.

```bash
git clone https://github.com/snadishah/tabmind.git
```

```bash
cd tabmind
```

```bash
pnpm install --frozen-lockfile
```

```bash
pnpm build
```

The first build downloads the 23 MB language model and checks it. Later builds reuse it. You get two folders, about 52 MB each:

- `.output/chrome-mv3` for Chrome and Edge
- `.output/firefox-mv3` for Firefox

## 3. Add it to your browser

`.output` starts with a dot, so file pickers hide it. On a Mac, press **Cmd+Shift+.** in the picker to show hidden folders. On Linux, press **Ctrl+H**.

### Chrome or Edge

1. Open `chrome://extensions` or `edge://extensions`.
2. Turn on **Developer mode**.
3. Choose **Load unpacked** and pick the `.output/chrome-mv3` folder.
4. Pin TabMind from the puzzle-piece menu so its button stays visible.

Edge has not been tested yet. It should run the Chrome build.

### Firefox

1. Open `about:debugging#/runtime/this-firefox`.
2. Choose **Load Temporary Add-on**.
3. Pick `.output/firefox-mv3/manifest.json`.

Firefox removes temporary add-ons when it closes, so repeat this each time. A permanent install needs a copy signed by Mozilla.

## 4. Try the demo

The demo uses 38 made-up tabs. It cannot read or change yours.

1. Press **Alt+Shift+O** (Option+Shift+O on a Mac) to open the organizer, and choose **Try the demo**.
2. Look at the picture at the top. Each small tab is a browser tab, coloured by its task.
3. Fix a group if you like. Drag a link, or use the arrow button at the end of its row.
4. Press **Save 38 tabs**, then **Skip to next morning**. Most of the tabs close.
5. Open the saved workspace on the left. Hollow tabs are the missing ones. Press **Restore missing…**
6. Search for `where was that page about routers converging slowly?`

## 5. Use it with your own tabs

| To do this | Do this |
| --- | --- |
| Save a task | Open the organizer, check the groups, press **Save … tabs**. Your tabs stay open |
| Save and close | **Pause this task…** saves first, then lets you tick which tabs to close |
| Come back to it | Open the workspace and press **Restore missing…** Only missing pages open |
| Find a page | Press `/` and type words, or describe the page |
| Search a page's text later | Open the page, then the toolbar button, then **Save page text** |
| Leave a site out | **Settings**, **Sites never saved** |
| Undo | **Undo** in the message, or Cmd+Z / Ctrl+Z |

Groups are only suggestions. TabMind never moves or closes a tab by itself, and it does not work in private windows.

| Shortcut | Action |
| --- | --- |
| Alt+Shift+S | Open the small window from the toolbar |
| Alt+Shift+O | Open the organizer |
| `/` | Search |
| Shift, then click | Select a range of links |
| Esc | Clear search or close a panel |
| `?` | Show all shortcuts |

Change the first two at `chrome://extensions/shortcuts` or `edge://extensions/shortcuts`. In Firefox, open `about:addons`, then the gear menu, then **Manage Extension Shortcuts**.

## 6. Change the code

Download the model first if you have never run `pnpm build`:

```bash
pnpm model:fetch
```

```bash
pnpm dev
```

This does not open a browser. Load `.output/chrome-mv3-dev` as in step 3 and leave the command running. It rebuilds as you edit. Press **Ctrl+C** to stop it.

For Firefox, use `pnpm dev:firefox` and load `.output/firefox-mv3-dev/manifest.json`.

In this version the demo has a switch at the bottom for worst-case data: long names, no tabs, 1,000 tabs.

| Folder | What is in it |
| --- | --- |
| `src/domain` | Rules for saving, grouping, searching and restoring |
| `src/services`, `src/db` | Jobs that use those rules, and the local database |
| `src/ml` | The language model and its workers |
| `src/organizer`, `src/entrypoints/popup`, `src/ui` | The interface |
| `tests`, `bench` | Tests, and the grouping and search benchmark |

More in [architecture.md](architecture.md) and [DESIGN.md](../DESIGN.md).

## 7. Run the tests

Install the test browser once:

```bash
npx playwright install chromium
```

| Command | What it does |
| --- | --- |
| `pnpm verify` | Everything below except Firefox and the benchmark. About 5 minutes on a MacBook Air M1 |
| `pnpm typecheck` | Checks types |
| `pnpm lint` | Checks code rules |
| `pnpm test` | Unit and component tests |
| `pnpm test:e2e` | Chromium tests. Run `pnpm build` first |
| `pnpm bench` | Rebuilds [benchmark-results.md](benchmark-results.md) |
| `pnpm zip` | Makes archives in `.output` for sharing |

Firefox tests need to know where Firefox is. On a Mac:

```bash
FIREFOX_BIN="/Applications/Firefox.app/Contents/MacOS/firefox" pnpm test:firefox
```

The tests use temporary browser profiles. They never touch your own tabs.

## 8. Update, back up, remove

**Back up:** **Settings**, then **Export all…** Notes and full addresses are left out unless you tick them. **Import** brings the file back.

**Update:** pull the new code, run `pnpm install --frozen-lockfile` and `pnpm build`, then press the reload arrow on TabMind's card in `chrome://extensions`. Your data stays.

**Moving the project folder:** export first. Chrome ties an unpacked extension's data to its folder, so a moved copy starts empty.

**Remove:** removing the extension deletes everything it saved. To keep it installed and clear the data, use **Settings**, **Delete all data…**

## 9. When something goes wrong

| What you see | What to do |
| --- | --- |
| `pnpm: command not found` | Run the install command in step 1, then open a new terminal |
| An error about the Node version | Install Node 26.13 or later in the 26 line |
| The model download fails | Check your connection and run `pnpm model:fetch` again |
| "Manifest file is missing" | Pick the folder that holds `manifest.json`, which is `.output/chrome-mv3` |
| You can't see `.output` | Show hidden folders, as in step 3 |
| A shortcut does nothing | Another extension may use it. Set it on the shortcuts page in step 5 |
| Groups are based on words only | Tick **Use the language model** in Settings. Without the model, TabMind falls back to words |
| Changes don't show | Reload the extension, then reload the organizer page |
| Browser tests can't find the extension | Run `pnpm build` first |

Known limits are in the [release report](release-report.md).
