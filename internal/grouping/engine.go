package grouping

import (
	"regexp"
	"sort"
	"strings"
)

type compiledRule struct {
	rule           Rule
	authorRegex    *regexp.Regexp
	authorsSet     map[string]struct{}
	labelsSet      map[string]struct{}
	titleFragments []string
	filePrefixes   []string
}

// GroupPRs classifies PRs into rule-defined folders.
// Higher priority runs first. Equal priority preserves request order.
func GroupPRs(prs []PullRequest, rules []Rule, defaultGroup string, allowMultiple bool) GroupResponse {
	if defaultGroup == "" {
		defaultGroup = "Other"
	}

	compiled, warnings := compileRules(rules)
	grouped := map[string][]PullRequest{}
	groupOrder := make([]string, 0, len(rules)+1)
	seenGroup := map[string]struct{}{}

	for _, cr := range compiled {
		if _, ok := seenGroup[cr.rule.Name]; ok {
			continue
		}
		groupOrder = append(groupOrder, cr.rule.Name)
		seenGroup[cr.rule.Name] = struct{}{}
	}

	ungrouped := 0
	for _, pr := range prs {
		matched := false
		for _, cr := range compiled {
			if cr.matches(pr) {
				grouped[cr.rule.Name] = append(grouped[cr.rule.Name], pr)
				matched = true
				if !allowMultiple {
					break
				}
			}
		}

		if !matched {
			grouped[defaultGroup] = append(grouped[defaultGroup], pr)
			ungrouped++
		}
	}

	if len(grouped[defaultGroup]) > 0 {
		if _, ok := seenGroup[defaultGroup]; !ok {
			groupOrder = append(groupOrder, defaultGroup)
		}
	}

	out := make([]Group, 0, len(grouped))
	for _, name := range groupOrder {
		items := grouped[name]
		if len(items) == 0 {
			continue
		}
		out = append(out, Group{Name: name, Count: len(items), PRs: items})
	}

	return GroupResponse{
		Groups:         out,
		TotalPRs:       len(prs),
		UngroupedCount: ungrouped,
		Warnings:       warnings,
	}
}

func compileRules(rules []Rule) ([]compiledRule, []string) {
	type orderedRule struct {
		rule Rule
		idx  int
	}

	ordered := make([]orderedRule, 0, len(rules))
	for i, r := range rules {
		ordered = append(ordered, orderedRule{rule: r, idx: i})
	}

	sort.SliceStable(ordered, func(i, j int) bool {
		return ordered[i].rule.Priority > ordered[j].rule.Priority
	})

	compiled := make([]compiledRule, 0, len(ordered))
	warnings := []string{}

	for _, r := range ordered {
		if strings.TrimSpace(r.rule.Name) == "" {
			warnings = append(warnings, "skipped unnamed rule")
			continue
		}

		cr := compiledRule{rule: r.rule}
		cr.authorsSet = makeSet(r.rule.Match.Authors)
		cr.labelsSet = makeSet(r.rule.Match.Labels)
		cr.titleFragments = lowerSlice(r.rule.Match.TitleContains)
		cr.filePrefixes = lowerSlice(r.rule.Match.FilePrefixes)

		if strings.TrimSpace(r.rule.Match.AuthorRegex) != "" {
			re, err := regexp.Compile(r.rule.Match.AuthorRegex)
			if err != nil {
				warnings = append(warnings, "invalid authorRegex in rule "+r.rule.Name+": "+err.Error())
				continue
			}
			cr.authorRegex = re
		}

		compiled = append(compiled, cr)
	}

	return compiled, warnings
}

func (r compiledRule) matches(pr PullRequest) bool {
	if len(r.authorsSet) > 0 {
		if _, ok := r.authorsSet[strings.ToLower(pr.Author)]; !ok {
			return false
		}
	}

	if r.authorRegex != nil && !r.authorRegex.MatchString(pr.Author) {
		return false
	}

	if len(r.labelsSet) > 0 {
		found := false
		for _, lbl := range pr.Labels {
			if _, ok := r.labelsSet[strings.ToLower(lbl)]; ok {
				found = true
				break
			}
		}
		if !found {
			return false
		}
	}

	if len(r.titleFragments) > 0 {
		lowerTitle := strings.ToLower(pr.Title)
		found := false
		for _, fragment := range r.titleFragments {
			if strings.Contains(lowerTitle, fragment) {
				found = true
				break
			}
		}
		if !found {
			return false
		}
	}

	if len(r.filePrefixes) > 0 {
		found := false
		for _, file := range pr.ChangedFiles {
			lf := strings.ToLower(file)
			for _, prefix := range r.filePrefixes {
				if strings.HasPrefix(lf, prefix) {
					found = true
					break
				}
			}
			if found {
				break
			}
		}
		if !found {
			return false
		}
	}

	if r.rule.Match.Draft != nil && pr.Draft != *r.rule.Match.Draft {
		return false
	}

	return true
}

func makeSet(values []string) map[string]struct{} {
	if len(values) == 0 {
		return nil
	}
	out := make(map[string]struct{}, len(values))
	for _, v := range values {
		t := strings.TrimSpace(strings.ToLower(v))
		if t == "" {
			continue
		}
		out[t] = struct{}{}
	}
	return out
}

func lowerSlice(values []string) []string {
	if len(values) == 0 {
		return nil
	}
	out := make([]string, 0, len(values))
	for _, v := range values {
		t := strings.TrimSpace(strings.ToLower(v))
		if t == "" {
			continue
		}
		out = append(out, t)
	}
	return out
}
