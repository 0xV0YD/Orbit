package grouping

import "testing"

func TestAutoGroupPRsDefaults(t *testing.T) {
	prs := []PullRequest{
		{Number: 1, Title: "A", Draft: true, Author: "alice"},
		{Number: 2, Title: "B", Labels: []string{"backend"}, Author: "bob"},
		{Number: 3, Title: "C", Author: "charlie"},
	}

	resp := AutoGroupPRs(prs, "Other", nil, 1, 0)
	if len(resp.Groups) != 3 {
		t.Fatalf("expected 3 groups, got %d", len(resp.Groups))
	}

	seen := map[string]bool{}
	for _, g := range resp.Groups {
		seen[g.Name] = true
	}

	if !seen["Drafts"] || !seen["Label: backend"] || !seen["Author: @charlie"] {
		t.Fatalf("unexpected groups: %#v", resp.Groups)
	}
}

func TestAutoGroupPRsMinGroupSize(t *testing.T) {
	prs := []PullRequest{
		{Number: 1, Labels: []string{"backend"}},
		{Number: 2, Labels: []string{"frontend"}},
	}

	resp := AutoGroupPRs(prs, "Other", []string{"label"}, 2, 0)
	if len(resp.Groups) != 1 {
		t.Fatalf("expected only default group, got %d", len(resp.Groups))
	}
	if resp.Groups[0].Name != "Other" || resp.Groups[0].Count != 2 {
		t.Fatalf("unexpected default grouping: %#v", resp.Groups)
	}
}

func TestAutoGroupPRsMaxGroups(t *testing.T) {
	prs := []PullRequest{
		{Number: 1, Labels: []string{"a"}},
		{Number: 2, Labels: []string{"a"}},
		{Number: 3, Labels: []string{"b"}},
		{Number: 4, Labels: []string{"c"}},
	}

	resp := AutoGroupPRs(prs, "Other", []string{"label"}, 1, 1)
	if len(resp.Groups) != 2 {
		t.Fatalf("expected top group + default, got %d", len(resp.Groups))
	}
	if resp.Groups[0].Name != "Label: a" || resp.Groups[0].Count != 2 {
		t.Fatalf("unexpected top group: %#v", resp.Groups[0])
	}
	if resp.Groups[1].Name != "Other" || resp.Groups[1].Count != 2 {
		t.Fatalf("unexpected default group: %#v", resp.Groups[1])
	}
}

func TestAutoGroupPRsWarnings(t *testing.T) {
	prs := []PullRequest{{Number: 1, Author: "alice"}}
	resp := AutoGroupPRs(prs, "Other", []string{"bogus", "author"}, 1, 0)
	if len(resp.Warnings) == 0 {
		t.Fatal("expected warning for unknown groupBy")
	}
}
