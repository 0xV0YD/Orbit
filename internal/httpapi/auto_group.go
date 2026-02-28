package httpapi

import (
	"sort"
	"strings"

	"github.com/anthias/prfolders/internal/grouping"
)

var allowedAutoGroupBy = map[string]struct{}{
	"draft":  {},
	"label":  {},
	"author": {},
}

func autoGroupPRs(prs []grouping.PullRequest, defaultGroup string, groupBy []string, minGroupSize, maxGroups int) grouping.GroupResponse {
	if defaultGroup == "" {
		defaultGroup = "Other"
	}
	if minGroupSize <= 0 {
		minGroupSize = 1
	}
	if maxGroups < 0 {
		maxGroups = 0
	}

	normalized, warnings := normalizeAutoGroupBy(groupBy)
	if len(normalized) == 0 {
		normalized = []string{"draft", "label", "author"}
		warnings = append(warnings, "no valid autoGroupBy value provided; using default order draft,label,author")
	}

	grouped := make(map[string][]grouping.PullRequest)
	for _, pr := range prs {
		name := autoGroupName(pr, normalized)
		if name == "" {
			name = defaultGroup
		}
		grouped[name] = append(grouped[name], pr)
	}

	collapseSmallGroups(grouped, defaultGroup, minGroupSize)
	limitGroupCount(grouped, defaultGroup, maxGroups)

	names := make([]string, 0, len(grouped))
	for name := range grouped {
		if name == defaultGroup {
			continue
		}
		names = append(names, name)
	}

	sort.Slice(names, func(i, j int) bool {
		li := len(grouped[names[i]])
		lj := len(grouped[names[j]])
		if li != lj {
			return li > lj
		}
		return names[i] < names[j]
	})

	out := make([]grouping.Group, 0, len(names)+1)
	for _, name := range names {
		items := grouped[name]
		if len(items) == 0 {
			continue
		}
		out = append(out, grouping.Group{Name: name, Count: len(items), PRs: items})
	}

	if len(grouped[defaultGroup]) > 0 {
		out = append(out, grouping.Group{Name: defaultGroup, Count: len(grouped[defaultGroup]), PRs: grouped[defaultGroup]})
	}

	return grouping.GroupResponse{
		Groups:         out,
		TotalPRs:       len(prs),
		UngroupedCount: len(grouped[defaultGroup]),
		Warnings:       warnings,
	}
}

func normalizeAutoGroupBy(groupBy []string) ([]string, []string) {
	if len(groupBy) == 0 {
		return []string{"draft", "label", "author"}, nil
	}

	out := make([]string, 0, len(groupBy))
	seen := map[string]struct{}{}
	warnings := []string{}

	for _, raw := range groupBy {
		v := strings.ToLower(strings.TrimSpace(raw))
		if v == "" {
			continue
		}
		if _, ok := allowedAutoGroupBy[v]; !ok {
			warnings = append(warnings, "unknown autoGroupBy value: "+v)
			continue
		}
		if _, ok := seen[v]; ok {
			continue
		}
		seen[v] = struct{}{}
		out = append(out, v)
	}

	return out, warnings
}

func autoGroupName(pr grouping.PullRequest, groupBy []string) string {
	for _, by := range groupBy {
		switch by {
		case "draft":
			if pr.Draft {
				return "Drafts"
			}
		case "label":
			if lbl := firstNonEmpty(pr.Labels); lbl != "" {
				return "Label: " + lbl
			}
		case "author":
			author := strings.TrimSpace(pr.Author)
			if author != "" && !strings.EqualFold(author, "unknown") {
				return "Author: @" + author
			}
		}
	}
	return ""
}

func collapseSmallGroups(grouped map[string][]grouping.PullRequest, defaultGroup string, minGroupSize int) {
	if minGroupSize <= 1 {
		return
	}

	for name, prs := range grouped {
		if name == defaultGroup {
			continue
		}
		if len(prs) >= minGroupSize {
			continue
		}
		grouped[defaultGroup] = append(grouped[defaultGroup], prs...)
		delete(grouped, name)
	}
}

func limitGroupCount(grouped map[string][]grouping.PullRequest, defaultGroup string, maxGroups int) {
	if maxGroups <= 0 {
		return
	}

	names := make([]string, 0, len(grouped))
	for name := range grouped {
		if name == defaultGroup {
			continue
		}
		names = append(names, name)
	}

	if len(names) <= maxGroups {
		return
	}

	sort.Slice(names, func(i, j int) bool {
		li := len(grouped[names[i]])
		lj := len(grouped[names[j]])
		if li != lj {
			return li > lj
		}
		return names[i] < names[j]
	})

	for _, name := range names[maxGroups:] {
		grouped[defaultGroup] = append(grouped[defaultGroup], grouped[name]...)
		delete(grouped, name)
	}
}

func firstNonEmpty(values []string) string {
	for _, v := range values {
		t := strings.TrimSpace(v)
		if t != "" {
			return t
		}
	}
	return ""
}
