# Evaluation

Numbers: [benchmark-results.md](benchmark-results.md). Data: `bench/pages.txt` and `bench/sessions.json`.

## Method

Synthetic browsing sessions mix several tasks, including sites that serve more than one task. Topic labels and the split into development and test halves were fixed before tuning. Three methods are compared: same website, shared words, and shared words with sentence meaning (shipped).

- **Adjusted Rand index**: agreement with the intended groups, corrected for chance.
- **Unassigned**: tabs left in Unsorted.
- **Moves**: how many links a person would have to move.
- **Recall@5**: how often the wanted page is among the first five results.

## What to be careful about

- All pages are invented. Real titles are messier, and nobody has yet used this on real work.
- The test half is not untouched. Two rules came after it had been seen once: small groups must be close-knit, and a poorly fitting link with no shared word stays unsorted. Calendar words were also dropped after the demo produced a group called "Week". The thresholds were chosen on the development half, but the reasons for adding the rules were not blind.
- Those rules raised the test score a little (0.46 to 0.49) and left many more tabs unsorted (7% to 22%).
- The test score is about half the development score. The settings fit the development sessions better than new ones.
- 18 test questions is a small sample. One question is worth 0.06.

## In the browser

Measured in Playwright's Chromium 161 on a MacBook Air M1 with 8 GB of memory, from a fresh clone while other tests were running. One run each, so treat them as rough. Repeat runs varied by up to about two times.

| What | Result |
| --- | --- |
| Demo page ready | 0.7 s |
| First groups, including loading the model | 3.6 s |
| First meaning search, including indexing | 1.9 s |
| Groups with the processor slowed 6 times | 4.5 s |
| Longest freeze with the processor slowed 6 times | 209 ms |
| Open a workspace with 500 links | 1.0 s |
| Search 500 links | 0.20 s |
| Scroll frame at 500 links, median and p95 | 17 ms, 18 ms |
| First groups in Firefox 162 | 2.7 to 5.8 s |

Model file: 22,972,370 bytes. Runtime: 26.9 MB. Package: 52 MB.
