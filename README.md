# bb-plugin-openapi

A [BB](https://getbb.app) plugin that opens OpenAPI / Swagger
specifications (`.yaml`, `.yml`, `.json`) as rendered API documentation
(Redoc) in BB's side panel.

A file renders as documentation when it **starts with `openapi:` (3.x) or
`swagger:` (2.0) as its first key**; every other YAML/JSON file falls back
to BB's built-in preview. Because contested extensions would otherwise go
to the bundled File Editor, the plugin pins itself as the per-client
default for `.yaml`/`.yml`/`.json` on startup — without touching any
extension the user configured explicitly (Settings → Files →
File openers always wins; the pin is restored when the plugin is disabled).

## Layout

- `server.ts` — backend factory; one RPC `read({ path, source })` that
  resolves a file-opener target and reads the file through `bb.sdk.files`.
- `app.tsx` — the `fileOpener` registration, the Redoc viewer (docs /
  source toggle, BB light/dark support, fallback to BB's preview), and the
  `default-openers` content script that applies the opener pin.
- `lib/spec.ts` — pure OpenAPI detection and parsing (first-key rule).
- `lib/default-opener.ts` — pure pin policy (apply / respect user choice /
  restore), over BB's `bb.fileOpenerByExtension` localStorage map.
- `lib/resolve.ts` — pure path helpers for the opener's `{path, source}`.

## Develop

```
npm install
bb plugin build     # or: bb plugin dev (live reload once installed)
bb plugin install .
```

Tests: `npx vitest run`
