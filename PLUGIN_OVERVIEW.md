## What you get

Open an OpenAPI or Swagger specification in BB's side panel and read it as
documentation instead of raw YAML: a searchable navigation sidebar, one
section per operation with parameters, request bodies, and response schemas.
Switch to the Source tab for the syntax-highlighted spec, and back to the
docs without losing your place.

Any `.yaml`, `.yml`, or `.json` file works: a document that starts with
`openapi:` or `swagger:` as its first key renders as documentation, and
anything else - CI configs, `package.json`, translation catalogs - falls
back to BB's built-in preview, so nothing you open today changes behavior.

## How it works

- The file is read through the BB files API, so it opens wherever the file
  lives: a project workspace, another machine, or thread storage.
- Detection is content-based: the first key of the document decides. A
  spec-like file that lists another key first still opens in the built-in
  preview; use the right-click "Open with" menu for a one-off render.
- The viewer sets itself as the default for the three extensions in each
  client. The moment you pick anything in Settings - Files - File openers,
  including "Automatic", the plugin stops managing that extension there, and
  disabling the plugin restores the previous defaults.
- The docs follow BB's light and dark theme.

## Requirements

Parsing and rendering run locally inside the plugin; no external service,
API key, or account. Spec files must be UTF-8 text and at most 8 MB.
