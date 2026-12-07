const { Modal, Notice, Plugin, PluginSettingTab, Setting } = require("obsidian");

// ---------------------------------------------------------------------------
// Destructive action confirmation
// ---------------------------------------------------------------------------

function createConfirmDestructive(ModalClass) {
  return function confirmDestructive(app, options) {
    const {
      title,
      detail,
      confirmText = "Confirm",
      cancelText = "Cancel",
      items = null,
      maxItems = 12
    } = options || {};

    return new Promise((resolve) => {
      let settled = false;
      const finish = (value) => {
        if (settled) return;
        settled = true;
        resolve(value);
      };

      const modal = new ModalClass(app);
      modal.onOpen = () => {
        const { contentEl, titleEl } = modal;
        titleEl.setText(title || "Confirm");
        contentEl.empty();

        if (detail) {
          contentEl.createEl("p", { text: detail });
        }

        if (Array.isArray(items) && items.length > 0) {
          const shown = items.slice(0, maxItems);
          const list = contentEl.createEl("ul");
          for (const item of shown) {
            list.createEl("li", { text: String(item) });
          }
          if (items.length > shown.length) {
            contentEl.createEl("p", {
              text: `…and ${items.length - shown.length} more (${items.length} in total)`
            });
          }
        }

        const buttons = contentEl.createDiv({ cls: "modal-button-container" });
        const cancelBtn = buttons.createEl("button", { text: cancelText });
        cancelBtn.addEventListener("click", () => {
          finish(false);
          modal.close();
        });

        const confirmBtn = buttons.createEl("button", { text: confirmText });
        confirmBtn.classList.add("mod-warning");
        confirmBtn.addEventListener("click", () => {
          finish(true);
          modal.close();
        });

        // Focus Cancel by default so Enter never triggers a destructive action.
        window.setTimeout(() => cancelBtn.focus(), 0);
      };
      modal.onClose = () => {
        modal.contentEl.empty();
        finish(false);
      };
      modal.open();
    });
  };
}

const confirmDestructive = createConfirmDestructive(Modal);

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------

const RECENT_COMMAND_LIMIT = 3;

const DEFAULT_SETTINGS = {
  favoriteCommands: {},
  recentCommandIds: [],
  lastPaletteGroupFilter: null,
  groups: {
    editing: {
      name: "Editing",
      description: "Text editing commands",
      order: 10
    },
    navigation: {
      name: "Navigation",
      description: "Navigation and workspace commands",
      order: 20
    },
    capture: {
      name: "Capture",
      description: "Capture and quick input commands",
      order: 30
    }
  },
  showMissingCommands: true
};

function mergeSettings(data) {
  if (!data) {
    return JSON.parse(JSON.stringify(DEFAULT_SETTINGS));
  }

  return {
    favoriteCommands: data.favoriteCommands ?? {},
    recentCommandIds: Array.isArray(data.recentCommandIds)
      ? data.recentCommandIds.filter((id) => typeof id === "string")
      : DEFAULT_SETTINGS.recentCommandIds,
    lastPaletteGroupFilter:
      data.lastPaletteGroupFilter === null ||
      typeof data.lastPaletteGroupFilter === "string"
        ? data.lastPaletteGroupFilter
        : DEFAULT_SETTINGS.lastPaletteGroupFilter,
    groups: data.groups ? { ...data.groups } : JSON.parse(JSON.stringify(DEFAULT_SETTINGS.groups)),
    showMissingCommands:
      typeof data.showMissingCommands === "boolean"
        ? data.showMissingCommands
        : DEFAULT_SETTINGS.showMissingCommands
  };
}

function getItemPrimaryName(item) {
  return item.config.alias?.trim() || item.displayName;
}

function comparePrimaryNames(a, b) {
  return getItemPrimaryName(a).localeCompare(getItemPrimaryName(b), undefined, {
    sensitivity: "base"
  });
}

function getFavoritePrimaryName(app, config) {
  return config.alias?.trim() || getCommandDisplayName(app, config.id);
}

/** @param {string[]} sortedIds */
function partitionRecentItems(items, sortedIds) {
  if (!sortedIds?.length || items.length === 0) {
    return { recent: [], rest: items };
  }

  const byId = new Map(items.map((item) => [item.config.id, item]));
  const recent = [];
  const recentIds = new Set();

  for (const id of sortedIds) {
    const item = byId.get(id);
    if (item) {
      recent.push(item);
      recentIds.add(id);
    }
    if (recent.length >= RECENT_COMMAND_LIMIT) {
      break;
    }
  }

  const rest = items.filter((item) => !recentIds.has(item.config.id));
  return { recent, rest };
}

function recordRecentCommand(settings, commandId) {
  const prev = settings.recentCommandIds ?? [];
  const next = [
    commandId,
    ...prev.filter((id) => id !== commandId)
  ].slice(0, RECENT_COMMAND_LIMIT);
  settings.recentCommandIds = next;
  return prev.join("|") !== next.join("|");
}

function pruneRecentCommandIds(settings) {
  const valid = new Set(Object.keys(settings.favoriteCommands));
  const prev = settings.recentCommandIds ?? [];
  const next = prev.filter((id) => valid.has(id));
  settings.recentCommandIds = next;
  return prev.join("|") !== next.join("|");
}

// ---------------------------------------------------------------------------
// Command registry
// ---------------------------------------------------------------------------

function getCommandsRegistry(app) {
  return app.commands;
}

function getSettingManager(app) {
  return app.setting;
}

function getCommandById(app, commandId) {
  const cmd = getCommandsRegistry(app).commands[commandId];
  return cmd ?? null;
}

function getCommandDisplayName(app, commandId) {
  const cmd = getCommandById(app, commandId);
  return cmd?.name ?? commandId;
}

function getAllCommands(app) {
  return Object.values(getCommandsRegistry(app).commands).sort((a, b) =>
    a.name.localeCompare(b.name)
  );
}

function commandExists(app, commandId) {
  return commandId in getCommandsRegistry(app).commands;
}

function getCommandPluginId(commandId) {
  const colon = commandId.indexOf(":");
  return colon === -1 ? null : commandId.slice(0, colon);
}

const CORE_COMMAND_PLUGIN_IDS = new Set([
  "app",
  "editor",
  "workspace",
  "file",
  "markdown",
  "graph",
  "switcher",
  "command-palette",
  "bookmarks",
  "daily-notes",
  "templates",
  "slash-command",
  "canvas",
  "bases",
  "properties"
]);

function isCorePluginId(app, pluginId) {
  const internal = app.internalPlugins;
  if (!internal) return false;
  if (typeof internal.getPluginById === "function" && internal.getPluginById(pluginId)) {
    return true;
  }
  return Boolean(internal.plugins && Object.prototype.hasOwnProperty.call(internal.plugins, pluginId));
}

function getPluginDisplayName(app, commandId) {
  const pluginId = getCommandPluginId(commandId);
  if (!pluginId) {
    return "Obsidian";
  }

  const manifest = app.plugins?.manifests?.[pluginId];
  if (manifest?.name) {
    return manifest.name;
  }

  // Core plugins (File explorer, Daily notes, ...) ship with Obsidian, so label
  // them like the other built-in commands instead of showing a raw plugin id.
  if (
    CORE_COMMAND_PLUGIN_IDS.has(pluginId) ||
    pluginId.startsWith("obsidian") ||
    isCorePluginId(app, pluginId)
  ) {
    return "Obsidian";
  }

  return pluginId;
}

// ---------------------------------------------------------------------------
// Search
// ---------------------------------------------------------------------------

const EXACT_MATCH_SCORE = 1000;
const PREFIX_MATCH_SCORE = 500;
const WORD_PREFIX_MATCH_SCORE = 300;
const SUBSTRING_MATCH_SCORE = 200;
const FUZZY_MATCH_BASE = 100;

function normalizeQuery(query) {
  return query.trim().toLowerCase();
}

function fuzzyMatch(text, query) {
  if (!query) return 1;
  const lower = text.toLowerCase();
  if (lower === query) return EXACT_MATCH_SCORE;
  if (lower.startsWith(query)) return PREFIX_MATCH_SCORE;
  // A word inside the name starts with the query ("note" in "Today's note").
  if (/[\s\-_/:.(]/.test(lower) && lower.split(/[\s\-_/:.(]+/).some((word) => word.startsWith(query))) {
    return WORD_PREFIX_MATCH_SCORE;
  }
  if (lower.includes(query)) return SUBSTRING_MATCH_SCORE;

  let score = 0;
  let queryIndex = 0;
  for (let i = 0; i < lower.length && queryIndex < query.length; i++) {
    if (lower[i] === query[queryIndex]) {
      score += 10 - Math.min(i, 9);
      queryIndex++;
    }
  }
  if (queryIndex < query.length) return 0;
  // Keep fuzzy matches below the substring tier however long the query is.
  return FUZZY_MATCH_BASE + Math.min(score, SUBSTRING_MATCH_SCORE - FUZZY_MATCH_BASE - 1);
}

function buildSearchText(item, settings) {
  const parts = [
    item.displayName,
    item.pluginName,
    item.config.id,
    item.config.alias ?? "",
    item.config.group ?? "",
    ...(item.config.tags ?? [])
  ];
  if (item.config.group) {
    const group = settings.groups[item.config.group];
    if (group?.name) parts.push(group.name);
  }
  return parts.join(" ");
}

function buildFavoriteItems(app, settings, options) {
  const includeDisabled = options?.includeDisabled ?? false;
  const includeMissing = options?.includeMissing ?? settings.showMissingCommands;

  return Object.values(settings.favoriteCommands)
    .filter((config) => {
      if (!includeDisabled && !config.enabled) return false;
      const exists = commandExists(app, config.id);
      if (!exists && !includeMissing) return false;
      return true;
    })
    .map((config) => ({
      config,
      displayName: getCommandDisplayName(app, config.id),
      pluginName: getPluginDisplayName(app, config.id),
      exists: commandExists(app, config.id)
    }));
}

/** Favorites that buildFavoriteItems drops because their command is unavailable (shown as a hint in the palette; settings are not changed). */
function getHiddenMissingFavorites(app, settings, options) {
  const includeMissing = options?.includeMissing ?? settings.showMissingCommands;
  if (includeMissing) return [];

  return Object.values(settings.favoriteCommands).filter(
    (config) => !commandExists(app, config.id)
  );
}

function searchFavoriteCommands(items, query, settings, groupFilter) {
  const normalizedQuery = normalizeQuery(query);

  let filtered = items;
  if (groupFilter) {
    filtered = filtered.filter((item) => item.config.group === groupFilter);
  }

  if (!normalizedQuery) {
    return filtered.sort(comparePrimaryNames);
  }

  const recentIds = settings.recentCommandIds ?? [];
  const recentRank = (item) => {
    const index = recentIds.indexOf(item.config.id);
    return index === -1 ? Number.POSITIVE_INFINITY : index;
  };

  const scored = [];
  for (const item of filtered) {
    const alias = item.config.alias?.trim() ?? "";
    // Favorites without an alias fall back to the command name; otherwise they would vanish as soon as you type a query.
    const primary = alias || item.displayName || item.config.id || "";
    const searchScore = fuzzyMatch(primary, normalizedQuery);
    if (searchScore > 0) {
      scored.push({ ...item, searchScore });
    }
  }

  return scored.sort((a, b) => compareSearchResults(a, b, recentRank));
}

/**
 * Ranking: the kind of match comes first (exact, prefix, word, substring,
 * fuzzy); among equally good matches a higher weight wins, then the more
 * recently used command, then the closer fuzzy match, then the name.
 */
function compareSearchResults(a, b, recentRank) {
  const byTier = getMatchTier(b.searchScore) - getMatchTier(a.searchScore);
  if (byTier !== 0) return byTier;

  const byWeight = (b.config.weight ?? 0) - (a.config.weight ?? 0);
  if (byWeight !== 0) return byWeight;

  const rankA = recentRank(a);
  const rankB = recentRank(b);
  if (rankA !== rankB) return rankA < rankB ? -1 : 1;

  const byScore = b.searchScore - a.searchScore;
  return byScore !== 0 ? byScore : comparePrimaryNames(a, b);
}

function getMatchTier(score) {
  if (score >= EXACT_MATCH_SCORE) return 5;
  if (score >= PREFIX_MATCH_SCORE) return 4;
  if (score >= WORD_PREFIX_MATCH_SCORE) return 3;
  if (score >= SUBSTRING_MATCH_SCORE) return 2;
  if (score >= FUZZY_MATCH_BASE) return 1;
  return 0;
}

function getActiveGroups(settings, items) {
  const groupIds = new Set();
  for (const item of items) {
    if (item.config.group) groupIds.add(item.config.group);
  }

  return Array.from(groupIds)
    .map((id) => {
      const group = settings.groups[id];
      return {
        id,
        name: group?.name ?? id,
        order: group?.order ?? 999
      };
    })
    .sort((a, b) => a.order - b.order);
}

function parseTagsInput(input) {
  return input
    .split(",")
    .map((t) => t.trim())
    .filter(Boolean);
}

function formatTags(tags) {
  return (tags ?? []).join(", ");
}

// ---------------------------------------------------------------------------
// Utilities
// ---------------------------------------------------------------------------

const TEXT_INPUT_DEBOUNCE_MS = 400;

/**
 * TextComponent.onChange fires on every keystroke, so saving directly would write
 * the file once per character. Debounce to 400 ms and flush on blur (drop the commit
 * when the input is no longer in the DOM, so a re-render cannot overwrite saved
 * settings with an empty value).
 */
function onDebouncedTextChange(textComponent, handler, delay = TEXT_INPUT_DEBOUNCE_MS) {
  let timer = null;

  const isLive = () => Boolean(textComponent.inputEl?.isConnected);

  const flush = () => {
    if (timer === null) return;
    window.clearTimeout(timer);
    timer = null;
    if (!isLive()) return;
    void handler(textComponent.getValue());
  };

  textComponent.onChange(() => {
    if (timer !== null) window.clearTimeout(timer);
    timer = window.setTimeout(() => {
      timer = null;
      if (!isLive()) return;
      void handler(textComponent.getValue());
    }, delay);
  });
  textComponent.inputEl?.addEventListener("blur", flush);

  return textComponent;
}

function openPluginSettings(app, pluginId) {
  const setting = getSettingManager(app);
  setting.open();
  setting.openTabById(pluginId);
}

// ---------------------------------------------------------------------------
// Modals
// ---------------------------------------------------------------------------

class AddCommandModal extends Modal {
  constructor(app, plugin, onApplied) {
    super(app);
    this.plugin = plugin;
    this.onApplied = onApplied;
    this.allItems = getAllCommands(app).map((cmd) => ({
      id: cmd.id,
      name: cmd.name
    }));
    this.selectedIds = new Set(Object.keys(plugin.settings.favoriteCommands));
    this.draftAliases = new Map();
    for (const [id, config] of Object.entries(plugin.settings.favoriteCommands)) {
      if (config.alias) {
        this.draftAliases.set(id, config.alias);
      }
    }
    this.query = "";
    this.filteredItems = [];
    this.showEnabledOnly = false;
  }

  onOpen() {
    const { contentEl } = this;
    contentEl.empty();
    contentEl.addClass("fcp-modal", "fcp-add-modal");

    contentEl.createEl("h2", { text: "Select favorite commands" });
    contentEl.createDiv({
      cls: "fcp-add-modal-desc",
      text: "Check the commands to keep as favorites and optionally set an alias, then click Confirm to apply. Unchecking removes a favorite; removals ask for confirmation first."
    });

    this.searchInput = contentEl.createEl("input", {
      type: "text",
      cls: "fcp-search-input",
      attr: { placeholder: "Search commands..." }
    });

    this.filterBarEl = contentEl.createDiv({ cls: "fcp-add-modal-filters" });
    this.renderFilterBar();

    this.statusEl = contentEl.createDiv({ cls: "fcp-add-modal-status" });
    this.listEl = contentEl.createDiv({
      cls: "fcp-command-list fcp-add-modal-list"
    });

    const footer = contentEl.createDiv({ cls: "fcp-add-modal-footer" });
    const cancelBtn = footer.createEl("button", { text: "Cancel" });
    cancelBtn.addClass("mod-warning");
    cancelBtn.addEventListener("click", () => this.close());

    this.confirmBtn = footer.createEl("button", { text: "Confirm" });
    this.confirmBtn.addClass("mod-cta");
    this.confirmBtn.addEventListener("click", () => void this.applySelection());

    this.searchInput.addEventListener("input", () => {
      this.query = this.searchInput.value;
      this.renderList();
    });

    this.searchInput.addEventListener("keydown", (evt) => {
      if (evt.key === "Escape") {
        evt.preventDefault();
        this.close();
      }
    });

    this.renderList();
    setTimeout(() => this.searchInput.focus(), 10);
  }

  onClose() {
    this.contentEl.empty();
  }

  renderFilterBar() {
    this.filterBarEl.empty();
    this.filterBarEl.createSpan({
      text: "View: ",
      cls: "fcp-filter-label"
    });

    const allBtn = this.filterBarEl.createEl("button", {
      text: "All commands",
      cls: `fcp-group-badge${!this.showEnabledOnly ? " is-active" : ""}`
    });
    allBtn.addEventListener("click", () => {
      if (this.showEnabledOnly) {
        this.showEnabledOnly = false;
        this.renderFilterBar();
        this.renderList();
      }
    });

    const enabledBtn = this.filterBarEl.createEl("button", {
      text: "Enabled favorites",
      cls: `fcp-group-badge${this.showEnabledOnly ? " is-active" : ""}`
    });
    enabledBtn.addEventListener("click", () => {
      if (!this.showEnabledOnly) {
        this.showEnabledOnly = true;
        this.renderFilterBar();
        this.renderList();
      }
    });
  }

  isEnabledFavorite(commandId) {
    return this.plugin.settings.favoriteCommands[commandId]?.enabled === true;
  }

  /** Confirm applies the whole selection, removals included, so compute what will be added and removed for the button label and the confirmation dialog. */
  getPendingChanges() {
    const current = this.plugin.settings.favoriteCommands;
    const added = [];
    const removed = [];

    for (const id of this.selectedIds) {
      if (!current[id]) added.push(id);
    }
    for (const id of Object.keys(current)) {
      if (!this.selectedIds.has(id)) removed.push(id);
    }

    return { added, removed };
  }

  getConfirmButtonText() {
    const { added, removed } = this.getPendingChanges();
    if (added.length === 0 && removed.length === 0) {
      return `Confirm (${this.selectedIds.size})`;
    }

    const parts = [];
    if (added.length > 0) parts.push(`${added.length} to add`);
    if (removed.length > 0) parts.push(`${removed.length} to remove`);
    return `Confirm: ${parts.join(" / ")}`;
  }

  filterItems() {
    let items = this.allItems;

    if (this.showEnabledOnly) {
      items = items.filter((cmd) => this.isEnabledFavorite(cmd.id));
    }

    const q = this.query.trim().toLowerCase();
    if (!q) return items;
    return items.filter((cmd) => {
      const alias =
        this.draftAliases.get(cmd.id) ??
        this.plugin.settings.favoriteCommands[cmd.id]?.alias ??
        "";
      return (
        cmd.name.toLowerCase().includes(q) ||
        cmd.id.toLowerCase().includes(q) ||
        alias.toLowerCase().includes(q) ||
        getPluginDisplayName(this.app, cmd.id).toLowerCase().includes(q)
      );
    });
  }

  renderList() {
    this.filteredItems = this.filterItems();
    this.listEl.empty();

    const selectedCount = this.selectedIds.size;
    const viewLabel = this.showEnabledOnly ? "enabled favorites" : "all commands";
    this.statusEl.setText(
      `${selectedCount} selected · ${viewLabel} · showing ${Math.min(this.filteredItems.length, 300)} of ${this.filteredItems.length} matches`
    );
    this.confirmBtn.setText(this.getConfirmButtonText());

    if (this.filteredItems.length === 0) {
      this.listEl.createDiv({
        text: this.showEnabledOnly
          ? "No enabled favorite commands found."
          : "No commands found.",
        cls: "fcp-empty-state"
      });
      return;
    }

    const slice = this.filteredItems.slice(0, 300);
    for (const cmd of slice) {
      this.renderRow(cmd);
    }

    if (this.filteredItems.length > 300) {
      this.listEl.createDiv({
        text: `Showing first 300 of ${this.filteredItems.length}. Refine search to narrow results.`,
        cls: "fcp-list-hint"
      });
    }
  }

  renderRow(cmd) {
    const isSelected = this.selectedIds.has(cmd.id);
    const row = this.listEl.createDiv({
      cls: `fcp-command-item fcp-add-modal-item${isSelected ? " is-checked" : ""}`
    });

    const checkbox = row.createEl("input", {
      type: "checkbox",
      cls: "fcp-add-modal-checkbox"
    });
    checkbox.checked = isSelected;

    const body = row.createDiv({ cls: "fcp-add-modal-item-body" });
    const titleRow = body.createDiv({ cls: "fcp-item-title-row" });
    titleRow.createSpan({ text: cmd.name, cls: "fcp-item-title" });

    const fav = this.plugin.settings.favoriteCommands[cmd.id];
    if (fav && !fav.enabled) {
      titleRow.createSpan({ text: "Disabled", cls: "fcp-tag-badge" });
    }

    body.createDiv({
      text: getPluginDisplayName(this.app, cmd.id),
      cls: "fcp-item-subtitle"
    });
    body.createDiv({ text: cmd.id, cls: "fcp-item-id" });

    const aliasInput = body.createEl("input", {
      type: "text",
      cls: "fcp-add-modal-alias",
      attr: { placeholder: "Alias (optional)" }
    });
    aliasInput.value =
      this.draftAliases.get(cmd.id) ??
      this.plugin.settings.favoriteCommands[cmd.id]?.alias ??
      "";
    aliasInput.addEventListener("click", (evt) => evt.stopPropagation());
    aliasInput.addEventListener("keydown", (evt) => evt.stopPropagation());
    aliasInput.addEventListener("input", () => {
      const value = aliasInput.value;
      if (value.trim()) {
        this.draftAliases.set(cmd.id, value);
      } else {
        this.draftAliases.delete(cmd.id);
      }
    });

    const toggle = (evt) => {
      evt?.preventDefault();
      this.toggleSelection(cmd.id);
      checkbox.checked = this.selectedIds.has(cmd.id);
      row.toggleClass("is-checked", checkbox.checked);
      this.updateStatus();
    };

    checkbox.addEventListener("click", (evt) => evt.stopPropagation());
    checkbox.addEventListener("change", () => toggle());

    row.addEventListener("click", (evt) => {
      if (evt.target === checkbox) return;
      checkbox.checked = !checkbox.checked;
      toggle();
    });
  }

  toggleSelection(commandId) {
    if (this.selectedIds.has(commandId)) {
      this.selectedIds.delete(commandId);
    } else {
      this.selectedIds.add(commandId);
    }
  }

  updateStatus() {
    const selectedCount = this.selectedIds.size;
    const viewLabel = this.showEnabledOnly ? "enabled favorites" : "all commands";
    this.statusEl.setText(
      `${selectedCount} selected · ${viewLabel} · showing ${Math.min(this.filteredItems.length, 300)} of ${this.filteredItems.length} matches`
    );
    this.confirmBtn.setText(this.getConfirmButtonText());
  }

  async applySelection() {
    const { removed } = this.getPendingChanges();

    if (removed.length > 0) {
      const items = removed.map((id) =>
        getFavoritePrimaryName(this.app, this.plugin.settings.favoriteCommands[id])
      );
      const confirmed = await confirmDestructive(this.app, {
        title: "Apply favorite command changes",
        detail: `This will also remove these ${removed.length} commands from your favorites (the commands themselves are not deleted):`,
        confirmText: "Confirm",
        cancelText: "Cancel",
        items
      });
      if (!confirmed) return;
    }

    const aliases = {};
    for (const id of this.selectedIds) {
      aliases[id] = this.draftAliases.get(id) ?? "";
    }

    const result = await this.plugin.syncFavoriteCommands(
      Array.from(this.selectedIds),
      aliases
    );

    if (result.added === 0 && result.removed === 0 && !result.aliasChanged) {
      new Notice("No changes to favorite commands.");
    } else {
      const parts = [];
      if (result.added > 0) parts.push(`added ${result.added}`);
      if (result.removed > 0) parts.push(`removed ${result.removed}`);
      new Notice(`Favorite commands updated: ${parts.join(", ")}.`);
    }

    this.onApplied?.();
    this.close();
  }
}

class FavoriteCommandsModal extends Modal {
  constructor(app, plugin) {
    super(app);
    this.plugin = plugin;
    this.query = "";
    this.selectedIndex = 0;
    this.groupFilter = plugin.settings.lastPaletteGroupFilter ?? null;
    this.items = [];
  }

  getDefaultSelectedIndex() {
    // Always start on the first result so Enter runs it right away.
    return 0;
  }

  onOpen() {
    const { contentEl } = this;
    contentEl.empty();
    contentEl.addClass("fcp-modal");

    contentEl.createEl("h2", { text: "Favorite commands" });

    this.searchInput = contentEl.createEl("input", {
      type: "text",
      cls: "fcp-search-input",
      attr: { placeholder: "Search favorite commands..." }
    });
    this.searchInput.value = this.query;

    this.hintEl = contentEl.createDiv({
      cls: "fcp-palette-hint",
      text: "↑↓ select · Enter run · Click select · Double-click run · Esc close"
    });

    this.groupFilterEl = contentEl.createDiv({ cls: "fcp-group-filters" });
    this.listEl = contentEl.createDiv({ cls: "fcp-palette-scroll" });
    this.recentItems = [];
    this.mainItems = [];

    this.searchInput.addEventListener("input", () => {
      this.query = this.searchInput.value;
      this.selectedIndex = this.getDefaultSelectedIndex(this.query);
      this.render();
    });

    this.searchInput.addEventListener("keydown", (evt) => {
      this.handleKeydown(evt);
    });

    this.render();
    setTimeout(() => this.searchInput.focus(), 10);
  }

  onClose() {
    void this.persistPaletteState();
    this.contentEl.empty();
  }

  async persistPaletteState() {
    let changed = false;
    if ("lastPaletteQuery" in this.plugin.settings) {
      delete this.plugin.settings.lastPaletteQuery;
      changed = true;
    }
    if (this.plugin.settings.lastPaletteGroupFilter !== this.groupFilter) {
      this.plugin.settings.lastPaletteGroupFilter = this.groupFilter;
      changed = true;
    }
    if (changed) {
      await this.plugin.saveSettings();
    }
  }

  selectItem(index) {
    if (index < 0 || index >= this.items.length) return;
    this.selectedIndex = index;
    this.updateSelectionHighlight();
  }

  handleKeydown(evt) {
    if (this.items.length === 0) return;

    if (evt.key === "ArrowDown") {
      evt.preventDefault();
      if (this.selectedIndex < 0) {
        this.selectItem(0);
      } else {
        this.selectItem(Math.min(this.selectedIndex + 1, this.items.length - 1));
      }
    } else if (evt.key === "ArrowUp") {
      evt.preventDefault();
      if (this.selectedIndex < 0) {
        this.selectItem(this.items.length - 1);
      } else {
        this.selectItem(Math.max(this.selectedIndex - 1, 0));
      }
    } else if (evt.key === "Enter") {
      evt.preventDefault();
      const item = this.items[Math.max(this.selectedIndex, 0)];
      if (item) this.executeItem(item);
    } else if (evt.key === "Escape") {
      evt.preventDefault();
      this.close();
    }
  }

  render() {
    const baseItems = buildFavoriteItems(this.app, this.plugin.settings);
    const sorted = searchFavoriteCommands(
      baseItems,
      this.query,
      this.plugin.settings,
      this.groupFilter
    );
    const isSearching = normalizeQuery(this.query).length > 0;

    if (!isSearching) {
      const { recent, rest } = partitionRecentItems(
        sorted,
        this.plugin.settings.recentCommandIds
      );
      this.recentItems = recent;
      this.mainItems = rest;
      this.items = [...recent, ...rest];
    } else {
      this.recentItems = [];
      this.mainItems = sorted;
      this.items = sorted;
    }

    this.clampSelectedIndex();
    this.renderGroupFilters(baseItems);
    this.renderList();
  }

  clampSelectedIndex() {
    if (this.items.length === 0) {
      this.selectedIndex = -1;
      return;
    }
    if (this.selectedIndex < 0) {
      this.selectedIndex = 0;
    } else if (this.selectedIndex >= this.items.length) {
      this.selectedIndex = this.items.length - 1;
    }
  }

  renderGroupFilters(baseItems) {
    this.groupFilterEl.empty();
    const groups = getActiveGroups(this.plugin.settings, baseItems);
    if (groups.length === 0) return;

    this.groupFilterEl.createSpan({ text: "Groups: ", cls: "fcp-filter-label" });

    const allBtn = this.groupFilterEl.createEl("button", {
      text: "All",
      cls: `fcp-group-badge${this.groupFilter === null ? " is-active" : ""}`
    });
    allBtn.addEventListener("click", () => {
      this.groupFilter = null;
      this.selectedIndex = this.getDefaultSelectedIndex(this.query);
      void this.persistPaletteState();
      this.render();
    });

    for (const group of groups) {
      const btn = this.groupFilterEl.createEl("button", {
        text: group.name,
        cls: `fcp-group-badge${this.groupFilter === group.id ? " is-active" : ""}`
      });
      btn.addEventListener("click", () => {
        this.groupFilter = this.groupFilter === group.id ? null : group.id;
        this.selectedIndex = this.getDefaultSelectedIndex(this.query);
        void this.persistPaletteState();
        this.render();
      });
    }
  }

  renderList() {
    this.listEl.empty();

    if (this.items.length === 0) {
      const favorites = Object.keys(this.plugin.settings.favoriteCommands);
      const empty = this.listEl.createDiv({ cls: "fcp-empty-state" });
      if (favorites.length === 0) {
        empty.setText(
          'No favorite commands yet. Use "Add Command to Favorites" to get started.'
        );
      } else {
        empty.setText("No matching favorite commands.");
      }
      this.renderHiddenMissingNotice();
      return;
    }

    const isSearching = normalizeQuery(this.query).length > 0;
    let index = 0;

    if (!isSearching && this.recentItems.length > 0) {
      const recentSection = this.listEl.createDiv({ cls: "fcp-list-section" });
      recentSection.createDiv({ cls: "fcp-section-title", text: "Recently used" });
      const recentList = recentSection.createDiv({ cls: "fcp-command-list" });
      for (const item of this.recentItems) {
        this.renderPaletteRow(recentList, item, index, isSearching);
        index++;
      }
    }

    const mainSection = this.listEl.createDiv({ cls: "fcp-list-section" });
    if (!isSearching && this.recentItems.length > 0) {
      mainSection.createDiv({ cls: "fcp-section-title", text: "All favorites" });
    }
    const mainList = mainSection.createDiv({ cls: "fcp-command-list" });
    for (const item of this.mainItems) {
      this.renderPaletteRow(mainList, item, index, isSearching);
      index++;
    }

    this.updateSelectionHighlight();
    this.renderHiddenMissingNotice();
  }

  /**
   * Favorites depend on other plugins' command ids, so a favorite disappears from
   * the palette as soon as its plugin is disabled. Say how many are hidden and
   * offer a link to the settings.
   */
  renderHiddenMissingNotice() {
    const hidden = getHiddenMissingFavorites(this.app, this.plugin.settings);
    if (hidden.length === 0) return;

    const notice = this.listEl.createDiv({ cls: "fcp-hidden-missing" });
    notice.createSpan({
      text: `${hidden.length} favorite(s) hidden because the command is unavailable`
    });

    const action = notice.createEl("button", {
      text: "Open settings",
      cls: "fcp-hidden-missing-action"
    });
    action.addEventListener("click", (evt) => {
      evt.preventDefault();
      evt.stopPropagation();
      this.close();
      openPluginSettings(this.app, this.plugin.manifest.id);
    });
  }

  renderPaletteRow(container, item, index, isSearching) {
    const row = container.createDiv({
      cls: `fcp-command-item fcp-palette-item${
        index === this.selectedIndex ? " is-selected" : ""
      }${!item.exists ? " is-missing" : ""}${isSearching ? " is-compact" : ""}`
    });

    row.addEventListener("click", () => {
      this.selectItem(index);
    });
    row.addEventListener("dblclick", (evt) => {
      evt.preventDefault();
      this.selectItem(index);
      this.executeItem(item);
    });

    const titleRow = row.createDiv({ cls: "fcp-item-title-row" });
    titleRow.createSpan({
      text: getItemPrimaryName(item),
      cls: "fcp-item-title"
    });

    row.createDiv({ text: item.pluginName, cls: "fcp-item-subtitle" });
    row.createDiv({ text: item.config.id, cls: "fcp-item-id fcp-item-id-muted" });
  }

  updateSelectionHighlight() {
    const rows = this.listEl.querySelectorAll(".fcp-command-item");
    rows.forEach((el, index) => {
      el.toggleClass("is-selected", index === this.selectedIndex);
    });
    const selected = this.listEl.querySelector(".is-selected");
    selected?.scrollIntoView({ block: "nearest" });
  }

  async executeItem(item) {
    const ok = await this.plugin.executeFavoriteCommand(item.config.id);
    if (ok) this.close();
  }
}

// ---------------------------------------------------------------------------
// SettingTab
// ---------------------------------------------------------------------------

class FavoriteCommandsSettingTab extends PluginSettingTab {
  constructor(app, plugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  display() {
    const { containerEl } = this;
    containerEl.empty();
    containerEl.addClass("fcp-settings");

    this.renderGeneralSettings();
    this.renderFavoriteCommands();
    this.renderGroups();
  }

  renderGeneralSettings() {
    const { containerEl } = this;
    new Setting(containerEl)
      .setName("Show missing commands")
      .setDesc(
        "When enabled, favorite commands that no longer exist are shown with a Missing badge."
      )
      .addToggle((toggle) =>
        toggle
          .setValue(this.plugin.settings.showMissingCommands)
          .onChange(async (value) => {
            this.plugin.settings.showMissingCommands = value;
            await this.plugin.saveSettings();
          })
      );
  }

  renderFavoriteCommands() {
    const { containerEl } = this;
    new Setting(containerEl).setName("Favorite commands").setHeading();

    new Setting(containerEl).addButton((btn) =>
      btn.setButtonText("Select commands").onClick(() => {
        new AddCommandModal(this.app, this.plugin, () => this.display()).open();
      })
    );

    const favorites = Object.values(this.plugin.settings.favoriteCommands).sort(
      (a, b) =>
        getFavoritePrimaryName(this.app, a).localeCompare(
          getFavoritePrimaryName(this.app, b),
          undefined,
          { sensitivity: "base" }
        )
    );

    if (favorites.length === 0) {
      containerEl.createDiv({
        text: "No favorite commands configured.",
        cls: "fcp-settings-empty"
      });
      return;
    }

    for (const config of favorites) {
      this.renderFavoriteItem(config);
    }
  }

  renderFavoriteItem(config) {
    const { containerEl } = this;
    const displayName = getCommandDisplayName(this.app, config.id);
    const exists = config.id in getCommandsRegistry(this.app).commands;

    const wrapper = containerEl.createDiv({ cls: "fcp-settings-item" });
    wrapper.createEl("h4", {
      text: `${config.alias || displayName}${!exists ? " (Missing)" : ""}`
    });
    wrapper.createDiv({
      text: getPluginDisplayName(this.app, config.id),
      cls: "fcp-settings-item-plugin"
    });
    wrapper.createDiv({ text: config.id, cls: "fcp-settings-item-id" });

    new Setting(wrapper)
      .setName("Enabled")
      .addToggle((toggle) =>
        toggle.setValue(config.enabled).onChange(async (value) => {
          config.enabled = value;
          await this.plugin.saveSettings();
        })
      );

    new Setting(wrapper)
      .setName("Alias")
      .setDesc("Optional display name override in the palette.")
      .addText((text) =>
        onDebouncedTextChange(
          text.setPlaceholder(displayName).setValue(config.alias ?? ""),
          async (value) => {
            config.alias = value.trim() || undefined;
            await this.plugin.saveSettings();
          }
        )
      );

    new Setting(wrapper)
      .setName("Group")
      .addDropdown((dropdown) => {
        dropdown.addOption("", "(none)");
        for (const [id, group] of Object.entries(this.plugin.settings.groups)) {
          dropdown.addOption(id, group.name);
        }
        dropdown.setValue(config.group ?? "");
        dropdown.onChange(async (value) => {
          config.group = value || undefined;
          await this.plugin.saveSettings();
        });
      });

    new Setting(wrapper)
      .setName("Tags")
      .setDesc("Comma-separated tags.")
      .addText((text) =>
        onDebouncedTextChange(
          text.setPlaceholder("inbox, quick-capture").setValue(formatTags(config.tags)),
          async (value) => {
            const tags = parseTagsInput(value);
            config.tags = tags.length > 0 ? tags : undefined;
            await this.plugin.saveSettings();
          }
        )
      );

    new Setting(wrapper)
      .setName("Weight")
      .setDesc("Ranks this command higher among equally good search matches; list order uses alias/display name.")
      .addText((text) =>
        onDebouncedTextChange(
          text.setPlaceholder("0").setValue(String(config.weight ?? 0)),
          async (value) => {
            const num = parseInt(value, 10);
            config.weight = isNaN(num) ? 0 : num;
            await this.plugin.saveSettings();
          }
        )
      );

    new Setting(wrapper)
      .setName("Note")
      .addText((text) =>
        onDebouncedTextChange(
          text.setPlaceholder("Optional note").setValue(config.note ?? ""),
          async (value) => {
            config.note = value.trim() || undefined;
            await this.plugin.saveSettings();
          }
        )
      );

    new Setting(wrapper)
      .setName("Remove")
      .addButton((btn) =>
        btn.setWarning().setButtonText("Delete").onClick(async () => {
          const confirmed = await confirmDestructive(this.app, {
            title: "Remove favorite command",
            detail:
              "This removes the command from your favorites (the command itself is not deleted, and you can add it again later):",
            confirmText: "Remove",
            cancelText: "Cancel",
            items: [getFavoritePrimaryName(this.app, config)]
          });
          if (!confirmed) return;

          await this.plugin.removeFavoriteCommand(config.id);
          this.display();
        })
      );
  }

  renderGroups() {
    const { containerEl } = this;
    new Setting(containerEl).setName("Groups").setHeading();

    // Keep references to the input components instead of looking them up in the DOM; Enter submits from either input.
    let idComponent = null;
    let nameComponent = null;

    const submitNewGroup = async () => {
      const id = idComponent?.getValue().trim() ?? "";
      const name = nameComponent?.getValue().trim() ?? "";
      if (!id || !name) {
        new Notice("Group ID and name are required.");
        return;
      }
      if (this.plugin.settings.groups[id]) {
        new Notice(`Group already exists: ${id}`);
        return;
      }
      this.plugin.settings.groups[id] = {
        name,
        order: Object.keys(this.plugin.settings.groups).length * 10 + 10
      };
      await this.plugin.saveSettings();
      this.display();
    };

    const onSubmitNewGroup = (evt) => {
      if (evt.key !== "Enter") return;
      evt.preventDefault();
      void submitNewGroup();
    };

    new Setting(containerEl)
      .setName("Add group")
      .setDesc("Group ID uses lowercase letters, numbers and hyphens. Press Enter in either field to add it.")
      .addText((text) => {
        idComponent = text;
        text.setPlaceholder("group-id");
        text.inputEl?.addEventListener("keydown", onSubmitNewGroup);
        return text;
      })
      .addText((text) => {
        nameComponent = text;
        text.setPlaceholder("Display name");
        text.inputEl?.addEventListener("keydown", onSubmitNewGroup);
        return text;
      })
      .addButton((btn) =>
        btn.setButtonText("Add").onClick(() => void submitNewGroup())
      );

    const groups = Object.entries(this.plugin.settings.groups).sort(
      ([, a], [, b]) => (a.order ?? 999) - (b.order ?? 999)
    );

    for (const [id, group] of groups) {
      this.renderGroupItem(id, group);
    }
  }

  renderGroupItem(id, group) {
    const { containerEl } = this;
    const wrapper = containerEl.createDiv({ cls: "fcp-settings-group" });
    wrapper.createEl("h4", { text: id });

    new Setting(wrapper)
      .setName("Name")
      .addText((text) =>
        onDebouncedTextChange(text.setValue(group.name), async (value) => {
          group.name = value.trim() || id;
          await this.plugin.saveSettings();
        })
      );

    new Setting(wrapper)
      .setName("Description")
      .addText((text) =>
        onDebouncedTextChange(
          text.setValue(group.description ?? ""),
          async (value) => {
            group.description = value.trim() || undefined;
            await this.plugin.saveSettings();
          }
        )
      );

    new Setting(wrapper)
      .setName("Order")
      .addText((text) =>
        onDebouncedTextChange(
          text.setValue(String(group.order ?? 0)),
          async (value) => {
            const num = parseInt(value, 10);
            group.order = isNaN(num) ? 0 : num;
            await this.plugin.saveSettings();
          }
        )
      );

    new Setting(wrapper)
      .setName("Delete group")
      .setDesc("Commands in this group will have their group field cleared.")
      .addButton((btn) =>
        btn.setWarning().setButtonText("Delete").onClick(async () => {
          const affected = Object.values(
            this.plugin.settings.favoriteCommands
          )
            .filter((config) => config.group === id)
            .map((config) => getFavoritePrimaryName(this.app, config));

          const confirmed = await confirmDestructive(this.app, {
            title: "Delete group",
            detail:
              affected.length > 0
                ? `This deletes the group "${group.name ?? id}" and clears the group of these ${affected.length} favorites (the favorites stay):`
                : `This deletes the group "${group.name ?? id}". No favorites are in this group.`,
            confirmText: "Delete group",
            cancelText: "Cancel",
            items: affected
          });
          if (!confirmed) return;

          delete this.plugin.settings.groups[id];
          for (const config of Object.values(
            this.plugin.settings.favoriteCommands
          )) {
            if (config.group === id) config.group = undefined;
          }
          await this.plugin.saveSettings();
          this.display();
        })
      );
  }
}

// ---------------------------------------------------------------------------
// Plugin
// ---------------------------------------------------------------------------

module.exports = class FavoriteCommandsPlugin extends Plugin {
  async onload() {
    await this.loadSettings();

    this.addCommand({
      id: "open-palette",
      name: "Open palette",
      callback: () => {
        new FavoriteCommandsModal(this.app, this).open();
      }
    });

    this.addCommand({
      id: "open-manager",
      name: "Manage favorites",
      callback: () => {
        openPluginSettings(this.app, this.manifest.id);
      }
    });

    this.addCommand({
      id: "add-commands",
      name: "Add commands to favorites",
      callback: () => {
        new AddCommandModal(this.app, this).open();
      }
    });

    this.addSettingTab(new FavoriteCommandsSettingTab(this.app, this));
  }

  async loadSettings() {
    this.settings = mergeSettings(await this.loadData());
  }

  async saveSettings() {
    await this.saveData(this.settings);
  }

  async addFavoriteCommand(commandId) {
    if (this.settings.favoriteCommands[commandId]) {
      return false;
    }
    this.settings.favoriteCommands[commandId] = {
      id: commandId,
      enabled: true
    };
    await this.saveSettings();
    return true;
  }

  async syncFavoriteCommands(selectedIds, aliasesById = {}) {
    const selected = new Set(selectedIds);
    let added = 0;
    let removed = 0;
    let aliasChanged = false;

    for (const id of selected) {
      if (!this.settings.favoriteCommands[id]) {
        this.settings.favoriteCommands[id] = {
          id,
          enabled: true
        };
        added++;
      }

      if (Object.prototype.hasOwnProperty.call(aliasesById, id)) {
        const alias = aliasesById[id]?.trim();
        const prev = this.settings.favoriteCommands[id].alias ?? "";
        const next = alias || "";
        if (prev !== next) {
          aliasChanged = true;
          if (alias) {
            this.settings.favoriteCommands[id].alias = alias;
          } else {
            delete this.settings.favoriteCommands[id].alias;
          }
        }
      }
    }

    for (const id of Object.keys(this.settings.favoriteCommands)) {
      if (!selected.has(id)) {
        delete this.settings.favoriteCommands[id];
        removed++;
      }
    }

    const recentPruned = pruneRecentCommandIds(this.settings);

    if (added > 0 || removed > 0 || aliasChanged || recentPruned) {
      await this.saveSettings();
    }

    return { added, removed, aliasChanged };
  }

  async removeFavoriteCommand(commandId) {
    delete this.settings.favoriteCommands[commandId];
    pruneRecentCommandIds(this.settings);
    await this.saveSettings();
  }

  async executeFavoriteCommand(commandId) {
    const config = this.settings.favoriteCommands[commandId];
    if (!config || !config.enabled) {
      new Notice(`Favorite command is disabled: ${commandId}`);
      return false;
    }

    if (!commandExists(this.app, commandId)) {
      new Notice(`Command not found (missing): ${commandId}`);
      return false;
    }

    const cmd = getCommandById(this.app, commandId);
    if (!cmd) {
      new Notice(`Command not found: ${commandId}`);
      return false;
    }

    try {
      await getCommandsRegistry(this.app).executeCommandById(commandId);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      new Notice(
        `Failed to execute: ${getCommandDisplayName(this.app, commandId)} (${message})`
      );
      return false;
    }

    if (recordRecentCommand(this.settings, commandId)) {
      await this.saveSettings();
    }

    return true;
  }
};
