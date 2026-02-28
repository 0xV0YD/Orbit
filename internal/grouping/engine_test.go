package grouping

import "testing"

func TestGroupPRsPriority(t *testing.T) {
	rules := []Rule{
		{
			Name:     "Interns",
			Priority: 1,
			Match: Match{
				Labels: []string{"intern"},
			},
		},
		{
			Name:     "Urgent",
			Priority: 10,
			Match: Match{
				Labels: []string{"urgent"},
			},
		},
	}

	prs := []PullRequest{{Number: 42, Title: "fix", Labels: []string{"intern", "urgent"}}}
	resp := GroupPRs(prs, rules, "Other", false)
	if len(resp.Groups) != 1 {
		t.Fatalf("expected 1 group, got %d", len(resp.Groups))
	}
	if got := resp.Groups[0].Name; got != "Urgent" {
		t.Fatalf("expected Urgent group first, got %s", got)
	}
}

func TestGroupPRsDefault(t *testing.T) {
	rules := []Rule{{Name: "Backend", Match: Match{FilePrefixes: []string{"backend/"}}}}
	prs := []PullRequest{{Number: 7, Title: "docs update", ChangedFiles: []string{"docs/readme.md"}}}

	resp := GroupPRs(prs, rules, "Other", false)
	if len(resp.Groups) != 1 || resp.Groups[0].Name != "Other" {
		t.Fatalf("expected default group, got %#v", resp.Groups)
	}
	if resp.UngroupedCount != 1 {
		t.Fatalf("expected ungrouped=1, got %d", resp.UngroupedCount)
	}
}

func TestGroupPRsAllowMultiple(t *testing.T) {
	rules := []Rule{
		{Name: "A", Match: Match{Labels: []string{"x"}}},
		{Name: "B", Match: Match{TitleContains: []string{"feat"}}},
	}
	prs := []PullRequest{{Number: 99, Title: "feat: add endpoint", Labels: []string{"x"}}}

	resp := GroupPRs(prs, rules, "Other", true)
	if len(resp.Groups) != 2 {
		t.Fatalf("expected 2 groups, got %d", len(resp.Groups))
	}
}
