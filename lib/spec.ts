// Pure OpenAPI document parsing and detection, shared by app.tsx and the
// tests. No BB imports here so the module stays trivially testable.
import { load as loadYaml } from "js-yaml";

export type ParsedSpec = {
  /** The parsed specification document, passed straight to Redoc. */
  document: Record<string, unknown>;
  /** "openapi" or "swagger" — the detected top-level spec marker. */
  flavor: "openapi" | "swagger";
  /** The marker's value as a string ("3.0.3", "3.1", "2.0", …). */
  version: string;
  /** Best-effort info block fields for the toolbar chip. */
  info: { title: string; version: string };
};

export type ParseOutcome =
  | { kind: "spec"; spec: ParsedSpec }
  | { kind: "not-spec"; reason: string };

/**
 * Parse file content and decide whether it is an OpenAPI / Swagger document.
 *
 * A spec is recognized when the document's FIRST top-level key is the
 * `openapi:` (3.x) or `swagger:` (2.0) version marker — the way real specs
 * are written. Documents that merely mention `openapi` somewhere, or list
 * another key first, are reported as `not-spec`, which app.tsx renders
 * through BB's built-in preview via the `Original` component.
 */
export function parseOpenApiDocument(
  content: string,
  isJson: boolean,
): ParseOutcome {
  let document: unknown;
  try {
    document = isJson ? JSON.parse(content) : loadYaml(content);
  } catch (error) {
    return {
      kind: "not-spec",
      reason: error instanceof Error ? error.message : "Could not parse the file.",
    };
  }
  if (
    document === null ||
    typeof document !== "object" ||
    Array.isArray(document)
  ) {
    return { kind: "not-spec", reason: "The document is not a YAML/JSON object." };
  }
  const record = document as Record<string, unknown>;
  // js-yaml and JSON.parse preserve mapping key order, so the first key is
  // the first line of the document (leading comments are not keys).
  const firstKey = Object.keys(record)[0];
  const flavor =
    firstKey === "openapi" || firstKey === "swagger" ? firstKey : null;
  if (flavor === null) {
    return {
      kind: "not-spec",
      reason: "The document does not start with an `openapi:` or `swagger:` version marker.",
    };
  }
  const rawVersion = record[firstKey];
  // YAML parses `openapi: 3.1` as a number and `openapi: 3.0.3` as a string;
  // accept both but refuse other shapes so random values never match.
  if (typeof rawVersion !== "string" && typeof rawVersion !== "number") {
    return { kind: "not-spec", reason: `The \`${flavor}\` value is not a version.` };
  }
  const version = String(rawVersion).trim();
  if (!/^\d+\.\d+(\.\d+)?([-.+][0-9A-Za-z.-]+)?$/.test(version)) {
    return { kind: "not-spec", reason: `The \`${flavor}\` value is not a spec version.` };
  }
  const info = readInfo(record.info);
  return {
    kind: "spec",
    spec: { document: record, flavor, version, info },
  };
}

function readInfo(info: unknown): ParsedSpec["info"] {
  if (info === null || typeof info !== "object" || Array.isArray(info)) {
    return { title: "", version: "" };
  }
  const record = info as Record<string, unknown>;
  return {
    title: typeof record.title === "string" ? record.title : "",
    version: typeof record.version === "string" ? record.version : "",
  };
}

/** Whether `path` should be parsed as JSON rather than YAML. */
export function isJsonPath(path: string): boolean {
  return path.toLowerCase().endsWith(".json");
}
