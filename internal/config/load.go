package config

import (
	"encoding/json"
	"fmt"
	"os"

	"github.com/anthias/prfolders/internal/grouping"
)

// LoadRules returns default rules when path is empty.
func LoadRules(path string) ([]grouping.Rule, error) {
	if path == "" {
		return DefaultRules(), nil
	}

	b, err := os.ReadFile(path)
	if err != nil {
		return nil, fmt.Errorf("read rules file: %w", err)
	}

	var rules []grouping.Rule
	if err := json.Unmarshal(b, &rules); err != nil {
		return nil, fmt.Errorf("parse rules file: %w", err)
	}

	return rules, nil
}
