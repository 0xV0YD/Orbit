# PR Folders MVP (Go + Browser Extension)

First iteration of a pull-request decluttering workflow:
- A Go API groups PRs into folder-like sections using configurable rules.
- A lightweight browser extension reads PR rows on GitHub and renders grouped, collapsible sections.
- Default behavior in the extension uses automatic dynamic grouping (draft -> label -> author).

## Why this iteration

This is optimized for speed of shipping and feedback:
- No GitHub App setup required.
- Works on top of existing GitHub PR list pages.
- Rules are plain JSON and easy to tweak.

## Project layout

- `cmd/prfolders`: API entrypoint.
- `internal/grouping`: Rule engine.
- `internal/httpapi`: HTTP handlers (`/healthz`, `/v1/rules`, `/v1/group`).
- `config/rules.sample.json`: Rule-file example.
- `web/extension`: Chrome-compatible MV3 extension.

## Run locally

1. Start API (defaults to built-in rules):

```bash
go run ./cmd/prfolders
```

2. Optional: use custom rules:

```bash
go run ./cmd/prfolders -rules ./config/rules.sample.json
```

3. Install extension as unpacked:
- Open `chrome://extensions`.
- Enable Developer mode.
- Click "Load unpacked".
- Select `web/extension`.

4. Open any GitHub PR list page like:
- `https://github.com/<org>/<repo>/pulls`

The extension hides the original row list and shows grouped folders.
Use "Show Original List" to toggle back.

## UI controls

- Theme: dark mode is default; switch to light mode from the panel button.
- Create folder: type a name and click `Add folder`.
- Drag and drop: drag any PR card and drop anywhere in a folder (header or body).
- Persistence: manual folder moves and custom folders are saved per repo in extension storage.
- Contrast styling: heading, PR number pills, and label chips are color-coded for better scanability.
- Separate filters: merge status, PR number, title, author, label, and branch each have dedicated controls.
- Suggestions: author, label, and branch fields show repo-specific suggestions from visible PR data.
- Utilities: `Collapse/Expand folders` and `Reset layout` actions.
- Merge order cues: cards show friendly order labels (`Merge First`, `Merge Next`, `Merge Later`, `Merge Last`), branch route (`head -> base`), and dependency hints (`Depends on`, `Unblocks`).
- Merge stage is inferred from visible branch chains on the PR list (example `C->A` before `A->B`).
- If branch refs are missing in list DOM, extension reads branch refs from PR HTML (`github.com/<org>/<repo>/pull/<n>`) as fallback.

## Rule format

`POST /v1/group` accepts rules in payload, otherwise server defaults are used.

```json
[
  {
    "name": "Interns",
    "priority": 100,
    "match": {
      "labels": ["intern", "intern-pr"],
      "authorRegex": "^intern-"
    }
  }
]
```

Supported match fields:
- `authors`: exact author usernames (case-insensitive)
- `authorRegex`: regex against author
- `labels`: any matching label
- `titleContains`: any matching substring
- `filePrefixes`: any changed file path prefix
- `draft`: `true` / `false`

Note: in this MVP extension, `changedFiles` are not scraped from the PR list page, so `filePrefixes` rules only work if your caller sends file paths explicitly.

Rule semantics:
- All configured fields inside one rule are ANDed.
- Values within a single field are ORed.
- Higher `priority` wins when `allowMultiple=false`.

## Dynamic auto mode

Extension now sends requests in auto mode by default:

```json
{
  "auto": true,
  "autoGroupBy": ["draft", "label", "author"],
  "autoMinSize": 1,
  "autoMaxGroups": 12
}
```

Auto behavior:
- `draft`: groups all draft PRs into `Drafts`
- `label`: groups by first visible label (`Label: <name>`)
- `author`: fallback groups by author (`Author: @<name>`)
- `Other`: unmatched/collapsed PRs

## API example

```bash
curl -s http://localhost:8080/v1/group \
  -H 'content-type: application/json' \
  -d '{
    "defaultGroup":"Other",
    "allowMultiple":false,
    "prs":[
      {"number":12,"title":"intern: docs update","author":"alice","labels":["intern"],"draft":false}
    ]
  }'
```

## Next iteration ideas

- Persist per-repo rules in extension storage.
- Add rule editor UI in extension popup/options.
- Pull changed file paths via GitHub API for accurate path-based grouping.
- Add team-based grouping by integrating GitHub GraphQL with token.
