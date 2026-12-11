---
name: openapi-viewer
description: "How the OpenAPI Viewer plugin renders .yaml/.yml/.json OpenAPI and Swagger specifications as Redoc API documentation in BB's side panel — when it opens automatically, how the default-opener pin works, and what to do when a spec does not render."
---

# OpenAPI Viewer

The **OpenAPI Viewer** plugin (id `openapi`) registers a `fileOpener` that
renders OpenAPI / Swagger specifications as navigable API documentation
(Redoc) in a side-panel tab.

## When it opens

Extensions: `.yaml`, `.yml`, `.json`. Opening such a file (from chat file
links, the panel's file search, or `bb thread open`) shows the plugin's
viewer, which reads the file and decides:

- The document **starts with `openapi:` (3.x) or `swagger:` (2.0) as its
  first key** (leading `#` comments are fine) → it renders with **Redoc**:
  searchable, navigable, with request/response schemas.
- Any other YAML/JSON (CI config, `package.json`, translation catalogs…)
  falls back to BB's **built-in preview** unchanged, so these files keep
  working as before; use the preview header's "Open in editor" (or
  right-click the file link → "Open with… → File Editor") to edit them.

Because several plugins can claim `.yaml`/`.json`, BB normally gives such
files to the first opener in slot order (the bundled File Editor). This
plugin therefore **pins itself as the default for `.yaml`/`.yml`/`.json`
in each client on startup** (a per-client preference BB stores in
localStorage under `bb.fileOpenerByExtension`).

- The pin only supplies a **default**: it is applied only when the client
  has no explicit choice for that extension yet.
- The moment you open **Settings → Files → File openers** and pick anything
  (including "Automatic") for `.yaml`, `.yml`, or `.json`, the plugin stops
  managing that extension in that client — your choice always wins.
- Disabling or removing the plugin restores the previous automatic
  behavior for the pins it applied.

Redoc follows BB's light/dark code theme.

## Controls

- **Docs / Source** — switch between the rendered documentation and the
  raw spec text (BB's syntax-highlighted source viewer).
- The chip in the toolbar shows the spec's `info.title` and version.
- **Reload** (circular-arrow button) re-reads the file from disk.

## Rules and limits

- Works on live files only (workspace, host, or thread-storage sources).
  Git-revision snapshots and deleted files always use BB's built-in
  preview — that is BB's `fileOpener` contract.
- Files are read through the plugin's server RPC with `bb.sdk.files`;
  only UTF-8 text up to 8 MB is rendered, anything else falls back.
- No settings, no network access: parsing and rendering are fully local.

## When a spec does not render

- The file opens as the built-in preview → it does not start with
  `openapi:`/`swagger:`. For a spec that really puts another key first,
  use right-click on its file link → **Open with… → OpenAPI docs (Redoc)**.
- The file opens in the File Editor → the client's pin was changed:
  Settings → Files → File openers → pick "OpenAPI docs (Redoc)" for that
  extension (the plugin will respect that choice and not re-pin it).
- Redoc shows its own parse error inside the tab → the document declares
  an OpenAPI version but does not validate; check the Source view.
