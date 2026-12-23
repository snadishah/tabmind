# TabMind

You had 38 tabs open for three different things, and tomorrow you need the right twelve back. TabMind saves the task, not just the tabs, and reopens only what is missing.

![38 tabs from three windows sorted into three task folders](docs/images/organizer.png)

It is a browser extension for Chrome, Edge and Firefox. Everything runs on your computer: no account, no server, no paid service.

## Try it in 60 seconds

The demo uses made-up tabs and never touches your own.

1. Build and load the extension (below), then open it and choose **Try the demo**.
2. Look at the picture at the top. Each small tab is one browser tab, in window order, coloured by its task. Correct a group if you like: use the arrow button on a row, or drag it.
3. Press **Save 38 tabs**, then **Skip to next morning**. Most of the demo tabs close.
4. Open the saved workspace. Hollow tabs are the ones that are gone. Press **Restore missing…**
5. Search for `where was that page about routers converging slowly?` The page it finds is titled "Why OSPF convergence takes so long after a link failure".

![The next morning: hollow tabs are missing](docs/images/next-morning.png)

## Install from source

You need Node 26.13 or later in the 26 line, and pnpm 12. Node does not include pnpm: `npm install -g pnpm@12.30.1`. Every step, with fixes for common problems, is in [docs/how-to-run.md](docs/how-to-run.md).

```bash
pnpm install --frozen-lockfile
pnpm build
```

The build downloads the 23 MB language model once and checks its hash. After that nothing needs the network.

- **Chrome or Edge 120+**: open `chrome://extensions` or `edge://extensions`, turn on Developer mode, choose **Load unpacked**, pick `.output/chrome-mv3`. File pickers hide that folder; on a Mac press Cmd+Shift+. to show it.
- **Firefox 142+**: open `about:debugging#/runtime/this-firefox`, choose **Load Temporary Add-on**, pick `.output/firefox-mv3/manifest.json`. Firefox removes temporary add-ons when it closes. A permanent install needs a copy signed by Mozilla.

## How it works

```mermaid
flowchart LR
  T[Open tabs] -->|read, never changed| S[Save]
  S -->|one transaction, read back| DB[(IndexedDB on this device)]
  T --> G[Grouping worker]
  M[Packaged MiniLM model] --> G
  G -->|suggestions only| U[You keep, move or dismiss]
  U --> DB
  DB --> Q[Word + meaning search]
  M --> Q
  DB --> P[Restore plan: what is missing?]
  T --> P
  P --> J[Journal, written before each tab opens]
  J --> N[Missing tabs open once]
```

The choices behind this, and what they cost, are in [docs/architecture.md](docs/architecture.md).

## Does the grouping work?

Partly. Measured on synthetic sessions written for this project. 1.00 would be a perfect match with the intended groups, 0 is chance.

| Method | Sessions used for tuning | Unseen sessions |
| --- | --- | --- |
| Same website | 0.09 to 0.15 | 0.07 |
| Shared words | 0.09 to 0.71 | 0.05 |
| Words and meaning, first version | - | 0.30 |
| Words and meaning, shipped | 0.46 to 0.90 | **0.40** |

The last column is the one to trust. The unseen sessions were written and frozen before this version was finished, and scored once per version. Expect to move about 9 of 26 tabs by hand when topics are varied and titles share few words. Tasks whose titles overlap do much better.

Search by meaning puts the right page in the top five for 78% of test questions, against 6% for word search.

Full tables, misses, a failed attempt and the method: [docs/evaluation.md](docs/evaluation.md).

Reproduce with `pnpm bench`.

## Known failures

- Pages on one task whose titles share no words, such as a fueling guide and a race ballot, are often left apart.
- About a third of tabs stay in Unsorted on unseen sessions. That is on purpose: a weak guess is worse than none.
- Page content that a site only keeps in memory is not saved: form entries, sign-ins, video positions.
- If the browser crashes at the exact moment a redirecting page is being created, one extra tab can open.

More in [docs/release-report.md](docs/release-report.md).

## Privacy

Saved titles, addresses and notes stay in this browser. TabMind makes no network requests of its own, does not ask for your history, and is off in private windows. Page text is read only when you press **Save page text**. See [docs/privacy.md](docs/privacy.md) and [docs/permissions.md](docs/permissions.md).

## Compatibility

| Browser | Status |
| --- | --- |
| Chromium 161 | Full automated suite |
| Firefox 162 | Six automated journeys, plus the toolbar button and shortcuts |
| Edge | Not tested. It should run the Chromium build |

## Contributing

```bash
pnpm dev            # rebuilds as you edit, with a switch for worst-case data in the demo
pnpm typecheck && pnpm lint && pnpm test
pnpm test:e2e       # needs `pnpm build` and `npx playwright install chromium`
pnpm verify         # all of the above
```

Firefox: `FIREFOX_BIN=<path to Firefox> pnpm test:firefox`.

Interface rules are in [DESIGN.md](DESIGN.md). Every control the tests reach is listed in [docs/control-matrix.md](docs/control-matrix.md).

## License

[MIT](LICENSE). Bundled third-party work keeps its own licenses, listed in `public/THIRD_PARTY_NOTICES.txt`.
