import { describe, expect, it } from "vitest";
import {
  accessibleName,
  applyDefaultPins,
  isAutoPinnedExtension,
  openerMenuExtension,
  parseOpenerDefaultState,
  parseOpenerPreferenceMap,
  recordUserConfiguredExtension,
  restorePinnedOpeners,
  OPENAPI_OPENER_KEY,
  type OpenerDefaultState,
  type OpenerPreferenceMap,
} from "./default-opener";

const EMPTY_STATE: OpenerDefaultState = { applied: [], userConfigured: [] };

describe("parseOpenerPreferenceMap", () => {
  it("treats an absent value as an empty map", () => {
    expect(parseOpenerPreferenceMap(null)).toEqual({});
    expect(parseOpenerPreferenceMap("")).toEqual({});
  });

  it("parses a plain map and drops non-string values", () => {
    expect(
      parseOpenerPreferenceMap('{"yaml":"openapi:openapi-docs","x":1}'),
    ).toEqual({ yaml: "openapi:openapi-docs" });
  });

  it("refuses corrupt or non-object values", () => {
    expect(parseOpenerPreferenceMap("{not json")).toBeNull();
    expect(parseOpenerPreferenceMap("[1,2]")).toBeNull();
    expect(parseOpenerPreferenceMap('"a string"')).toBeNull();
    expect(parseOpenerPreferenceMap("null")).toBeNull();
  });
});

describe("parseOpenerDefaultState", () => {
  it("defaults to empty state", () => {
    expect(parseOpenerDefaultState(null)).toEqual(EMPTY_STATE);
    expect(parseOpenerDefaultState("{bad")).toEqual(EMPTY_STATE);
    expect(parseOpenerDefaultState('{"applied":"nope"}')).toEqual(EMPTY_STATE);
  });

  it("keeps string entries and dedupes", () => {
    expect(
      parseOpenerDefaultState('{"applied":["yaml","yaml"],"userConfigured":[1,"json"]}'),
    ).toEqual({ applied: ["yaml"], userConfigured: ["json"] });
  });
});

describe("applyDefaultPins", () => {
  it("pins every absent extension", () => {
    const result = applyDefaultPins({}, EMPTY_STATE);
    expect(result.changed).toBe(true);
    expect(result.preferences).toEqual({
      yaml: OPENAPI_OPENER_KEY,
      yml: OPENAPI_OPENER_KEY,
      json: OPENAPI_OPENER_KEY,
    });
    expect(result.state.applied).toEqual(["yaml", "yml", "json"]);
  });

  it("never overwrites an existing pin", () => {
    const preferences: OpenerPreferenceMap = { yaml: "monaco-editor:editor" };
    const result = applyDefaultPins(preferences, EMPTY_STATE);
    expect(result.preferences.yaml).toBe("monaco-editor:editor");
    expect(result.preferences.yml).toBe(OPENAPI_OPENER_KEY);
    expect(result.state.applied).toEqual(["yml", "json"]);
  });

  it("skips extensions the user configured through settings", () => {
    const state: OpenerDefaultState = { applied: [], userConfigured: ["json"] };
    const result = applyDefaultPins({}, state);
    expect(result.preferences.json).toBeUndefined();
    expect(result.preferences.yaml).toBe(OPENAPI_OPENER_KEY);
  });

  it("is a no-op when everything is pinned", () => {
    const preferences: OpenerPreferenceMap = {
      yaml: OPENAPI_OPENER_KEY,
      yml: OPENAPI_OPENER_KEY,
      json: OPENAPI_OPENER_KEY,
    };
    const result = applyDefaultPins(preferences, {
      applied: ["yaml", "yml", "json"],
      userConfigured: [],
    });
    expect(result.changed).toBe(false);
    expect(result.preferences).toBe(preferences);
  });
});

describe("restorePinnedOpeners", () => {
  it("removes only the pins the plugin applied", () => {
    const preferences: OpenerPreferenceMap = {
      yaml: OPENAPI_OPENER_KEY,
      yml: "monaco-editor:editor",
      json: OPENAPI_OPENER_KEY,
    };
    const state: OpenerDefaultState = {
      applied: ["yaml", "json"],
      userConfigured: [],
    };
    const result = restorePinnedOpeners(preferences, state);
    expect(result.changed).toBe(true);
    expect(result.preferences).toEqual({ yml: "monaco-editor:editor" });
    expect(result.state.applied).toEqual([]);
  });

  it("is a no-op with nothing applied", () => {
    const result = restorePinnedOpeners({ yaml: "x" }, EMPTY_STATE);
    expect(result.changed).toBe(false);
    expect(result.preferences).toEqual({ yaml: "x" });
  });

  it("survives a full round trip", () => {
    const applied = applyDefaultPins({}, EMPTY_STATE);
    const restored = restorePinnedOpeners(applied.preferences, applied.state);
    expect(restored.preferences).toEqual({});
  });
});

describe("recordUserConfiguredExtension", () => {
  it("records a valid extension once", () => {
    const first = recordUserConfiguredExtension(EMPTY_STATE, "yaml");
    expect(first.changed).toBe(true);
    const second = recordUserConfiguredExtension(first.state, "yaml");
    expect(second.changed).toBe(false);
    expect(first.state.userConfigured).toEqual(["yaml"]);
  });

  it("refuses malformed extensions", () => {
    expect(recordUserConfiguredExtension(EMPTY_STATE, "YAML").changed).toBe(false);
    expect(recordUserConfiguredExtension(EMPTY_STATE, "").changed).toBe(false);
    expect(recordUserConfiguredExtension(EMPTY_STATE, "a b").changed).toBe(false);
  });
});

describe("openerMenuExtension", () => {
  it("extracts the extension from BB's settings menu label", () => {
    expect(openerMenuExtension("Default opener for .yaml files")).toBe("yaml");
    expect(openerMenuExtension("Default opener for .tar-gz files")).toBe("tar-gz");
  });

  it("ignores other menus", () => {
    expect(openerMenuExtension("Open with")).toBeNull();
    expect(openerMenuExtension("")).toBeNull();
    expect(openerMenuExtension("Default opener for .yaml files extra")).toBeNull();
  });
});

describe("accessibleName", () => {
  const byId = (elements: Record<string, Element>) => (id: string) =>
    elements[id] ?? null;

  it("resolves the label through aria-labelledby references", () => {
    const trigger = {
      getAttribute: (name: string) =>
        name === "aria-label" ? "Default opener for .yaml files" : null,
      textContent: "OpenAPI docs (Redoc) (openapi)",
    } as unknown as Element;
    const menu = {
      getAttribute: (name: string) =>
        name === "aria-labelledby" ? "menu-trigger" : null,
      textContent: "",
    } as unknown as Element;
    expect(accessibleName(menu, byId({ "menu-trigger": trigger }))).toBe(
      "Default opener for .yaml files",
    );
  });

  it("falls back to aria-label then text content", () => {
    const labelled = {
      getAttribute: (name: string) =>
        name === "aria-label" ? "Own label" : null,
      textContent: "",
    } as unknown as Element;
    expect(accessibleName(labelled, byId({}))).toBe("Own label");

    const textual = {
      getAttribute: () => null,
      textContent: "Fallback text",
    } as unknown as Element;
    expect(accessibleName(textual, byId({}))).toBe("Fallback text");
  });

  it("ignores labelledby references that do not resolve", () => {
    const menu = {
      getAttribute: (name: string) =>
        name === "aria-labelledby" ? "missing-id" : null,
      textContent: "Text name",
    } as unknown as Element;
    expect(accessibleName(menu, byId({}))).toBe("Text name");
  });
});

describe("isAutoPinnedExtension", () => {
  it("matches exactly the registered extensions", () => {
    expect(isAutoPinnedExtension("yaml")).toBe(true);
    expect(isAutoPinnedExtension("yml")).toBe(true);
    expect(isAutoPinnedExtension("json")).toBe(true);
    expect(isAutoPinnedExtension("puml")).toBe(false);
    expect(isAutoPinnedExtension("YaML")).toBe(false);
  });
});
