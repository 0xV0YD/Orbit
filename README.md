# Orbit

Orbit is an open source workflow tool that makes large GitHub pull request queues easier to review.

It has two parts:
- A Go backend API that groups PRs using rule-based or auto grouping.
- A Chrome extension that transforms the GitHub `/pulls` page into a folder/kanban style dashboard.

## What it solves

When repositories have many open PRs, the default list gets noisy. Orbit helps you:
- Separate PRs into logical folders.
- Drag and drop PRs between folders for triage.
- Filter by merge status, PR number, title, author, label, and branch.
- Visualize merge order hints for branch dependency chains.

## Key features

- Dark mode by default, with light mode toggle.
- Glassmorphism dashboard UI with high-contrast PR cards.
- Dynamic auto-grouping (`draft -> label -> author`) out of the box.
- Custom folder creation and per-repo saved layout.
- Branch route and merge-order badges (`Merge First`, `Merge Next`, `Merge Later`, `Merge Last`).
- Backend fallback-safe API with CORS handling and JSON validation.

## Tech stack

- Go 1.22
- Chrome Extension Manifest V3
- Vanilla JavaScript + CSS (no framework)

## Project structure

- `cmd/prfolders`: app entrypoint.
- `internal/grouping`: grouping engine and types.
- `internal/httpapi`: API handlers and auto-group HTTP logic.
- `config/rules.sample.json`: sample custom rules.
- `web/extension`: extension files (`manifest.json`, `content.js`, `styles.css`).

## Setup

### 1. Prerequisites

- Go 1.22+
- Google Chrome (or Chromium-based browser with extension developer mode)

### 2. Start backend API

From project root:

```bash
go run ./cmd/prfolders
```

Backend starts on `http://localhost:8080`.

Optional: run with custom rules file:

```bash
go run ./cmd/prfolders -rules ./config/rules.sample.json
```

### 3. Load extension in Chrome

1. Open `chrome://extensions`.
2. Enable `Developer mode`.
3. Click `Load unpacked`.
4. Select `web/extension` (not project root).

### 4. Open a GitHub PR list page

Go to:

`https://github.com/<owner>/<repo>/pulls`

You should see the Orbit dashboard injected above the PR list.

## How to use

- Create folder: enter folder name and click `Add folder`.
- Drag and drop: move PR cards into any folder area.
- Filters: use separate controls for merge status, PR number, title, author, label, branch.
- Search suggestions: author/label/branch fields provide suggestions based on visible PR data.
- Toggle original list: click `Show original` to switch back to native GitHub list.
- Theme: use theme toggle (`Dark` default).

## API endpoints

- `GET /healthz`: health check.
- `GET /v1/rules`: returns server default rules.
- `POST /v1/group`: groups PRs based on rules or auto mode.

Example request:

```bash
curl -s http://localhost:8080/v1/group \
  -H 'content-type: application/json' \
  -d '{
    "defaultGroup":"Other",
    "auto": true,
    "autoGroupBy":["draft","label","author"],
    "prs":[
      {"number":12,"title":"docs: update onboarding","author":"alice","labels":["docs"],"draft":false}
    ]
  }'
```

## Rule-based grouping

`/v1/group` can accept rules in request payload:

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
- `authors`
- `authorRegex`
- `labels`
- `titleContains`
- `filePrefixes`
- `draft`

## Development

Run tests:

```bash
go test ./...
```

Format Go code:

```bash
gofmt -w ./cmd ./internal
```

## Troubleshooting

- `Manifest file is missing or unreadable`:
  You loaded the wrong folder. Load `web/extension`.
- Extension updates not visible:
  Reload extension in `chrome://extensions`, then hard refresh GitHub page.
- `Branch route unavailable` on many cards:
  Some repos/pages block extra PR fetches; UI falls back to visible list data.
- Backend unreachable warning in extension:
  Ensure Go server is running on `http://localhost:8080`.

## License

Add your preferred open source license (MIT/Apache-2.0) in a `LICENSE` file.
