# Changelog

## 2.2.0

Your data is safer, opening a game no longer waits for Steam, and a lot more fits on screen.

### New
- **Notice when a finished game gets new achievements**, inside the app: how many arrived, a button to see them, and it stays until you close it or get the 100% back. If they come from a DLC you do not have, "I do not own this DLC" gives you the 100% back at once.
- **Easier first steps**: the game picker starts with your most played games and says why it is empty when it is. Adding your first games opens *Next platinum*.

### Changed
- **The game sheet opens at once** with what is saved, and asks Steam afterwards. The list updates by itself without losing your place, and waits if you are writing a note or picking tags. If Steam does not answer, it says so and how old the data is.
- **Much more on screen**: 8 full game cards instead of 3 in a 1280×800 window, and 8 achievements instead of 4 in the game sheet. The header is lower and its buttons stay on one row in the smallest window.
- **The solid colour is kept for the main action** of each view. The open section, tabs and toggles use a soft tone.
- Percentages are the same everywhere and rounded down: 100% always means 100%.

### Fixed
- **A data file that cannot be read is never replaced by an empty one.** If it is damaged, the app offers to restore the latest backup.
- Notes, tags, exclusions and DLC changed during a sync are kept.
- One private game no longer stops the whole sync, and games added during a sync are synced right after it.
- Achievements removed by Steam no longer come back later as "new", with repeated celebrations.
- An empty answer from Steam no longer resets a game to 0/0.
- "My data" saves only what you change. It used to send everything, undoing genres or a status that had arrived with the sheet open.
- A sync that failed no longer counts as the last one, and it says how many games could not be updated.
- "Start minimized" works when the window was closed maximized.
- The showcase can be exported with hundreds of platinums.
- HowLongToBeat: lookups that failed are tried again when you ask, or after an hour.
- "Add games" reloads the list when the profile changes, or after 10 minutes.
- The portable ZIP is no longer taken for the installed version when there is an update.
- Glass look: the tags chosen for an achievement stand out again. Classic look: "Play" in the game sheet has its colour back.

### Security
- Electron 44.13.3.

## 2.1.0

A second full review, this time from a completionist's chair: which 100% to go for next, a celebration you cannot miss, and platinums that are numbered, dated and easy to share.

### New
- **Next platinum** (top of the sidebar): suggests which 100% to go for, sorted by *Closest*, *Shortest*, *Easiest* or *A challenge*, and says why (achievements left, hours left on HowLongToBeat, the hardest one still locked, missable ones, whether you are on it). It weighs what is *left*, not the whole game. Games "On hold" are not suggested.
- **Yearly goal with a pace**: where you will end the year at this rate, how many more it takes and in how many days. Also the next milestone (10, 25, 50, 75, 100…).
- **Lost 100%**: games you finished that got new achievements later are marked "Was 100%" until you get them back, on the card, in the sheet and in *Next platinum*. Getting one back is celebrated as such.
- **Numbered platinums**: "Platinum no. 67" and its date on the card, the sheet, the showcase and the list.
- **New celebration**: number, hours, days and rarest achievement; rate the game, place it in the year's tier list and save an image without leaving it.
- **Share one platinum** as a 1200×630 image, from the celebration or the game sheet.
- **Records and milestones** in Statistics: hardest, fastest, longest, most achievements, and which game was your no. 1, 10, 25, 50…
- **How to get it**: each achievement has a button to look it up in Steam guides, YouTube or the web.
- **Hidden achievements on request**: "Show what it asks for (spoiler)", when Steam provides the text.
- **Possibly broken achievements**: a warning when something you still need is held by 0.0% of players.
- **Notices name the achievement** and its rarity, and clicking one opens that game's sheet.

### Changed
- **Each view has its own order**: platinums by date, "Almost 100%" by what is left, "Not completed" by progress. The new order "100% date" is available everywhere.
- **Platinums → List** shows number and completion date instead of columns that were always 100%, and its totals show average hours per platinum.
- **Next target**: missable achievements first; those tagged "bugged", or that nobody has, last. Card and sheet use the same rule.
- Finishing a game clears its status ("In progress", "100% goal", "On hold").
- Empty views say what will appear in them. Proper singulars and plurals.

### Fixed
- **Celebrations were lost** when the last achievement arrived while closing the game or opening its sheet, and closed on their own after 9 seconds even with the window hidden. They now wait until you see them, even after a restart.
- Header controls overlapped in Platinums → List, and in some views on windows around 1280 px.
- The count of missable achievements in "Now playing" disappeared after opening a sheet.
- Any 400 error from Steam mentioning "stats" was read as "this game has no achievements" and wiped its progress on screen.
- The 100% date and "days taken" could come from achievements that do not count or from a later DLC; the showcase's rarest achievement could be one you never got.
- Leaving an achievement out and then back in no longer leaves a false completion date.
- The longest streak broke on the days the clocks change. One huge day no longer flattens the activity heatmap.
- Search ignores accents ("pokemon" finds "Pokémon").
- Recap and Statistics count achievements the same way.
- The showcase image is no longer cut off with very large collections.
- "Last sync: never" after adding your first games.
- Backups from 1.x import the button colour mode as the 2.0 update did.

## 2.0.0

A redesign built on a full review of 1.7: clearer navigation, text that is always readable, a game sheet that saves itself, and faster ways to get around.

### New
- **Command palette** (Ctrl+K, or the ⌘ button in the header): type to open any game's sheet, jump to any view or collection, or run an action (sync, add games, settings sections, backup, grid/list…). Fully keyboard driven.
- **Keyboard shortcuts**: Ctrl+K palette, Ctrl+F or / search, Ctrl+N add games, F5 sync, Ctrl+, settings, Ctrl +/−/0 interface size, ? shortcuts list (also in ⋯ → Keyboard shortcuts).
- **Automatic backups**: a copy of the whole library every day (never with the API key), in a folder you choose (a OneDrive/Dropbox/Syncthing folder keeps a copy off the computer). The newest 10 are kept (3–60). "Back up now" and "Open folder" in Settings → Data & backups. "Import backup" opens that folder. Only files the app wrote are ever deleted.
- **Next target on every card**: the most common achievement still locked (usually the easiest), with its %, on the card itself. Spoiler achievements show as "Hidden achievement".
- **Tier list share formats**: "Save as image" can now export 16:9 (1920×1080) and square (1080×1080) images, scaled to fit, besides the tall image.
- **Interface size** (Settings → Look, 80–150 %), for Steam Deck and small or 4K screens.
- **Reduce transparency** (Settings → Look): solid panels and no background art. It also turns on by itself when the system asks for reduced transparency.

### Changed
- **Navigation, reorganised.** The sidebar now has counts and three clear groups: *Library* (All, Not completed, Almost 100%, Platinums), *My statuses* (In progress, 100% goal, On hold) and *Explore* (Statistics). "Pending" is now "Not completed" and "Possible 100%" is now "100% goal", so they no longer sound like "Almost 100%".
- **Platinums** brings together the 100% games: *List*, *Showcase* and *Tier list* as tabs at the top. "By year" is now the year filter of the list ("All years" or one year). **Statistics** has two tabs: *Overview* and *Recap*. The tab you used last is remembered.
- **Buttons keep your colour.** New default colour mode in Glass, *Game ambience, fixed buttons*: the game's art tints the background, edges, bars and glows, while buttons and the open view keep your colour. "Everything in the game's colours" (1.7) and "Fixed" are still there. Libraries from 1.x move to the new mode; a fixed colour stays fixed.
- **Readable text on every colour.** Text on buttons is now white or near-black, whichever reaches WCAG AA (4.5:1) on that colour: gold, green, cyan and orange now get dark text (white was 1.9–2.8:1). Settings shows the contrast of your colour. Small labels are a bit larger (nothing below 11 px) and lighter grey labels in Glass are brighter (about 7:1).
- **The game sheet saves itself.** "My data" saves a moment after each change ("Saved ✓" next to the tab); there is no Save or Close button any more (✕ or Esc). "Remove from library" moved to the end of "My data", in its own area.
- **Icons drawn for the app** replace emoji in the sidebar, header, cards, menus and sheet, so they look the same on Windows, KDE, GNOME and Steam Deck. Your achievement tags keep their emoji.
- **Settings in sections**: Account & language, Sync & notifications, Look (with a live preview), Tags, Data & backups, About.
- **One header row less**: "Now playing" sits next to the totals, "Last sync" is in the Sync button's tooltip (and shown as a chip only when the last sync is more than 2 hours old), and button texts become icons when the window is narrow.
- **Same numbers everywhere**: Statistics' totals count only achievements that count for 100%, like the library header. A note says how many other unlocks there are (archived, DLC you do not own, left out); they still appear in the activity.
- Cards: the rating box only shows when there is a rating, and all cards in the grid have the same height.
- Activity heatmap with its own gold scale, readable whatever the colour.
- Links (e.g. "Get one here") are link-coloured, not red.

### Accessibility
- Every icon button has a name for screen readers (card actions, achievement tools, sort, view, palette…); the open view is marked as the current page; sheet and settings tabs are real tabs with arrow keys.
- Achievement tools are 34 px (44 px on touch screens such as Steam Deck), as are card buttons; card buttons are always visible with touch.
- Support for the system's high contrast and forced colours modes.

### Fixed
- Under 1100 px the Glass sidebar stayed 246 px wide with its labels hidden: it now collapses to icons.
- Games with many achievements open faster: the tag picker and note editor of each achievement are built only when opened.

### Notes
- Your data is migrated automatically and stays compatible: backups from 2.0 open in 1.x and the other way round.
- Steam's API still gives no way to read the progress of counter achievements (e.g. 640/1000) for a player, so that is not shown yet.

## 1.7.0

### New
- **New "Glass" look**, inspired by the Glass Dusk theme for Steam (Millennium). The window is now smoked glass with a fine grain over the blurred art of the game in view, with edges lit in that game's colour. Buttons and tabs are pills, and numbers use JetBrains Mono.
- **Colours taken from the game.** The app picks two colours from the art of the game in view and uses them for buttons, the open view, progress bars and charts. The game in view is the one whose sheet is open, otherwise the one you are playing, otherwise the last one you opened. Each card also lights up in its own game's colours under the pointer. Colours are worked out once per game and remembered.
- **Tier list** (Explore → Tier list): rank the games you completed at 100% each year in rows S, A, B, C, D and F. Drag the covers to a row, or click one to pick its tier; with the keyboard, S/A/B/C/D/F places the focused cover, Delete sends it back to "Unranked", Shift+arrows reorder it and Enter opens its sheet. Hovering a cover shows its 100% date, hours, difficulty, achievements and rarest achievement. Each year has its own list, chosen at the top, and lists are kept in backups. "Save as image" exports the year's tier list as a PNG to share.
- **Settings → Look**: "Glass" (default) or "Classic" (the look up to 1.6). **Accent colour**: "From the game in view" or "Fixed", which uses the colour picked below; that colour is also used when no game is in view or its art has no colour.

### Notes
- Game art is downloaded only from Steam's own image servers, and only images are accepted.
- JetBrains Mono is included under the SIL Open Font License (`src/assets/OFL-JetBrainsMono.txt`). The look is based on Glass Dusk by Yareli (MIT, `src/assets/LICENSE-GlassDusk.txt`).

## 1.6.0

### New
- **Steam achievement sets.** Games that use Steam's new achievement sets show their achievements grouped by set, in Steam's order, each with its own progress bar and a "Set completed" badge: base-game sets in blue, DLC sets in purple. A filter shows a single set, and the game header shows how many sets are complete.
- **Totals now match Steam:**
  - **Archived achievements** (retired by the developer, such as Team Fortress 2's YouTube ones) no longer count for 100% or for the estimated difficulty. If you have one, it is still shown, marked "Archived".
  - **DLC sets**: untick "I own this DLC" on a DLC set and its achievements stop counting for 100%. Steam does not say which DLC you own, so every DLC set counts until you untick it.
  - **"Do not count for 100%"** (⊘ button on any achievement), for anything else you want to leave out. It works in any game, with or without sets.
  - A line above the list explains what is not being counted, and the "Not counted for 100%" filter lists those achievements.
- **"Hidden" achievements are now called "Spoiler"**, as on Steam.
- **Right-click a game to change its status** (No status, In progress, Possible 100%, On hold), in both the grid and the list view. The menu also opens the game sheet, and works with the keyboard (menu key or Shift+F10, arrows, Enter, Esc). In Spanish, status badges on cards now read in the singular ("Parado" instead of "Parados").

### Notes
- Set data comes from the same source as Steam's own achievements page, needs no API key, and is refreshed together with the achievement list. If Steam does not answer, the app keeps working with a single list.
- A game that reaches 100% only because archived achievements stopped counting is marked as completed without a celebration.

## 1.5.0

### New
- **Linux version** (AppImage and .deb), which also runs on Steam Deck in desktop mode. The AppImage updates itself; the .deb shows a link to each new version. "Start with Windows" becomes "Start with the system" on Linux (autostart entry in `~/.config/autostart`).
- **Custom achievement tags**: create your own tags with a name and an emoji (for example "Date-based" or "Needs guide") from an achievement's tag picker (＋ New) or from ⋯ → Manage tags / Settings. They can be renamed or deleted (deleting removes them from every achievement), show up in the achievement filter, and are included in backups.
- **"Bugged" tag** among the built-in tags. It is only a label: it does not change the estimated difficulty or the progress.
- ⋯ → **Quit Platinum Path** closes the app completely (closing the window keeps it in the tray). Useful on desktops without a tray icon.
- GitHub Actions workflow that builds the Windows and Linux versions.

### Fixed
- Opening the app from a taskbar or Start icon could show the default Electron window instead of Platinum Path. The development build shared the app's Windows ID, so a pin created while testing pointed to the bare Electron executable. The development build now uses its own ID. If you still have an old pinned icon, unpin it and pin the app again.
- The setup assistant no longer says the API key is encrypted when the system cannot encrypt it (Linux without a keyring).

## 1.4.0

### New
- **Recap**: a month or year summary (achievements unlocked, games completed, active days, best streak, best day/month, where you made most progress and your rarest achievements), compared with the previous period. Save it as an image to share.
- **Setup assistant**: three guided steps on first run (Steam Web API key → Steam profile → check that the key works and that game details are public, with a direct link to Steam's privacy settings). Language can be picked on the first screen. Also available from the ⋯ menu.

### Fixed
- Missing achievement icons: Steam still reports icons on its old image server, which no longer has the ones for recent games. Icons now use Steam's current server, with several fallbacks, and missing ones are downloaded again on the next refresh. Locked achievements of games without a gray icon now show the color icon grayed out instead of a blank square.
- Achievement and 100% notifications were often missing while playing: the "now playing" refresh recorded new achievements without notifying, so the regular sync no longer saw them as new. Notifications are now sent by every refresh.
- Two refreshes of the same game at the same time (now playing + automatic sync) could record the same unlock twice in the history. Only one refresh per game runs at a time.
- Saving a game sheet locked its genres even if they were not touched, so games saved before the store details arrived never got genres.
- Closing a game sheet (Esc, ✕ or Close) discarded unsaved changes in "My data" without asking.
- The showcase image now shows your Steam name, and covers that fail to load fall back to the new Steam image address or to the game name instead of a blank box.
- The library is no longer rebuilt every minute and after every sync when nothing changed (less flicker and smoother with large libraries).
- Estimated difficulty: a single isolated, extremely rare achievement (often bugged) lowers the estimate one step instead of pushing the game to 10/10.

## 1.3.0

### New (second round)
- New layout with a sidebar (library sections, collections, showcase, statistics).
- Game sheet redesigned: large header with progress ring, hours, difficulty and time to 100%; tabs for Achievements and My data.
- Now playing: detects the game you are playing, shows its pending/missable achievements and refreshes it while you play.
- Platinum showcase: all your 100% games with date, hours, days taken and rarest achievement; export as PNG image.
- Achievement tags: missable, online, co-op, grindy, hard (with filters).
- Personal collections (e.g. "Steam Deck") with sidebar entries and filter.
- Ignore games in "Add games" so they no longer show up.
- System tray: keeps syncing and notifying after closing the window; optional start with Windows.
- HowLongToBeat time to 100% (unofficial, best effort) plus manual override; "time left" on cards and list.
- Compact list view with sortable columns.
- 100% celebration with confetti.
- Statistics: 100% games per month (click a month to see them); rarest achievements show one per game.

### Fixed
- Black covers: recent games use new hashed image URLs on Steam. The app now asks the store for the real URL, tries the new CDN path and shows the game name if there is no image.
- Re-adding a game that was already in the library no longer wipes its notes, manual hours and genres.
- Genres set by hand are never overwritten again (the editor used to overwrite them for games named "App 12345").
- Games named "App 12345" now get their real name and cover.
- The achievement change history is recorded (it was always empty).
- Automatic sync now refreshes the screen when it finishes.
- Removing a game also removes its achievements and cached icons, and asks for confirmation.
- Importing a backup validates the file, asks for confirmation and saves an automatic copy of the current library first.
- Changing the language and then pressing "Cancel" no longer saves the language.
- Sort listener registered twice, missing filter styles, undeclared `selectAllOwned`.

### Performance / Steam API
- One player-achievements call per game instead of two; schema cached 7 days, global % cached 3 days.
- Automatic sync only refreshes games that were played recently, changed playtime, are "In progress" or are older than 24 h.
- Minimum automatic sync interval is now 15 min (default 30). Old values of 1–5 min are migrated.
- Manual and automatic sync can no longer overlap.
- Store requests are throttled (no more HTTP 429 when adding many games). The 30-game limit when adding is gone.
- Data is written once per batch with atomic writes, and achievements live in their own file.
- Clear error messages for invalid API key, private profile, rate limiting and network errors.

### Security
- API key encrypted with Windows (Electron `safeStorage`) and never included in backups.
- Content-Security-Policy, sandboxed renderer, no inline handlers, all network calls in the main process.
- Single-instance lock so two windows cannot corrupt the data files.

### New
- Estimated 100% difficulty from global achievement rarity.
- Achievement list: easiest/rarest first, search, "next target", missable flag and personal note per achievement.
- Alert when Steam adds achievements to a game you had at 100%.
- "Almost 100%" tab (≥ 80 % or ≤ 3 achievements left).
- Statistics window: heatmap, achievements per month, 100% per year, streaks, rarest achievements.
- Yearly 100% goal; personal priority order with drag & drop.
- Desktop notifications.
- Play / Store / Steam achievements / Guides buttons; progress bar and click-anywhere on cards.
- Add-games window: "only games with achievements", "hide already added", playtime shown.
- Steam profile can be a SteamID64, a profile URL or a custom name.
- Separate language for achievement names; app language defaults to the system language.
- Window size and position are remembered; view (tab, sort, filters) is remembered.
- Update check: installer builds update automatically from GitHub Releases, ZIP builds show a link.

### Project
- Electron 44, no `electron-store` / `node-fetch`; renderer split into modules; key-based i18n.
- Unit tests (`npm test`) and a simulated Steam API for local testing.
- Installer (NSIS) + portable ZIP targets; `.gitignore`.
