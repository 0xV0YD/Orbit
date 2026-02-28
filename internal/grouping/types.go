package grouping

// PullRequest contains the fields needed to classify PRs into folders.
type PullRequest struct {
	ID           int64    `json:"id,omitempty"`
	Number       int      `json:"number"`
	Title        string   `json:"title"`
	Author       string   `json:"author"`
	Labels       []string `json:"labels,omitempty"`
	Draft        bool     `json:"draft"`
	ChangedFiles []string `json:"changedFiles,omitempty"`
	URL          string   `json:"url,omitempty"`
}

// Rule is a folder definition. A PR matches when all configured criteria match.
type Rule struct {
	Name     string `json:"name"`
	Priority int    `json:"priority,omitempty"`
	Match    Match  `json:"match"`
}

// Match defines classification conditions for a folder.
type Match struct {
	Authors       []string `json:"authors,omitempty"`
	AuthorRegex   string   `json:"authorRegex,omitempty"`
	Labels        []string `json:"labels,omitempty"`
	TitleContains []string `json:"titleContains,omitempty"`
	FilePrefixes  []string `json:"filePrefixes,omitempty"`
	Draft         *bool    `json:"draft,omitempty"`
}

// GroupRequest is the payload accepted by /v1/group.
type GroupRequest struct {
	PRs           []PullRequest `json:"prs"`
	Rules         []Rule        `json:"rules,omitempty"`
	DefaultGroup  string        `json:"defaultGroup,omitempty"`
	AllowMultiple bool          `json:"allowMultiple,omitempty"`
	Auto          bool          `json:"auto,omitempty"`
	AutoGroupBy   []string      `json:"autoGroupBy,omitempty"`
	AutoMinSize   int           `json:"autoMinSize,omitempty"`
	AutoMaxGroups int           `json:"autoMaxGroups,omitempty"`
}

// Group contains PRs assigned to a folder.
type Group struct {
	Name  string        `json:"name"`
	Count int           `json:"count"`
	PRs   []PullRequest `json:"prs"`
}

// GroupResponse is returned by /v1/group.
type GroupResponse struct {
	Groups         []Group  `json:"groups"`
	TotalPRs       int      `json:"totalPRs"`
	UngroupedCount int      `json:"ungroupedCount"`
	Warnings       []string `json:"warnings,omitempty"`
}
