# Architecture

## Parts

| Part | Where | Job |
| --- | --- | --- |
| Domain | `src/domain` | Pure rules: what can be saved, how tabs group, how search ranks, what a restore must open. No browser calls. |
| Platform | `src/platform` | One adapter over the browser's tab API, and a simulated browser with the same interface for tests and the demo. |
| Storage | `src/db` | Dexie over IndexedDB, plus a lease so two pages can't run the same restore. |
| Services | `src/services` | Save, pause, restore, import and export, page text. Each combines the three above. |
| Model | `src/ml` | Sentence encoder and clustering, each in its own Web Worker. |
| Interface | `src/organizer`, `src/entrypoints/popup`, `src/ui` | React. |
| Background | `src/entrypoints/background.ts` | Opens pages and answers shortcuts. Holds no job state. |

## Choices and their cost

**Long jobs run in the organizer page, not the background worker.** The browser can stop a background worker at any time. The cost is that closing the page stops a restore. The journal makes that safe: each step is written before the tab is created, and the next open page offers to finish.

**Save reads the tabs twice and reads the record back.** Tabs change while we work. The second reading wins, and nothing offers to close a tab until the stored copy matches.

**Restore compares, then opens.** A page counts as open if its address matches, or if we opened it earlier and it has moved since. Running restore twice opens nothing the second time.

**Grouping mixes words and meaning.** Average-link clustering over half word overlap and half sentence similarity. Word overlap alone misses paraphrases. Meaning alone groups by tone. Three steps around it matter as much:

- The name of a general site, such as Google Docs or GitHub, is left out, because it hosts pages about everything. A one-subject site keeps its name. The list is in `src/domain/text.ts` and has to be maintained by hand.
- The similarity that unrelated tabs in the set share is subtracted first, so a word in every title counts for nothing.
- Afterwards each link moves to the group it fits best, or to Unsorted.

Above 600 tabs, each window is grouped separately and groups with the same name are joined.

**Suggestions never move tabs.** Groups are a view over saved links. The browser's own tabs stay where they are.

**The model ships inside the extension.** This makes it work offline and keeps titles on the device. It costs a 52 MB package. The WASM runtime is single-threaded because extension pages can't use shared memory by default.

**Flat scan for search.** Comparing every vector takes about 1 ms at 500 links, so an index would add risk without a benefit.

**Lists draw in full.** 500 links open in about 1 s on an M1. Windowed rows would be faster but break find-in-page and drag targets.

## Interface

The tab picture and the rows show the same facts. The picture is for the pointer. The rows are for keyboards and screen readers as well. Folder columns are placed by `src/organizer/columns.ts`, which keeps a folder in its column while links move, so nothing jumps sideways.

`src/dev` holds worst-case data and its switch. It is removed from release builds by the `__FIXTURES__` flag.
