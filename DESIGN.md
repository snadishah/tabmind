# TabMind design

The product specification wins over this file. This records how its visual direction was carried out.

## Idea
A filing desk for browser tabs. Tasks are folders, links are the sheets inside, and one element carries the personality: the **tab map**. Every tab is a small file tab, drawn in browser window order and coloured by its task.

- Before sorting, the map is one plain row of sheets. After sorting, the colours show how mixed the windows were.
- On a saved workspace, filled tabs are open now and hollow tabs are missing.
- During a restore the hollow tabs fill as links open.
- It is a picture for the pointer. The rows below give the same facts and actions to keyboards and screen readers.

## Rules
1. Colour means task, and nothing else. Site letters are neutral. Ultramarine is for the main action, focus and selection.
2. One main action per screen.
3. A folder is a tinted pocket with a white sheet inside. A suggested folder says so inside the pocket, with Keep and Dismiss beside the reason. Once kept, that line goes away.
4. The number of columns follows the width: one, two or three. Opening details never changes the number of columns, so the row you clicked stays where it was.
5. Movement only answers an action and shows where something went, 120 to 220 ms each. Sorting is the single staged moment. Reduced motion turns travel off.
6. Every state has words. Colour, fill and position are never the only signal.
7. Numbers use tabular figures. Titles truncate at the end and show in full in details. Counts and dates never truncate.

## Tokens
All in `src/ui/theme.css`. Paper `#FAF9F6`, ink `#21242B`, ultramarine `#344EBA`, eight muted task tints with darker edges, deep blue-gray dark theme. Schibsted Grotesk throughout, 4 px spacing. Radii nest: pocket 12, sheet 7, controls 7.
