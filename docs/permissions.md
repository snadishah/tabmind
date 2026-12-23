# Permissions

| Permission | Why | When it is used |
| --- | --- | --- |
| `tabs` | Read titles and addresses of open tabs, and open, focus or close the ones you choose | Popup and organizer |
| `storage` | Settings, and passing a search from the popup to the organizer | Always |
| `activeTab` | Read the page you are on after you press **Save page text** in the popup | On your click only |
| `scripting` | Runs the small text reader on that one page | On your click only |
| Any website (optional) | Read text from a page chosen in the organizer | Asked for one site at a time, after an explanation. **Not now** leaves everything working. You can remove access in Settings |

Nothing asks for access to all sites at install. There is no history, bookmarks, cookies, downloads or web request permission.

## Rules in the code

- Private windows: the extension is not allowed to run in them.
- Browser pages, local files, `data:` and `blob:` addresses, extension pages and sign-in return links are never saved.
- Messages to the background are accepted only from TabMind's own pages.
- Content policy: scripts from the package only, no `eval`, connections to the package only. `wasm-unsafe-eval` is needed to start the packaged model runtime. Inline styles are allowed because the dialog library sets them. Inline scripts are not.
