# dsh-costacean v0.1.1 smoke matrix

- Date: 2026-12-12
- Build: local tarball `dsh-costacean-0.1.0.tgz` (v0.1.1 work on `feat/v0.1.1`)
- Harness: `dsh` CLI 0.2.2-rc.5 (`D:/dshq/node_modules/.bin/dsh.cmd`), Chrome via `playwright-core`

## Profiles

| Profile | Shape | Notes |
| --- | --- | --- |
| `web` | base + web-app, no native panel | proves the overlay/legacy-event path |
| `web2` | base + web-app + costacean only | clean install, used for the final matrix |
| `desktop` | Electron-managed | requires the desktop app to be closed; install steps in `dsh-desktop-plugin-install` memory |

## Checklist

| # | Item | web | web2 | desktop |
| --- | --- | --- | --- | --- |
| 1 | Sidebar entry / footer action appears | pass (4 entries incl. legacy plugin) | pass | not run |
| 2 | Whale mounts above the composer | pass | pass | not run |
| 3 | Click opens the pet card; 6 skins, 40 action chips | pass | pass | not run |
| 4 | Skin change repaints the dock (`data-skin`) | pass (`coral`) | pass | not run |
| 5 | Action chip plays in the dock (`data-state`) | pass (`heart`) | pass | not run |
| 6 | Escape closes the card | pass | pass | not run |
| 7 | Footer opens the panel | pass (native panel registered) | pass | not run |
| 7b | Footer button reachable without scrolling | pass (top 358px of 900) | pass | not run |
| 7c | Chip plays in the card preview (`data-preview-state`) | pass (`party`) | pass | not run |
| 8 | Settings 高级 / 清除记录 sections | see note | see note | not run |
| 9 | Malformed URL returns 404 without hanging | pass | pass | not run |

## Notes

- The `web` profile still carries the older `dsh-cost` plugin from v0.1.0, so its
  sidebar shows two DSHC rows. `web2` is the clean profile.
- Item 8: the settings *section* registers (the panel's 设置 tab renders the
  theme page). The 高级 and 清除记录 sections live in the **host Settings →
  成本设置** page, which the smoke script does not navigate to; they are covered
  by `tests/settings.spec.tsx` instead. To verify by hand: 账号菜单 → 设置 →
  成本设置 → 高级 / 清除记录.
- Item 7 on the `web` profile reports `nativePanels: 1` because the base
  profile's web-app declares `sidebar.panellist`; the plugin registers there.
  The overlay path is covered by `tests/client-register.spec.ts`.
- Final run (`web8`): the card opens **above** the pet, capped to the room
  above (391px of 900), with the title and footer pinned and the action list
  scrolling inside. Earlier runs opened it below the composer because pnpm
  served a cached tarball under the same filename; the copy in
  `~/.dsh/profiles/web2/node_modules` was purged and reinstalled before the
  final run.

## Pond (2026-12-14)

| # | Item | Result |
| --- | --- | --- |
| P1 | Pond layer renders on the home only | pass (1 pond, 0 dock pets) |
| P2 | Pet count follows the stored list | pass (1 → 3 after adding) |
| P3 | Long-press drag moves a pet | pass (x 1048 → 407, y 184 → 139) |
| P4 | Position survives a reload | pass (same x/y after reload) |
| P5 | Card shows one preview per pet, `+` adds, `×` removes | pass (3 → 4 → 3) |
| P6 | Double-click a pet opens the card | pass |
| P7 | Tap plays a clip | pass (`data-state="swim"`) |
| P8 | Pets stay inside the conversation column | pass (no pet left of x=100) |

Notes: the card is opened by a **single click** on a pond pet (double-click
plays a clip). The full-panel button still works from the card footer.

| P9 | Default pet sits at the composer's top-right corner, clear of the input | pass (pet bottom 390, composer top 397) |
| P10 | Ctrl+C then Ctrl+V duplicates the pet | pass (1 → 7) |
| P11 | Repeated pastes form a diagonal badge wall | pass (7 distinct positions) |
| P12 | Copy/paste never steals from the composer | pass (unit test) |

## Open items

- Desktop profile smoke run: needs the desktop app fully closed, then
  `pnpm install --dir ~/.dsh/profiles/desktop`, then reopen. Not run in this
  session because the app was left running.
- GitHub repository description still says "5 cuts"; no `gh` CLI or token on
  this machine, so it needs an edit on github.com.
