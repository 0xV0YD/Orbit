package config

import "github.com/anthias/prfolders/internal/grouping"

// DefaultRules are intentionally simple for fast first-iteration adoption.
func DefaultRules() []grouping.Rule {
	draft := true

	return []grouping.Rule{
		{
			Name:     "Urgent",
			Priority: 100,
			Match: grouping.Match{
				Labels: []string{"priority:high", "urgent", "p0", "sev1"},
			},
		},
		{
			Name:     "Interns",
			Priority: 90,
			Match: grouping.Match{
				Labels: []string{"intern", "intern-pr"},
			},
		},
		{
			Name:     "Drafts",
			Priority: 80,
			Match: grouping.Match{
				Draft: &draft,
			},
		},
		{
			Name:     "Backend",
			Priority: 70,
			Match: grouping.Match{
				Labels: []string{"backend", "area/backend", "api"},
			},
		},
	}
}
