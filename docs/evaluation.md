# Evaluation

Numbers: [benchmark-results.md](benchmark-results.md). Data: `pages.txt`, `second.txt` and `holdout.txt` in `bench`, with the sessions built from them.

## Method

Synthetic browsing sessions mix several tasks, including sites that serve more than one task. Three methods are compared: same website, shared words, and shared words with sentence meaning (shipped).

- **Adjusted Rand index**: agreement with the intended groups, corrected for chance.
- **Unassigned**: tabs left in Unsorted.
- **Moves**: how many links a person would have to move.
- **Recall@5**: how often the wanted page is among the first five results.

The pages use invented sites. Five general ones, such as Workpad and Codehost, are replaced by the real sites they stand for when the benchmark loads, so the shipped list of general sites is what gets tested.

## How the grouping was improved, including what failed

All of this happened on 24 December 2026.

1. The first version scored 0.49 on the test half, which had already been seen. That half became tuning data.
2. A new set of 24 sessions on 13 new topics was written and its hash recorded before any code changed.
3. **First attempt, rejected.** It removed every site name from the text given to the model. It scored higher on all tuning data, but on the new set it scored 0.27, against 0.36 for the version already published.
4. Why: a one-subject site's name, such as a gardening guide, is often the best clue. Only general sites do harm. That set was now spent and became tuning data ("second").
5. Another set of 24 sessions on 13 further topics was written and frozen ("holdout", SHA-256 `16a89fc7…4833c7`).
6. **Second attempt, shipped.** The rule was fixed beforehand: ship only if it beats the published version on that set.

| On the holdout set | Published before | Shipped now |
| --- | --- | --- |
| Adjusted Rand index | 0.30 | 0.40 |
| Worst session | 0.00 | 0.12 |
| Left in Unsorted | 53% | 34% |
| Links to move, of 25.6 | 11.1 | 8.8 |

The mean gain is 0.10, with a 95% bootstrap interval of 0.05 to 0.16. It was better in 17 of 24 sessions and worse in 7. Settings were not changed after this run.

## What to be careful about

- All pages are invented, by the same author who built the grouping. Real titles are messier, and nobody has yet used this on real work.
- The 24 holdout sessions reuse 88 pages, so they are not fully independent. The true uncertainty is wider than the interval above.
- The holdout set has now been seen. The next change needs a new one.
- "Nothing matched" is common: words alone score close to chance on unseen topics, so without the language model grouping is weak.
- 18 test questions for search is a small sample. One question is worth 0.06. Changing the text given to the model left recall@5 on them at 0.78.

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
