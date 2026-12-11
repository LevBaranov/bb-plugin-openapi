// Default-opener management for the OpenAPI Viewer plugin.
//
// BB resolves which plugin opens a file extension "first applicable opener in
// deterministic slot order" — for .yaml/.yml/.json that is the bundled File
// Editor (monaco), so a plugin cannot win on content. The per-extension pin
// the Settings → Files → "File openers" page writes is a client-side map in
// localStorage under `bb.fileOpenerByExtension` (a JSON object mapping
// extension → "<pluginId>:<openerId>").
//
// The plugin's content script uses these pure helpers to apply its own pin
// as a DEFAULT for the extensions it registers, following three rules:
//   1. never touch an extension the user pinned explicitly (value present);
//   2. never touch an extension the user configured through BB's settings
//      UI afterwards (recorded in the plugin's own state, including the
//      "Automatic" choice, which deletes the key);
//   3. restore "automatic" for everything we pinned when the plugin
//      unmounts, so disabling the plugin leaves BB as it was.
//
// If BB renames or reshapes the storage key, applying defaults silently
// stops working and the user can still pin the opener manually in Settings.

/** localStorage key of BB's per-extension opener pin map. */
export const OPENER_PREFERENCE_STORAGE_KEY = "bb.fileOpenerByExtension";

/** The plugin's own state (applied pins + user-configured extensions). */
export const PLUGIN_STATE_STORAGE_KEY = "bb-plugin-openapi:opener-defaults";

/** `<pluginId>:<openerId>` — the pin value that selects this opener. */
export const OPENAPI_OPENER_KEY = "openapi:openapi-docs";

/** The extensions this plugin registers a fileOpener for. */
export const AUTO_PINNED_EXTENSIONS = ["yaml", "yml", "json"] as const;

export type OpenerPreferenceMap = Record<string, string>;

export type OpenerDefaultState = {
  /** Extensions currently pinned by the plugin itself. */
  applied: string[];
  /** Extensions the user configured through BB's settings UI (any choice). */
  userConfigured: string[];
};

const EXTENSION_PATTERN = /^[a-z0-9]([a-z0-9_-]*[a-z0-9])?$/;

function stringList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === "string");
}

function unique(items: string[]): string[] {
  return [...new Set(items)];
}

/**
 * Parse BB's opener pin map. Returns `null` when the stored value is not a
 * JSON object of strings (absent → `{}`; corrupt or foreign → `null`, which
 * callers treat as "leave everything alone").
 */
export function parseOpenerPreferenceMap(
  raw: string | null,
): OpenerPreferenceMap | null {
  if (raw === null || raw === "") return {};
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (
    parsed === null ||
    typeof parsed !== "object" ||
    Array.isArray(parsed)
  ) {
    return null;
  }
  const map: OpenerPreferenceMap = {};
  for (const [key, value] of Object.entries(parsed)) {
    if (typeof value === "string") {
      map[key] = value;
    }
  }
  return map;
}

export function parseOpenerDefaultState(raw: string | null): OpenerDefaultState {
  if (raw === null) return { applied: [], userConfigured: [] };
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
      return { applied: [], userConfigured: [] };
    }
    const record = parsed as Record<string, unknown>;
    return {
      applied: unique(stringList(record.applied)),
      userConfigured: unique(stringList(record.userConfigured)),
    };
  } catch {
    return { applied: [], userConfigured: [] };
  }
}

/** Whether `extension` is one this plugin registers a fileOpener for. */
export function isAutoPinnedExtension(extension: string): boolean {
  return (AUTO_PINNED_EXTENSIONS as readonly string[]).includes(extension);
}

/**
 * Pin this opener as the default for every registered extension that has no
 * pin yet and was not configured by the user. Existing values always win.
 */
export function applyDefaultPins(
  preferences: OpenerPreferenceMap,
  state: OpenerDefaultState,
): {
  preferences: OpenerPreferenceMap;
  state: OpenerDefaultState;
  changed: boolean;
} {
  const next = { ...preferences };
  const applied: string[] = [];
  for (const extension of AUTO_PINNED_EXTENSIONS) {
    if (extension in next) continue;
    if (state.userConfigured.includes(extension)) continue;
    next[extension] = OPENAPI_OPENER_KEY;
    applied.push(extension);
  }
  if (applied.length === 0) return { preferences, state, changed: false };
  return {
    preferences: next,
    state: {
      applied: unique([...state.applied, ...applied]),
      userConfigured: state.userConfigured,
    },
    changed: true,
  };
}

/**
 * Remove the pins this plugin applied, leaving any pin the user set itself.
 * Returns `changed: true` when the stored map or state must be rewritten.
 */
export function restorePinnedOpeners(
  preferences: OpenerPreferenceMap,
  state: OpenerDefaultState,
): {
  preferences: OpenerPreferenceMap;
  state: OpenerDefaultState;
  changed: boolean;
} {
  if (state.applied.length === 0) return { preferences, state, changed: false };
  const next = { ...preferences };
  for (const extension of state.applied) {
    if (next[extension] === OPENAPI_OPENER_KEY) {
      delete next[extension];
    }
  }
  return {
    preferences: next,
    state: { applied: [], userConfigured: state.userConfigured },
    changed: true,
  };
}

/**
 * Record that the user opened BB's opener-choice menu for one extension.
 * After this, the plugin never defaults that extension again in this client.
 */
export function recordUserConfiguredExtension(
  state: OpenerDefaultState,
  extension: string,
): { state: OpenerDefaultState; changed: boolean } {
  if (!EXTENSION_PATTERN.test(extension)) {
    return { state, changed: false };
  }
  if (state.userConfigured.includes(extension)) {
    return { state, changed: false };
  }
  return {
    state: {
      applied: state.applied,
      userConfigured: unique([...state.userConfigured, extension]),
    },
    changed: true,
  };
}

/**
 * Resolve an element's accessible name. BB's opener-choice menus are named
 * by their trigger button (`aria-labelledby` → the "Default opener for .x
 * files" button), so the label must be resolved through that reference;
 * `aria-label` and text content are the fallbacks. `byId` lets tests inject
 * an id lookup instead of touching the DOM.
 */
export function accessibleName(
  element: Element,
  byId: (id: string) => Element | null,
): string {
  const labelledby = element.getAttribute("aria-labelledby");
  if (labelledby !== null && labelledby.trim() !== "") {
    const referenced = labelledby
      .split(/\s+/)
      .map(byId)
      .filter((candidate): candidate is Element => candidate !== null)
      .map((candidate) => candidate.getAttribute("aria-label") ?? candidate.textContent ?? "")
      .join(" ")
      .trim();
    if (referenced !== "") return referenced;
  }
  return element.getAttribute("aria-label") ?? element.textContent ?? "";
}

/**
 * Match BB's opener-choice menu label ("Default opener for .yaml files",
 * possibly resolved through the trigger's aria-label) and return the
 * extension it configures, or null for anything else (including this
 * plugin's own "Open with …" one-off menus).
 */
export function openerMenuExtension(ariaLabel: string): string | null {
  const match = /^Default opener for \.([a-z0-9][a-z0-9_-]*) files$/.exec(
    ariaLabel,
  );
  return match === null ? null : match[1]!;
}
