# Favorite Commands Palette

A separate command palette that lists only the commands you pick.

![Demo](assets/demo.gif)

![Screenshot](assets/screenshot.png)

- **Only your favorites**: the palette shows the commands you chose, not every command in the vault.
- **Aliases**: give a command a shorter or clearer name; search matches the alias, or the command name when no alias is set.
- **Groups and tags**: sort favorites into groups (Editing, Navigation and Capture to start with) and filter the palette by group.
- **Weights**: among equally good search matches, commands with a higher weight come first, then recently used ones.
- **Recently used**: the last three commands you ran appear first.
- **Missing commands**: favorites whose plugin is disabled are hidden or marked as missing, and never deleted automatically.
- Works on desktop and mobile.

## Usage

Commands (Command palette):

- **Open palette**: search and run your favorite commands. ↑↓ select, Enter runs, double-click runs, Esc closes.
- **Add commands to favorites**: check commands in a list, optionally set aliases, then click **Confirm**. Unchecking a favorite removes it after a confirmation.
- **Manage favorites**: open the plugin settings.

Assign a hotkey to **Open palette** in **Settings → Hotkeys** for quick access.

## Settings

- **Show missing commands**: show favorites whose command no longer exists, with a Missing badge.
- **Favorite commands**: for each favorite, edit enabled, alias, group, tags, weight and a note, or remove it.
- **Groups**: add, rename, describe, reorder or delete groups. Deleting a group keeps its favorites.

## Data and privacy

Favorites, groups and recent commands are saved in the plugin's own `data.json` inside your vault's `.obsidian/plugins/favorite-commands-palette/`. The plugin makes no network requests.

## Installation

From Obsidian: **Settings → Community plugins → Browse**, search for "Favorite Commands Palette".

Manual: download `main.js`, `manifest.json` and `styles.css` from the latest release into `<vault>/.obsidian/plugins/favorite-commands-palette/`, then enable the plugin.

## License

[MIT](LICENSE)
