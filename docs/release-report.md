# Release report, version 0.1.0

**Verdict: not ready for a store.** The Chromium and Firefox builds pass every automated check, but three checks below are blocked and no one outside development has used it. It is ready to install from source and try.

## What was run

From a fresh clone on macOS 26.5.2, MacBook Air M1, 8 GB, Node 26.13.1, pnpm 12.30.1:

```
pnpm install --frozen-lockfile
pnpm verify
node tests/firefox/run.mjs
```

| Surface | Browser | Pass | Fail | Blocked |
| --- | --- | --- | --- | --- |
| Rules, services, components | Vitest | 96 | 0 | 0 |
| Organizer and demo (O01 to O14) | Chromium 161 | 14 | 0 | 0 |
| Every way in and out of a control (C01 to C08) | Chromium 161 | 8 | 0 | 0 |
| Popup (P01 to P07) | Chromium 161 | 7 | 0 | 1 |
| Real tabs, crashes, storage failure, upgrade, restart (T01 to T16) | Chromium 161 | 16 | 0 | 1 |
| Model offline, model missing, slow device, 500 links (M01 to M03, L01) | Chromium 161 | 4 | 0 | 0 |
| Accessibility scan, overflow, 200% zoom, light and dark (A01, A02) | Chromium 161 | 2 | 0 | 0 |
| Save, pause, model, popup, page text, shortcuts (F01 to F06) | Firefox 162 | 6 | 0 | 0 |
| Edge | - | 0 | 0 | 1 |

A fresh clone passed everything except C08 and the four grouping tests, which were added later. After the grouping changed, all three suites were run again on a new build in the working copy, with the results above. The first Chromium run then had three failures: two were faults in the tests (a drag that began while the page scrolled, and a count read too early) and one was a speed limit missed under load (1.17 s against 1 s). The test faults were fixed and the next full run passed.

## Blocked, with steps to check by hand

1. **Chromium keyboard shortcuts.** Automation can't press browser-level shortcuts. Load `.output/chrome-mv3`, press Alt+Shift+S for the popup and Alt+Shift+O for the organizer.
2. **Chromium site-access prompt.** Automation can't click the browser's own prompt. In the organizer, open a link's details, choose **Save page text…**, then **Save text**, and answer the prompt both ways. The code after the prompt was tested with access already granted.
3. **Edge.** Not installed on the test machine. Open `edge://extensions`, turn on Developer mode, load `.output/chrome-mv3`, and follow the 60-second demo.

A person using a screen reader has not tested it. Only automated accessibility checks and keyboard tests were done.

## Performance and grouping quality

See [evaluation.md](evaluation.md).

## Known problems

- Pages on one task whose titles share no words are often left apart. On unseen synthetic sessions about 9 of 26 links need moving.
- The list of general sites is kept by hand. A general site missing from it can pull unrelated pages together.
- If the browser crashes while a redirecting page is being created, one extra tab can open.
- Between 821 and 1420 pixels wide with two columns, link details float over the other column until closed.
- Above 600 tabs, windows are grouped separately and joined by name. In the 1,000-tab test, 7 of 8 topics came out as one group each when grouping by meaning.
- Interface text is English only. Right-to-left titles display correctly.

## Worst-case data

The demo was also run with long German and French names, Arabic and Hebrew titles, blank titles, one tab, no tabs, ten windows and 1,000 tabs, at 320, 390, 640, 1280, 1440 and 1920 pixels wide. No page scrolled sideways. What broke and was fixed:

| Severity | What | Value | Fix |
| --- | --- | --- | --- |
| Broken | Page pushed below the fold | Drawer open, then window widened | Drawer closes when the window grows (`src/organizer/App.tsx`) |
| Broken | Escape did not close the drawer | Focus on the menu button | Drawer takes focus and listens for Escape everywhere |
| Broken | Message text ran past its box and under Undo | 60-letter German word | Breaks anywhere, limited height (`src/ui/theme.css`) |
| Broken | Row with no title | Title of only spaces | Falls back to the address (`src/organizer/TabsView.tsx`) |
| Ugly | Group named "Paramètres de", workspace named "44 dans" | French titles with numbers | Small foreign words and leading numbers never name a group (`src/domain/text.ts`, `src/domain/grouping.ts`) |
| Ugly | Folder index squeezed to "Be… 44" | 320 pixels wide | Tabs keep their size and scroll |
| Ugly | 1,000 tabs pushed the list off the first screen | Four windows of 250 | Two windows per row, smaller tiles |
| Ugly | Half-empty page | No tabs, one tab | Full width, with a clear next step |

Run `pnpm dev` and use the switch at the bottom of the demo to see them. It is not in release builds.

## Builds

`.output/chrome-mv3` and `.output/firefox-mv3`, 52 MB each. `pnpm zip` makes archives. Neither is signed. A permanent Firefox install needs Mozilla's signature.
