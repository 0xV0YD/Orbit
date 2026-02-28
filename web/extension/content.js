(() => {
  const API_URL = "http://localhost:8080/v1/group";
  const ROOT_ID = "pr-folders-root";
  const STORAGE_PREFIX = "prfolders_state:";

  const DEFAULT_STATE = {
    theme: "dark",
    customFolders: [],
    assignments: {},
  };
  const STAGE_COLORS = [
    "#22d3ee",
    "#38bdf8",
    "#60a5fa",
    "#818cf8",
    "#a78bfa",
    "#f472b6",
    "#fb7185",
    "#f59e0b",
  ];

  function defaultFilters() {
    return {
      mode: "all",
      prNumber: "",
      title: "",
      author: "",
      label: "",
      branch: "",
    };
  }

  const appState = {
    repoKey: "",
    rows: [],
    groups: new Map(),
    order: [],
    mergeInfo: new Map(),
    baseFolderByPR: new Map(),
    uiState: {
      showOriginal: false,
      warning: "",
      filters: defaultFilters(),
      expandFolders: true,
    },
    suggestions: {
      authors: [],
      labels: [],
      branches: [],
    },
    settings: { ...DEFAULT_STATE },
  };
  const branchRouteCache = new Map();

  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  function canUseStorage() {
    return typeof chrome !== "undefined" && !!(chrome.storage && chrome.storage.local);
  }

  function getRepoKey() {
    const m = window.location.pathname.match(/^\/([^/]+)\/([^/]+)\/pulls/);
    if (!m) return "";
    return `${m[1]}/${m[2]}`;
  }

  function getRepoContext() {
    const m = window.location.pathname.match(/^\/([^/]+)\/([^/]+)\/pulls/);
    if (!m) return null;
    return { owner: m[1], repo: m[2], key: `${m[1]}/${m[2]}` };
  }

  function normalizeFolderName(raw) {
    return String(raw || "").trim().replace(/\s+/g, " ").slice(0, 48);
  }

  function normalizeState(saved) {
    const out = {
      theme: saved && saved.theme === "light" ? "light" : "dark",
      customFolders: [],
      assignments: {},
    };

    if (saved && Array.isArray(saved.customFolders)) {
      const seen = new Set();
      for (const item of saved.customFolders) {
        const name = normalizeFolderName(item);
        if (!name) continue;
        const key = name.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        out.customFolders.push(name);
      }
    }

    if (saved && saved.assignments && typeof saved.assignments === "object") {
      for (const [key, value] of Object.entries(saved.assignments)) {
        const number = Number(key);
        const folder = normalizeFolderName(value);
        if (!Number.isFinite(number) || number <= 0 || !folder) continue;
        out.assignments[String(number)] = folder;
      }
    }

    return out;
  }

  function stateKey(repoKey) {
    return STORAGE_PREFIX + repoKey;
  }

  async function readSettings(repoKey) {
    if (!repoKey || !canUseStorage()) return { ...DEFAULT_STATE };

    return new Promise((resolve) => {
      chrome.storage.local.get([stateKey(repoKey)], (items) => {
        const saved = items[stateKey(repoKey)] || DEFAULT_STATE;
        resolve(normalizeState(saved));
      });
    });
  }

  async function writeSettings() {
    if (!appState.repoKey || !canUseStorage()) return;
    const payload = {
      theme: appState.settings.theme,
      customFolders: appState.settings.customFolders,
      assignments: appState.settings.assignments,
    };

    return new Promise((resolve) => {
      chrome.storage.local.set({ [stateKey(appState.repoKey)]: payload }, () => resolve());
    });
  }

  function stageColor(stage) {
    const normalized = Math.max(1, Number(stage) || 1);
    return STAGE_COLORS[(normalized - 1) % STAGE_COLORS.length];
  }

  function mergeOrderLabel(stage, maxStage) {
    const s = Math.max(1, Number(stage) || 1);
    const max = Math.max(1, Number(maxStage) || 1);
    if (max <= 1) return "Ready to Merge";
    if (s === 1) return "Merge First";
    if (s === 2) return "Merge Next";
    if (s >= max) return "Merge Last";
    return "Merge Later";
  }

  function hexToRGBA(hex, alpha) {
    const safeHex = String(hex || "").replace("#", "").trim();
    if (!/^[0-9a-fA-F]{6}$/.test(safeHex)) return `rgba(56, 189, 248, ${alpha})`;
    const r = Number.parseInt(safeHex.slice(0, 2), 16);
    const g = Number.parseInt(safeHex.slice(2, 4), 16);
    const b = Number.parseInt(safeHex.slice(4, 6), 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }

  function hashText(text) {
    let hash = 0;
    const input = String(text || "");
    for (let i = 0; i < input.length; i += 1) {
      hash = (hash << 5) - hash + input.charCodeAt(i);
      hash |= 0;
    }
    return Math.abs(hash);
  }

  function labelTone(text) {
    const h = hashText(text) % 360;
    if (appState.settings.theme === "light") {
      return {
        border: `hsla(${h}, 72%, 40%, 0.55)`,
        bg: `hsla(${h}, 78%, 94%, 0.95)`,
        fg: `hsl(${h}, 80%, 23%)`,
      };
    }
    return {
      border: `hsla(${h}, 85%, 63%, 0.55)`,
      bg: `hsla(${h}, 68%, 24%, 0.50)`,
      fg: `hsl(${h}, 92%, 76%)`,
    };
  }

  function normalizeBranchLabel(raw) {
    const text = String(raw || "").trim();
    if (!text) return "";
    const plain = text.replace(/\s+/g, " ");
    const lastColon = plain.lastIndexOf(":");
    return lastColon > 0 ? plain.slice(lastColon + 1).trim() : plain;
  }

  function branchKey(raw) {
    return normalizeBranchLabel(raw).toLowerCase();
  }

  function branchFromHref(href) {
    const m = String(href || "").match(/\/tree\/([^?#]+)/);
    if (!m) return "";
    try {
      return decodeURIComponent(m[1]);
    } catch (_err) {
      return m[1];
    }
  }

  function extractBranches(row) {
    const treeLinks = Array.from(row.querySelectorAll("a[href*='/tree/']"));
    if (treeLinks.length >= 2) {
      const baseRaw = normalizeBranchLabel(treeLinks[0].textContent) || normalizeBranchLabel(branchFromHref(treeLinks[0].getAttribute("href")));
      const headRaw = normalizeBranchLabel(treeLinks[1].textContent) || normalizeBranchLabel(branchFromHref(treeLinks[1].getAttribute("href")));
      if (baseRaw && headRaw) {
        return {
          baseBranch: baseRaw,
          headBranch: headRaw,
          baseBranchKey: branchKey(baseRaw),
          headBranchKey: branchKey(headRaw),
        };
      }
    }

    const text = (row.textContent || "").replace(/\s+/g, " ");
    const m = text.match(/into\s+([^\s]+)\s+from\s+([^\s]+)/i);
    if (m) {
      const baseRaw = normalizeBranchLabel(m[1]);
      const headRaw = normalizeBranchLabel(m[2]);
      return {
        baseBranch: baseRaw,
        headBranch: headRaw,
        baseBranchKey: branchKey(baseRaw),
        headBranchKey: branchKey(headRaw),
      };
    }

    return {
      baseBranch: "",
      headBranch: "",
      baseBranchKey: "",
      headBranchKey: "",
    };
  }

  function applyBranchRoute(pr, headRaw, baseRaw) {
    const head = normalizeBranchLabel(headRaw);
    const base = normalizeBranchLabel(baseRaw);
    if (!head || !base) return false;
    pr.headBranch = head;
    pr.baseBranch = base;
    pr.headBranchKey = branchKey(head);
    pr.baseBranchKey = branchKey(base);
    return true;
  }

  function hasBranchRoute(pr) {
    return Boolean(pr && pr.headBranchKey && pr.baseBranchKey);
  }

  function extractBranchFromPRHTML(html) {
    const text = String(html || "");
    if (!text) return null;

    const doc = new DOMParser().parseFromString(text, "text/html");

    const baseRefNode =
      doc.querySelector(".base-ref") ||
      doc.querySelector(".commit-ref.base-ref") ||
      doc.querySelector("[data-testid='base-ref-link']");
    const headRefNode =
      doc.querySelector(".head-ref") ||
      doc.querySelector(".commit-ref.head-ref") ||
      doc.querySelector("[data-testid='head-ref-link']");

    const baseFromDOM = normalizeBranchLabel(baseRefNode ? baseRefNode.textContent : "");
    const headFromDOM = normalizeBranchLabel(headRefNode ? headRefNode.textContent : "");
    if (headFromDOM && baseFromDOM) {
      return { head: headFromDOM, base: baseFromDOM };
    }

    const treeLinks = Array.from(doc.querySelectorAll("a[href*='/tree/']"));
    if (treeLinks.length >= 2) {
      const baseRaw = normalizeBranchLabel(treeLinks[0].textContent) || normalizeBranchLabel(branchFromHref(treeLinks[0].getAttribute("href")));
      const headRaw = normalizeBranchLabel(treeLinks[1].textContent) || normalizeBranchLabel(branchFromHref(treeLinks[1].getAttribute("href")));
      if (headRaw && baseRaw) {
        return { head: headRaw, base: baseRaw };
      }
    }

    const headMatch = text.match(/"headRefName":"([^"]+)"/);
    const baseMatch = text.match(/"baseRefName":"([^"]+)"/);
    const head = headMatch ? headMatch[1] : "";
    const base = baseMatch ? baseMatch[1] : "";
    if (head && base) {
      return { head, base };
    }

    const routeMatch = text.match(/into\s+<[^>]*>\s*([^<\s]+)\s*<\/[^>]+>\s+from\s+<[^>]*>\s*([^<\s]+)\s*<\/[^>]+>/i);
    if (routeMatch) {
      return { base: routeMatch[1], head: routeMatch[2] };
    }

    return null;
  }

  async function fetchPRBranchRouteFromHTML(owner, repo, number) {
    const endpoint = `https://github.com/${owner}/${repo}/pull/${number}`;
    let response;
    try {
      response = await fetch(endpoint, {
        method: "GET",
        credentials: "include",
      });
    } catch (_err) {
      return { ok: false, status: 0, reason: "html_network" };
    }

    if (!response.ok) {
      return { ok: false, status: response.status, reason: "html_http" };
    }

    let html = "";
    try {
      html = await response.text();
    } catch (_err) {
      return { ok: false, status: response.status, reason: "html_text" };
    }

    const route = extractBranchFromPRHTML(html);
    if (!route || !route.head || !route.base) {
      return { ok: false, status: response.status, reason: "html_missing" };
    }

    return { ok: true, status: response.status, head: route.head, base: route.base, source: "html" };
  }

  async function enrichMissingBranchRoutes(rows) {
    const repo = getRepoContext();
    if (!repo) {
      return { requested: 0, resolved: 0, failed: 0, blocked: false };
    }

    const missing = rows.filter((item) => !hasBranchRoute(item.pr));
    if (missing.length === 0) {
      return { requested: 0, resolved: 0, failed: 0, blocked: false };
    }

    let resolved = 0;
    let failed = 0;
    let blocked = false;
    let index = 0;
    const maxWorkers = Math.min(4, missing.length);

    async function worker() {
      while (index < missing.length) {
        const current = missing[index];
        index += 1;

        const cacheKey = `${repo.key}#${current.pr.number}`;
        const cached = branchRouteCache.get(cacheKey);
        if (cached && applyBranchRoute(current.pr, cached.head, cached.base)) {
          resolved += 1;
          continue;
        }

        const fetched = await fetchPRBranchRouteFromHTML(repo.owner, repo.repo, current.pr.number);

        if (!fetched.ok) {
          failed += 1;
          continue;
        }

        branchRouteCache.set(cacheKey, { head: fetched.head, base: fetched.base, source: fetched.source });
        if (applyBranchRoute(current.pr, fetched.head, fetched.base)) {
          resolved += 1;
        } else {
          failed += 1;
        }
      }
    }

    await Promise.all(Array.from({ length: maxWorkers }, () => worker()));
    return { requested: missing.length, resolved, failed, blocked };
  }

  function computeMergeMetadata(prs) {
    const metadata = new Map();
    const all = Array.isArray(prs) ? prs : [];

    for (const pr of all) {
      metadata.set(pr.number, {
        stage: null,
        dependsOn: [],
        unblocks: [],
        cyclic: false,
        hasBranch: Boolean(pr.headBranch && pr.baseBranch),
        headBranch: pr.headBranch || "",
        baseBranch: pr.baseBranch || "",
      });
    }

    const valid = all.filter((pr) => pr.headBranchKey && pr.baseBranchKey);
    const dependsOn = new Map();
    const unblocks = new Map();
    const indegree = new Map();
    const stage = new Map();

    for (const pr of valid) {
      dependsOn.set(pr.number, new Set());
      unblocks.set(pr.number, new Set());
      indegree.set(pr.number, 0);
      stage.set(pr.number, 1);
    }

    for (const current of valid) {
      for (const other of valid) {
        if (current.number === other.number) continue;
        // Example: C->A must merge before A->B.
        if (current.headBranchKey === other.baseBranchKey) {
          dependsOn.get(current.number).add(other.number);
          unblocks.get(other.number).add(current.number);
        }
      }
    }

    for (const [number, deps] of dependsOn.entries()) {
      indegree.set(number, deps.size);
    }

    const queue = Array.from(indegree.entries())
      .filter(([, degree]) => degree === 0)
      .map(([number]) => number)
      .sort((a, b) => a - b);

    let processed = 0;
    while (queue.length > 0) {
      const number = queue.shift();
      processed++;
      for (const next of unblocks.get(number) || []) {
        const nextStage = Math.max(stage.get(next) || 1, (stage.get(number) || 1) + 1);
        stage.set(next, nextStage);
        indegree.set(next, (indegree.get(next) || 0) - 1);
        if (indegree.get(next) === 0) queue.push(next);
      }
      queue.sort((a, b) => a - b);
    }

    if (processed < valid.length) {
      const maxStage = Math.max(1, ...Array.from(stage.values()));
      for (const [number, degree] of indegree.entries()) {
        if (degree <= 0) continue;
        stage.set(number, maxStage + 1);
        const info = metadata.get(number);
        if (info) info.cyclic = true;
      }
    }

    for (const pr of valid) {
      const info = metadata.get(pr.number);
      if (!info) continue;
      info.stage = stage.get(pr.number) || 1;
      info.dependsOn = Array.from(dependsOn.get(pr.number) || []).sort((a, b) => a - b);
      info.unblocks = Array.from(unblocks.get(pr.number) || []).sort((a, b) => a - b);
    }

    return metadata;
  }

  function maxMergeStage() {
    let max = 1;
    for (const info of appState.mergeInfo.values()) {
      if (info && Number.isFinite(info.stage)) {
        max = Math.max(max, info.stage);
      }
    }
    return max;
  }

  function collectSuggestions(prs) {
    const authors = new Set();
    const labels = new Set();
    const branches = new Set();

    for (const pr of prs || []) {
      const author = String(pr.author || "").trim();
      if (author && author !== "unknown") authors.add(author);

      for (const lbl of pr.labels || []) {
        const label = String(lbl || "").trim();
        if (label) labels.add(label);
      }

      const head = String(pr.headBranch || "").trim();
      const base = String(pr.baseBranch || "").trim();
      if (head) branches.add(head);
      if (base) branches.add(base);
      if (head && base) branches.add(`${head} -> ${base}`);
    }

    appState.suggestions = {
      authors: Array.from(authors).sort((a, b) => a.localeCompare(b)),
      labels: Array.from(labels).sort((a, b) => a.localeCompare(b)),
      branches: Array.from(branches).sort((a, b) => a.localeCompare(b)),
    };
  }

  function normalizeFilterText(value) {
    return String(value || "").trim().toLowerCase();
  }

  function isFilterActive() {
    const f = appState.uiState.filters;
    return (
      f.mode !== "all" ||
      normalizeFilterText(f.prNumber) !== "" ||
      normalizeFilterText(f.title) !== "" ||
      normalizeFilterText(f.author) !== "" ||
      normalizeFilterText(f.label) !== "" ||
      normalizeFilterText(f.branch) !== ""
    );
  }

  function matchesMode(mergeInfo, mode) {
    if (mode === "all") return true;
    if (mode === "first") return Boolean(mergeInfo && Number(mergeInfo.stage) === 1);
    if (mode === "blocked") return Boolean(mergeInfo && Array.isArray(mergeInfo.dependsOn) && mergeInfo.dependsOn.length > 0);
    if (mode === "missing") return !(mergeInfo && mergeInfo.hasBranch);
    return true;
  }

  function matchesFieldFilters(pr, mergeInfo, filters) {
    const prNumber = normalizeFilterText(filters.prNumber).replace(/^#/, "");
    if (prNumber && !String(pr.number || "").includes(prNumber)) return false;

    const title = normalizeFilterText(filters.title);
    if (title && !String(pr.title || "").toLowerCase().includes(title)) return false;

    const author = normalizeFilterText(filters.author);
    if (author && !String(pr.author || "").toLowerCase().includes(author)) return false;

    const label = normalizeFilterText(filters.label);
    if (label) {
      const match = (pr.labels || []).some((lbl) => String(lbl || "").toLowerCase().includes(label));
      if (!match) return false;
    }

    const branch = normalizeFilterText(filters.branch);
    if (branch) {
      const head = String(pr.headBranch || "").toLowerCase();
      const base = String(pr.baseBranch || "").toLowerCase();
      const route = mergeInfo && mergeInfo.hasBranch ? `${head} -> ${base}` : `${head} ${base}`;
      if (!head.includes(branch) && !base.includes(branch) && !route.includes(branch)) return false;
    }

    return true;
  }

  function prVisible(pr) {
    const mergeInfo = appState.mergeInfo.get(pr.number);
    const filters = appState.uiState.filters;
    return matchesMode(mergeInfo, filters.mode) && matchesFieldFilters(pr, mergeInfo, filters);
  }

  function countVisiblePRs() {
    let total = 0;
    let visible = 0;
    const seen = new Set();
    for (const prs of appState.groups.values()) {
      for (const pr of prs) {
        if (seen.has(pr.number)) continue;
        seen.add(pr.number);
        total += 1;
        if (prVisible(pr)) visible += 1;
      }
    }
    return { visible, total };
  }

  function hasPRDragType(dataTransfer) {
    if (!dataTransfer || !dataTransfer.types) return false;
    try {
      if (typeof dataTransfer.types.includes === "function") {
        return dataTransfer.types.includes("text/pr-number");
      }
      if (typeof dataTransfer.types.contains === "function") {
        return dataTransfer.types.contains("text/pr-number");
      }
      return Array.from(dataTransfer.types).includes("text/pr-number");
    } catch (_err) {
      return false;
    }
  }

  async function resetLayout() {
    appState.settings.customFolders = [];
    appState.settings.assignments = {};
    await writeSettings();
    let grouped;
    try {
      grouped = await fetchAutoGroups(appState.rows.map((r) => r.pr));
    } catch (_err) {
      grouped = fallbackAutoGroups(appState.rows.map((r) => r.pr));
    }
    buildModel(grouped, appState.rows);
    render();
  }

  function pullNumberFromHref(href) {
    const match = href.match(/\/pull\/(\d+)/);
    return match ? Number(match[1]) : null;
  }

  function collectRows() {
    const candidates = Array.from(
      document.querySelectorAll("div.js-issue-row, [id^='issue_'], [data-testid='issue-row']")
    );

    const rows = [];
    for (const row of candidates) {
      const link = row.querySelector("a[href*='/pull/']");
      if (!link) continue;

      const href = link.getAttribute("href") || "";
      const number = pullNumberFromHref(href);
      if (!number) continue;

      const title = (link.textContent || "").trim();
      if (!title) continue;

      const authorNode =
        row.querySelector("a[data-hovercard-type='user']") || row.querySelector("span.opened-by a");
      const author = authorNode ? (authorNode.textContent || "").trim() : "unknown";

      const labelNodes = row.querySelectorAll("a[id^='label'], .IssueLabel, .Labels a, .Label");
      const labels = Array.from(labelNodes)
        .map((n) => (n.textContent || "").trim())
        .filter(Boolean);

      const draft = /\bdraft\b/i.test(row.textContent || "");
      const url = new URL(href, window.location.origin).toString();
      const branches = extractBranches(row);

      rows.push({
        row,
        pr: {
          number,
          title,
          author,
          labels,
          draft,
          changedFiles: [],
          url,
          headBranch: branches.headBranch,
          baseBranch: branches.baseBranch,
          headBranchKey: branches.headBranchKey,
          baseBranchKey: branches.baseBranchKey,
        },
      });
    }

    const byNumber = new Map();
    for (const item of rows) byNumber.set(item.pr.number, item);

    return Array.from(byNumber.values()).sort((a, b) => b.pr.number - a.pr.number);
  }

  async function fetchAutoGroups(prs) {
    const payloadPRs = prs.map((pr) => ({
      number: pr.number,
      title: pr.title,
      author: pr.author,
      labels: pr.labels,
      draft: pr.draft,
      changedFiles: pr.changedFiles,
      url: pr.url,
    }));

    const res = await fetch(API_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        prs: payloadPRs,
        defaultGroup: "Other",
        auto: true,
        autoGroupBy: ["draft", "label", "author"],
        autoMinSize: 1,
        autoMaxGroups: 12,
      }),
    });

    if (!res.ok) {
      throw new Error(`Grouping API failed: ${res.status}`);
    }

    return res.json();
  }

  function fallbackAutoGroups(prs) {
    const grouped = new Map();

    const ensure = (name) => {
      if (!grouped.has(name)) grouped.set(name, []);
      return grouped.get(name);
    };

    for (const pr of prs) {
      if (pr.draft) {
        ensure("Drafts").push(pr);
        continue;
      }

      if (Array.isArray(pr.labels) && pr.labels.length > 0 && pr.labels[0]) {
        ensure(`Label: ${pr.labels[0]}`).push(pr);
        continue;
      }

      if (pr.author && pr.author !== "unknown") {
        ensure(`Author: @${pr.author}`).push(pr);
        continue;
      }

      ensure("Other").push(pr);
    }

    const names = Array.from(grouped.keys()).sort((a, b) => {
      const diff = grouped.get(b).length - grouped.get(a).length;
      return diff !== 0 ? diff : a.localeCompare(b);
    });

    return {
      groups: names.map((name) => ({ name, count: grouped.get(name).length, prs: grouped.get(name) })),
      totalPRs: prs.length,
      ungroupedCount: (grouped.get("Other") || []).length,
      warnings: ["Using local auto-group fallback because backend is unreachable."],
    };
  }

  function buildModel(grouped, rows) {
    const prByNumber = new Map(rows.map((item) => [item.pr.number, item.pr]));
    const groups = new Map();
    const order = [];
    const baseFolderByPR = new Map();

    const ensureGroup = (name) => {
      if (!groups.has(name)) {
        groups.set(name, []);
        order.push(name);
      }
      return groups.get(name);
    };

    const seen = new Set();
    for (const group of grouped.groups || []) {
      const name = normalizeFolderName(group.name) || "Other";
      const list = ensureGroup(name);
      for (const pr of group.prs || []) {
        if (seen.has(pr.number)) continue;
        const canonical = prByNumber.get(pr.number) || pr;
        list.push(canonical);
        seen.add(pr.number);
        baseFolderByPR.set(pr.number, name);
      }
    }

    const other = ensureGroup("Other");
    for (const pr of prByNumber.values()) {
      if (seen.has(pr.number)) continue;
      other.push(pr);
      baseFolderByPR.set(pr.number, "Other");
    }

    for (const folder of appState.settings.customFolders) {
      ensureGroup(folder);
    }

    // Manual drag-drop assignments override dynamic grouping.
    for (const [prNumber, targetFolderRaw] of Object.entries(appState.settings.assignments)) {
      const number = Number(prNumber);
      if (!Number.isFinite(number)) continue;
      const targetFolder = normalizeFolderName(targetFolderRaw);
      if (!targetFolder) continue;

      const pr = prByNumber.get(number);
      if (!pr) continue;

      ensureGroup(targetFolder);
      removePRFromAll(groups, number);
      groups.get(targetFolder).unshift(pr);
    }

    // Keep order stable but list active folders first.
    order.sort((a, b) => {
      const diff = groups.get(b).length - groups.get(a).length;
      if (diff !== 0) return diff;
      return a.localeCompare(b);
    });

    appState.groups = groups;
    appState.order = order;
    appState.baseFolderByPR = baseFolderByPR;
    const allPRs = Array.from(prByNumber.values());
    appState.mergeInfo = computeMergeMetadata(allPRs);
    collectSuggestions(allPRs);
  }

  function removePRFromAll(groups, prNumber) {
    for (const [name, prs] of groups.entries()) {
      const idx = prs.findIndex((pr) => pr.number === prNumber);
      if (idx >= 0) {
        prs.splice(idx, 1);
        groups.set(name, prs);
        return;
      }
    }
  }

  function folderExists(name) {
    const target = name.toLowerCase();
    return appState.order.some((item) => item.toLowerCase() === target);
  }

  function setOriginalVisibility(show) {
    appState.uiState.showOriginal = show;
    for (const item of appState.rows) {
      item.row.classList.toggle("prf-hidden-original", !show);
    }
  }

  async function createFolder(nameRaw) {
    const name = normalizeFolderName(nameRaw);
    if (!name) return;
    if (folderExists(name)) return;

    appState.settings.customFolders.push(name);
    appState.groups.set(name, []);
    appState.order.push(name);
    await writeSettings();
    render();
  }

  async function movePR(prNumber, targetFolderRaw) {
    const targetFolder = normalizeFolderName(targetFolderRaw);
    if (!targetFolder) return;

    if (!appState.groups.has(targetFolder)) {
      appState.groups.set(targetFolder, []);
      appState.order.push(targetFolder);
    }

    let movedPR = null;
    for (const [name, prs] of appState.groups.entries()) {
      const idx = prs.findIndex((pr) => pr.number === prNumber);
      if (idx >= 0) {
        movedPR = prs[idx];
        prs.splice(idx, 1);
        appState.groups.set(name, prs);
        break;
      }
    }

    if (!movedPR) return;

    const target = appState.groups.get(targetFolder);
    target.unshift(movedPR);
    appState.groups.set(targetFolder, target);

    const base = appState.baseFolderByPR.get(prNumber);
    if (base && base === targetFolder) {
      delete appState.settings.assignments[String(prNumber)];
    } else {
      appState.settings.assignments[String(prNumber)] = targetFolder;
    }

    await writeSettings();
    render();
  }

  function createLabel(text) {
    const node = document.createElement("span");
    node.className = "prf-label";
    node.textContent = text;
    const tone = labelTone(text);
    node.style.borderColor = tone.border;
    node.style.background = tone.bg;
    node.style.color = tone.fg;
    return node;
  }

  function createPRCard(pr, mergeInfo) {
    const card = document.createElement("article");
    card.className = "prf-card";
    card.draggable = true;

    card.addEventListener("dragstart", (event) => {
      card.classList.add("is-dragging");
      event.dataTransfer.effectAllowed = "move";
      event.dataTransfer.setData("text/pr-number", String(pr.number));
    });

    card.addEventListener("dragend", () => {
      card.classList.remove("is-dragging");
    });

    if (mergeInfo && Number.isFinite(mergeInfo.stage)) {
      const color = stageColor(mergeInfo.stage);
      card.style.setProperty("--stage-color", color);
    }

    const stageRow = document.createElement("div");
    stageRow.className = "prf-stage-row";

    if (mergeInfo && Number.isFinite(mergeInfo.stage)) {
      const badge = document.createElement("span");
      badge.className = "prf-stage-badge";
      badge.textContent = mergeOrderLabel(mergeInfo.stage, maxMergeStage());
      const color = stageColor(mergeInfo.stage);
      badge.style.borderColor = hexToRGBA(color, 0.65);
      badge.style.background = hexToRGBA(color, 0.18);
      badge.style.color = color;
      stageRow.appendChild(badge);
    }

    if (mergeInfo && mergeInfo.cyclic) {
      const cycle = document.createElement("span");
      cycle.className = "prf-stage-badge prf-stage-cycle";
      cycle.textContent = "Cycle detected";
      stageRow.appendChild(cycle);
    }

    const titleRow = document.createElement("div");
    titleRow.className = "prf-title-row";

    const prNumber = document.createElement("span");
    prNumber.className = "prf-pr-number";
    prNumber.textContent = `#${pr.number}`;

    const title = document.createElement("a");
    title.className = "prf-card-title";
    title.href = pr.url;
    title.target = "_blank";
    title.rel = "noopener noreferrer";
    title.textContent = pr.title;
    titleRow.appendChild(prNumber);
    titleRow.appendChild(title);

    const meta = document.createElement("div");
    meta.className = "prf-card-meta";
    const authorTag = document.createElement("span");
    authorTag.className = "prf-author";
    authorTag.textContent = `@${pr.author}`;
    meta.appendChild(authorTag);
    if (pr.draft) {
      const draftTag = document.createElement("span");
      draftTag.className = "prf-draft-tag";
      draftTag.textContent = "Draft";
      meta.appendChild(draftTag);
    }

    const branch = document.createElement("div");
    branch.className = "prf-branch-meta";
    if (mergeInfo && mergeInfo.hasBranch) {
      branch.textContent = `${mergeInfo.headBranch} -> ${mergeInfo.baseBranch}`;
    } else {
      branch.textContent = "Branch route unavailable";
    }

    let flow = null;
    let flow2 = null;
    if (mergeInfo && mergeInfo.hasBranch) {
      flow = document.createElement("div");
      flow.className = "prf-flow-meta";
      if (mergeInfo.dependsOn.length > 0) {
        const refs = mergeInfo.dependsOn.map((n) => `#${n}`).join(", ");
        flow.textContent = `Depends on: ${refs}`;
      } else {
        flow.textContent = "Depends on: none";
      }

      flow2 = document.createElement("div");
      flow2.className = "prf-flow-meta";
      if (mergeInfo.unblocks.length > 0) {
        const refs = mergeInfo.unblocks.map((n) => `#${n}`).join(", ");
        flow2.textContent = `Unblocks: ${refs}`;
      } else {
        flow2.textContent = "Unblocks: none";
      }
    }

    const labels = document.createElement("div");
    labels.className = "prf-label-row";
    for (const label of pr.labels || []) {
      labels.appendChild(createLabel(label));
    }

    if (stageRow.childElementCount > 0) card.appendChild(stageRow);
    card.appendChild(titleRow);
    card.appendChild(meta);
    card.appendChild(branch);
    if (flow) card.appendChild(flow);
    if (flow2) card.appendChild(flow2);
    if (labels.childElementCount > 0) card.appendChild(labels);

    return card;
  }

  function createFolderSection(folderName, prs) {
    const details = document.createElement("details");
    details.className = "prf-folder";
    details.open = appState.uiState.expandFolders;

    const summary = document.createElement("summary");
    summary.className = "prf-folder-summary";

    const titleWrap = document.createElement("div");
    titleWrap.className = "prf-folder-title-wrap";

    const title = document.createElement("span");
    title.className = "prf-folder-title";
    title.textContent = folderName;

    const hint = document.createElement("span");
    hint.className = "prf-folder-hint";
    hint.textContent = "Drop PRs here";

    titleWrap.appendChild(title);
    titleWrap.appendChild(hint);

    const count = document.createElement("span");
    count.className = "prf-folder-count";
    const visiblePRs = prs.filter((pr) => prVisible(pr));
    count.textContent = isFilterActive() ? `${visiblePRs.length}/${prs.length}` : String(prs.length);

    summary.appendChild(titleWrap);
    summary.appendChild(count);

    const dropzone = document.createElement("div");
    dropzone.className = "prf-dropzone";
    dropzone.dataset.folder = folderName;

    async function handleDrop(event) {
      event.preventDefault();
      details.classList.remove("is-over");
      const prNumber = Number(event.dataTransfer.getData("text/pr-number"));
      if (!Number.isFinite(prNumber)) return;
      await movePR(prNumber, folderName);
    }

    function handleDragOver(event) {
      if (!hasPRDragType(event.dataTransfer)) {
        return;
      }
      event.preventDefault();
      event.dataTransfer.dropEffect = "move";
      details.classList.add("is-over");
    }

    function handleDragLeave(event) {
      const nextTarget = event.relatedTarget;
      if (nextTarget && details.contains(nextTarget)) return;
      details.classList.remove("is-over");
    }

    details.addEventListener("dragover", handleDragOver);
    details.addEventListener("dragleave", handleDragLeave);
    details.addEventListener("drop", handleDrop);
    dropzone.addEventListener("dragover", handleDragOver);
    summary.addEventListener("dragover", handleDragOver);

    if (visiblePRs.length === 0) {
      const empty = document.createElement("div");
      empty.className = "prf-empty";
      empty.textContent = isFilterActive()
        ? "No PR matches current filters."
        : "No PRs here yet. Drag a PR card and drop it in this folder.";
      dropzone.appendChild(empty);
    } else {
      for (const pr of visiblePRs) {
        dropzone.appendChild(createPRCard(pr, appState.mergeInfo.get(pr.number)));
      }
    }

    details.appendChild(summary);
    details.appendChild(dropzone);
    return details;
  }

  function renderWarning(root, text) {
    if (!text) return;
    const warning = document.createElement("div");
    warning.className = "prf-warning";
    warning.textContent = text;
    root.appendChild(warning);
  }

  function render() {
    document.querySelectorAll(".prf-hidden-original").forEach((el) => {
      el.classList.remove("prf-hidden-original");
    });

    const existing = document.getElementById(ROOT_ID);
    if (existing) existing.remove();

    const firstRow = appState.rows[0]?.row;
    if (!firstRow || !firstRow.parentElement) return;

    const root = document.createElement("section");
    root.id = ROOT_ID;
    root.className = `prf-root prf-theme-${appState.settings.theme}`;

    const header = document.createElement("div");
    header.className = "prf-header";

    const headingWrap = document.createElement("div");
    headingWrap.className = "prf-heading-wrap";

    const title = document.createElement("h2");
    title.className = "prf-title";
    title.textContent = "PR Folders";

    const subtitle = document.createElement("p");
    subtitle.className = "prf-subtitle";
    const visibility = countVisiblePRs();
    subtitle.textContent = isFilterActive()
      ? `${appState.repoKey}  |  ${visibility.visible}/${visibility.total} PRs visible`
      : `${appState.repoKey}  |  ${visibility.total} PRs`;

    const legend = document.createElement("p");
    legend.className = "prf-legend";
    const maxStage = maxMergeStage();
    legend.textContent =
      maxStage <= 1
        ? "Merge order: all visible PRs are independently merge-ready."
        : "Merge order: Merge First -> Merge Next -> Merge Later -> Merge Last";

    headingWrap.appendChild(title);
    headingWrap.appendChild(subtitle);
    headingWrap.appendChild(legend);

    const controls = document.createElement("div");
    controls.className = "prf-controls";

    const themeBtn = document.createElement("button");
    themeBtn.type = "button";
    themeBtn.className = "prf-btn";
    themeBtn.textContent = appState.settings.theme === "dark" ? "Light mode" : "Dark mode";
    themeBtn.addEventListener("click", async () => {
      appState.settings.theme = appState.settings.theme === "dark" ? "light" : "dark";
      await writeSettings();
      render();
    });

    const listBtn = document.createElement("button");
    listBtn.type = "button";
    listBtn.className = "prf-btn prf-btn-secondary";
    listBtn.textContent = appState.uiState.showOriginal ? "Hide original" : "Show original";
    listBtn.addEventListener("click", () => {
      setOriginalVisibility(!appState.uiState.showOriginal);
      render();
    });

    const expandBtn = document.createElement("button");
    expandBtn.type = "button";
    expandBtn.className = "prf-btn prf-btn-secondary";
    expandBtn.textContent = appState.uiState.expandFolders ? "Collapse folders" : "Expand folders";
    expandBtn.addEventListener("click", () => {
      appState.uiState.expandFolders = !appState.uiState.expandFolders;
      render();
    });

    const resetBtn = document.createElement("button");
    resetBtn.type = "button";
    resetBtn.className = "prf-btn prf-btn-secondary";
    resetBtn.textContent = "Reset layout";
    resetBtn.addEventListener("click", async () => {
      await resetLayout();
    });

    controls.appendChild(themeBtn);
    controls.appendChild(listBtn);
    controls.appendChild(expandBtn);
    controls.appendChild(resetBtn);

    header.appendChild(headingWrap);
    header.appendChild(controls);

    const folderForm = document.createElement("form");
    folderForm.className = "prf-folder-form";

    const input = document.createElement("input");
    input.className = "prf-input";
    input.type = "text";
    input.placeholder = "Create folder (example: Intern Batch A)";
    input.maxLength = 48;

    const addButton = document.createElement("button");
    addButton.type = "submit";
    addButton.className = "prf-btn";
    addButton.textContent = "Add folder";

    folderForm.appendChild(input);
    folderForm.appendChild(addButton);

    folderForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      await createFolder(input.value);
      input.value = "";
    });

    const filterBar = document.createElement("div");
    filterBar.className = "prf-filter-bar";

    const filterForm = document.createElement("form");
    filterForm.className = "prf-filter-form";

    const filterGrid = document.createElement("div");
    filterGrid.className = "prf-filter-grid";

    const refs = {};
    const listIdBase = appState.repoKey.replace(/[^a-zA-Z0-9_-]/g, "-");

    function addSelectField(labelText, key, options) {
      const field = document.createElement("div");
      field.className = "prf-filter-field";

      const label = document.createElement("span");
      label.className = "prf-filter-label";
      label.textContent = labelText;

      const select = document.createElement("select");
      select.className = "prf-input prf-filter-input";
      for (const option of options) {
        const node = document.createElement("option");
        node.value = option.value;
        node.textContent = option.label;
        if (option.value === appState.uiState.filters[key]) node.selected = true;
        select.appendChild(node);
      }

      field.appendChild(label);
      field.appendChild(select);
      filterGrid.appendChild(field);
      refs[key] = select;
    }

    function addInputField(labelText, key, placeholder, values) {
      const field = document.createElement("div");
      field.className = "prf-filter-field";

      const label = document.createElement("span");
      label.className = "prf-filter-label";
      label.textContent = labelText;

      const input = document.createElement("input");
      input.className = "prf-input prf-filter-input";
      input.type = "text";
      input.placeholder = placeholder;
      input.value = appState.uiState.filters[key] || "";
      input.maxLength = 120;

      if (Array.isArray(values) && values.length > 0) {
        const listId = `prf-${listIdBase}-${key}-list`;
        input.setAttribute("list", listId);
        const datalist = document.createElement("datalist");
        datalist.id = listId;
        for (const value of values) {
          const option = document.createElement("option");
          option.value = value;
          datalist.appendChild(option);
        }
        field.appendChild(datalist);
      }

      field.appendChild(label);
      field.appendChild(input);
      filterGrid.appendChild(field);
      refs[key] = input;
    }

    addSelectField("Merge", "mode", [
      { value: "all", label: "All PRs" },
      { value: "first", label: "Merge First" },
      { value: "blocked", label: "Blocked" },
      { value: "missing", label: "No Route" },
    ]);
    addInputField("PR #", "prNumber", "e.g. 29680 or #29680");
    addInputField("Title", "title", "Part of title");
    addInputField("Author", "author", "Author username", appState.suggestions.authors);
    addInputField("Label", "label", "Label name", appState.suggestions.labels);
    addInputField("Branch", "branch", "head/base branch", appState.suggestions.branches);

    const filterActions = document.createElement("div");
    filterActions.className = "prf-filter-actions";

    const applyFilters = document.createElement("button");
    applyFilters.type = "submit";
    applyFilters.className = "prf-btn prf-btn-secondary";
    applyFilters.textContent = "Apply filters";

    const clearFilters = document.createElement("button");
    clearFilters.type = "button";
    clearFilters.className = "prf-btn prf-btn-secondary";
    clearFilters.textContent = "Clear filters";
    clearFilters.addEventListener("click", () => {
      appState.uiState.filters = defaultFilters();
      render();
    });

    filterActions.appendChild(applyFilters);
    filterActions.appendChild(clearFilters);

    filterForm.appendChild(filterGrid);
    filterForm.appendChild(filterActions);
    filterForm.addEventListener("submit", (event) => {
      event.preventDefault();
      appState.uiState.filters = {
        mode: String(refs.mode.value || "all"),
        prNumber: String(refs.prNumber.value || "").trim(),
        title: String(refs.title.value || "").trim(),
        author: String(refs.author.value || "").trim(),
        label: String(refs.label.value || "").trim(),
        branch: String(refs.branch.value || "").trim(),
      };
      render();
    });

    filterBar.appendChild(filterForm);

    const grid = document.createElement("div");
    grid.className = "prf-grid";

    for (const folderName of appState.order) {
      const prs = appState.groups.get(folderName) || [];
      const isCustom = appState.settings.customFolders.some(
        (item) => item.toLowerCase() === folderName.toLowerCase()
      );
      if (!isCustom && prs.length === 0) continue;
      grid.appendChild(createFolderSection(folderName, prs));
    }

    root.appendChild(header);
    renderWarning(root, appState.uiState.warning);
    root.appendChild(folderForm);
    root.appendChild(filterBar);
    root.appendChild(grid);

    firstRow.parentElement.insertAdjacentElement("beforebegin", root);
    setOriginalVisibility(appState.uiState.showOriginal);
  }

  async function boot() {
    const repoKey = getRepoKey();
    if (!repoKey) return;

    await sleep(350);

    const rows = collectRows();
    if (rows.length === 0) return;

    appState.repoKey = repoKey;
    appState.rows = rows;
    appState.settings = await readSettings(repoKey);

    let grouped;
    const warnings = [];

    const branchStats = await enrichMissingBranchRoutes(rows);
    if (branchStats.requested > 0 && branchStats.resolved === 0 && branchStats.blocked) {
      warnings.push("Branch route lookup was rate-limited, so merge route may stay unavailable.");
    }

    try {
      grouped = await fetchAutoGroups(rows.map((r) => r.pr));
      if (Array.isArray(grouped.warnings) && grouped.warnings.length > 0) {
        warnings.push(grouped.warnings.join(" "));
      }
    } catch (_err) {
      grouped = fallbackAutoGroups(rows.map((r) => r.pr));
      warnings.push("Backend is unreachable at http://localhost:8080. Showing local fallback grouping.");
    }

    appState.uiState.warning = warnings.join(" ");
    buildModel(grouped, rows);
    render();
  }

  if (!window.__PR_FOLDERS_BOUND__) {
    window.__PR_FOLDERS_BOUND__ = true;
    window.addEventListener("pjax:end", boot);
  }

  boot();
})();
