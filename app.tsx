// bb-plugin-openapi — BB plugin frontend entry.
//
// Registers a `fileOpener` for .yaml / .yml / .json. Matching files that
// contain an OpenAPI/Swagger document render with Redoc in a side-panel
// tab; every other file (or read failure) falls back to BB's own preview
// through the `Original` component, so the opener never makes things worse.
import { useEffect, useRef, useState } from "react";
import {
  definePluginApp,
  experimental_SourceCode as SourceCode,
  experimental_useCodeTheme,
  experimental_useTabVisible,
  useRpc,
} from "@get-bb/plugin-sdk/app";
import type { PluginFileOpenerProps } from "@get-bb/plugin-sdk/app";
import { init as initRedoc } from "redoc/bundles/redoc.standalone.js";
import type { InitOptions } from "redoc/bundles/redoc.standalone.js";
import type { rpcContract } from "./server";
import { isJsonPath, parseOpenApiDocument } from "./lib/spec";
import {
  accessibleName,
  applyDefaultPins,
  isAutoPinnedExtension,
  OPENER_PREFERENCE_STORAGE_KEY,
  openerMenuExtension,
  parseOpenerDefaultState,
  parseOpenerPreferenceMap,
  PLUGIN_STATE_STORAGE_KEY,
  recordUserConfiguredExtension,
  restorePinnedOpeners,
  type OpenerDefaultState,
  type OpenerPreferenceMap,
} from "./lib/default-opener";
import { Icon } from "@/components/ui/icon";
import { cn } from "@/lib/utils";

type LoadState =
  | { phase: "loading" }
  | { phase: "spec"; content: string; document: Record<string, unknown>; title: string; version: string }
  | { phase: "not-openapi"; content: string; reason: string }
  | { phase: "unsupported"; reason: string }
  | { phase: "error"; message: string };

function describeError(cause: unknown): string {
  if (cause instanceof Error) return cause.message;
  return String(cause);
}

/**
 * Redoc picks its palette from `data-theme` on <html>, which BB does not
 * set. Set it to BB's current code theme while the docs view is mounted and
 * restore the previous value on cleanup, so Redoc follows BB light/dark
 * instead of the OS preference.
 */
function useRedocThemeAttribute(enabled: boolean): { dark: boolean } {
  const { mode } = experimental_useCodeTheme();
  const dark = mode === "dark";
  useEffect(() => {
    if (!enabled) return;
    const root = document.documentElement;
    const hadAttribute = root.hasAttribute("data-theme");
    const previous = root.getAttribute("data-theme");
    root.setAttribute("data-theme", dark ? "dark" : "light");
    return () => {
      if (hadAttribute) {
        root.setAttribute("data-theme", previous ?? "");
      } else {
        root.removeAttribute("data-theme");
      }
    };
  }, [dark, enabled]);
  return { dark };
}

function OpenApiViewer({ path, source, experimental_lineRange, Original }: PluginFileOpenerProps) {
  const rpc = useRpc<typeof rpcContract>();
  const tabVisible = experimental_useTabVisible();
  const [state, setState] = useState<LoadState>({ phase: "loading" });
  const [view, setView] = useState<"docs" | "source">("docs");
  const [nonce, setNonce] = useState(0);

  useEffect(() => {
    if (!tabVisible) return;
    let cancelled = false;
    setState({ phase: "loading" });
    rpc
      .call("read", { path, source })
      .then((result) => {
        if (cancelled) return;
        if (result.kind !== "text") {
          setState({ phase: "unsupported", reason: result.reason });
          return;
        }
        const parsed = parseOpenApiDocument(result.content, isJsonPath(path));
        if (parsed.kind === "spec") {
          setState({
            phase: "spec",
            content: result.content,
            document: parsed.spec.document,
            title: parsed.spec.info.title || "Untitled API",
            version: `${parsed.spec.flavor} ${parsed.spec.version}`,
          });
        } else {
          setState({ phase: "not-openapi", content: result.content, reason: parsed.reason });
        }
      })
      .catch((cause: unknown) => {
        if (!cancelled) setState({ phase: "error", message: describeError(cause) });
      });
    return () => {
      cancelled = true;
    };
  }, [rpc, path, source, nonce, tabVisible]);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const docsActive = view === "docs" && state.phase === "spec";
  const { dark } = useRedocThemeAttribute(docsActive);

  // Mount Redoc for the parsed spec. init() returns a react-dom Root we
  // unmount on cleanup, so spec and theme changes fully rebuild the docs.
  useEffect(() => {
    if (!docsActive || state.phase !== "spec") return;
    const container = containerRef.current;
    if (container === null) return;
    const options: InitOptions = {
      scrollYOffset: () => 0,
      disableTelemetry: true,
    };
    const root = initRedoc(state.document, options, container);
    return () => {
      root.unmount();
      container.replaceChildren();
    };
  }, [docsActive, dark, state]);

  const highlight =
    experimental_lineRange === null || experimental_lineRange === undefined
      ? null
      : {
          start: experimental_lineRange.startLineNumber,
          end: experimental_lineRange.endLineNumber,
        };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-10 shrink-0 items-center gap-1 border-b border-border px-2">
        <div className="flex items-center rounded-md border border-border p-0.5" role="group" aria-label="View">
          <ToolbarToggle
            active={view === "docs"}
            disabled={state.phase !== "spec"}
            onClick={() => setView("docs")}
          >
            <Icon name="Eye" className="size-3.5" />
            Docs
          </ToolbarToggle>
          <ToolbarToggle
            active={view === "source"}
            disabled={state.phase === "loading"}
            onClick={() => setView("source")}
          >
            <Icon name="Code" className="size-3.5" />
            Source
          </ToolbarToggle>
        </div>
        {state.phase === "spec" ? (
          <span
            className="ml-2 min-w-0 truncate text-xs text-muted-foreground"
            title={`${state.title} · ${state.version}`}
          >
            {state.title} <span className="opacity-60">· {state.version}</span>
          </span>
        ) : null}
        <span className="flex-1" />
        <button
          type="button"
          onClick={() => setNonce((value) => value + 1)}
          className="inline-flex h-7 items-center gap-1 rounded-md px-2 text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
          aria-label="Reload this file"
        >
          <Icon name="ArrowReloadHorizontal" className="size-3.5" />
        </button>
      </div>

      <div className="min-h-0 flex-1">
        {state.phase === "loading" ? (
          <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
            Loading {path.split("/").pop()}…
          </div>
        ) : state.phase === "error" ? (
          <div className="flex h-full items-center justify-center p-6">
            <div className="max-w-md rounded-lg border border-border bg-card px-4 py-3 text-sm">
              <p className="font-medium text-destructive">Could not read this file</p>
              <p className="mt-1 break-words text-muted-foreground">{state.message}</p>
              <button
                type="button"
                onClick={() => setNonce((value) => value + 1)}
                className="mt-3 rounded-md border border-border px-2.5 py-1 text-xs hover:bg-accent"
              >
                Retry
              </button>
            </div>
          </div>
        ) : state.phase === "unsupported" ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 p-6 text-center text-sm text-muted-foreground">
            <p>{state.reason}</p>
            <p className="text-xs opacity-70">Falling back to BB's built-in preview.</p>
          </div>
        ) : state.phase === "not-openapi" ? (
          <Original />
        ) : view === "source" ? (
          <SourceCode
            content={state.content}
            path={path}
            overflow="scroll"
            highlightedLines={highlight}
          />
        ) : (
          <div ref={containerRef} className="h-full overflow-y-auto" />
        )}
      </div>
    </div>
  );
}

function ToolbarToggle({
  active,
  disabled,
  onClick,
  children,
}: {
  active: boolean;
  disabled: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "inline-flex h-6 items-center gap-1 rounded-[5px] px-2 text-xs font-medium transition-colors disabled:opacity-40",
        active
          ? "bg-accent text-accent-foreground"
          : "text-muted-foreground hover:text-foreground",
      )}
    >
      {children}
    </button>
  );
}

// ---------------------------------------------------------------------------
// Default-opener content script.
//
// BB opens contested extensions (.yaml/.yml/.json) with the first applicable
// opener in slot order — the bundled File Editor — so this plugin pins ITSELF
// as the client-side default for the extensions it registers. The pin map is
// BB's localStorage atom `bb.fileOpenerByExtension`; writes are announced with
// a synthetic `storage` event so a running app updates without a reload.
// Pure policy lives in lib/default-opener.ts:
//   • only fill extensions with NO pin yet;
//   • never touch an extension the user configured in Settings afterwards;
//   • restore "automatic" for our pins when the plugin unmounts.
// Files that are not specs still open the built-in preview via `Original`,
// so the pin only changes how a spec is displayed, never what BB can open.
function mountDefaultOpenerScript(): void | (() => void) {
  const storage = (() => {
    try {
      return window.localStorage;
    } catch {
      return null;
    }
  })();
  if (storage === null) return;

  const readPreferences = (): OpenerPreferenceMap | null =>
    parseOpenerPreferenceMap(
      (() => {
        try {
          return storage.getItem(OPENER_PREFERENCE_STORAGE_KEY);
        } catch {
          return null;
        }
      })(),
    );

  const readState = (): OpenerDefaultState =>
    parseOpenerDefaultState(
      (() => {
        try {
          return storage.getItem(PLUGIN_STATE_STORAGE_KEY);
        } catch {
          return null;
        }
      })(),
    );

  const writeState = (next: OpenerDefaultState): void => {
    try {
      storage.setItem(PLUGIN_STATE_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Storage full or blocked — defaults simply stop applying.
    }
  };

  const writePreferences = (next: OpenerPreferenceMap): void => {
    try {
      if (Object.keys(next).length === 0) {
        storage.removeItem(OPENER_PREFERENCE_STORAGE_KEY);
        notifyPreferenceChange(null);
      } else {
        const serialized = JSON.stringify(next);
        storage.setItem(OPENER_PREFERENCE_STORAGE_KEY, serialized);
        notifyPreferenceChange(serialized);
      }
    } catch {
      // Storage full or blocked — defaults simply stop applying.
    }
  };

  // BB's opener-preference atom subscribes to `storage` events; a synthetic
  // one updates an app that already loaded (the event normally fires only in
  // other tabs). Harmless no-op if BB changes the storage backend.
  const notifyPreferenceChange = (value: string | null): void => {
    try {
      window.dispatchEvent(
        new StorageEvent("storage", {
          key: OPENER_PREFERENCE_STORAGE_KEY,
          newValue: value,
          oldValue: null,
          storageArea: storage,
        }),
      );
    } catch {
      // Best effort only.
    }
  };

  // 1. Apply our pin as the default for extensions the client has not
  //    configured. Corrupt/foreign preference values are left untouched.
  const preferences = readPreferences();
  if (preferences !== null) {
    const result = applyDefaultPins(preferences, readState());
    if (result.changed) {
      writePreferences(result.preferences);
      writeState(result.state);
    }
  }

  // 2. Watch BB's "Default opener for .x files" menus: once the user opens
  //    the choice menu for one of our extensions, stop defaulting it here —
  //    their explicit choice (including "Automatic") always wins afterwards.
  //    Radix closes these menus on pointerdown, so a `click` never targets
  //    the menu item; listen for pointerdown instead (capture, on document,
  //    before any portal handler can run).
  const onSettingsMenuInteraction = (event: Event): void => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    const item = target.closest('[role="menuitem"]');
    if (item === null) return;
    const menu = item.closest('[role="menu"]');
    if (menu === null) return;
    // The menu itself carries no aria-label — its name is resolved through
    // the trigger button (aria-labelledby), whose label names the extension.
    const label = accessibleName(menu, (id) => document.getElementById(id));
    const extension = openerMenuExtension(label);
    if (extension === null || !isAutoPinnedExtension(extension)) return;
    const recorded = recordUserConfiguredExtension(readState(), extension);
    if (recorded.changed) {
      writeState(recorded.state);
    }
  };
  document.addEventListener("pointerdown", onSettingsMenuInteraction, true);

  return () => {
    document.removeEventListener("pointerdown", onSettingsMenuInteraction, true);
    // 3. Restore "automatic" for the pins we applied, so disabling or
    //    removing the plugin leaves BB's opener defaults as they were.
    const preferences = readPreferences();
    if (preferences === null) return;
    const result = restorePinnedOpeners(preferences, readState());
    if (result.changed) {
      writePreferences(result.preferences);
      writeState(result.state);
    }
  };
}

export default definePluginApp((app) => {
  app.slots.fileOpener({
    id: "openapi-docs",
    title: "OpenAPI docs (Redoc)",
    extensions: ["yaml", "yml", "json"],
    component: OpenApiViewer,
  });
  app.contentScripts.register({
    id: "default-openers",
    mount: mountDefaultOpenerScript,
  });
});
