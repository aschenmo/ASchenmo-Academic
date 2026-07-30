package fallback

import (
	"fmt"
	"log"
	"sync"
)

type FallbackRule struct {
	PrimaryModel   string   `yaml:"primary_model" json:"primary_model"`
	FallbackModels []string `yaml:"fallback_models" json:"fallback_models"`
	Enabled        bool     `yaml:"enabled" json:"enabled"`
}

type FallbackEngine struct {
	mu    sync.RWMutex
	rules map[string][]string // primaryModel -> []fallbackModels
}

func NewFallbackEngine(rules []FallbackRule) *FallbackEngine {
	engine := &FallbackEngine{
		rules: make(map[string][]string),
	}
	for _, rule := range rules {
		if rule.Enabled {
			engine.rules[rule.PrimaryModel] = rule.FallbackModels
		}
	}
	return engine
}

func (f *FallbackEngine) GetFallbackModel(primaryModel string, attemptIndex int) (string, error) {
	f.mu.RLock()
	defer f.mu.RUnlock()

	fallbacks, exists := f.rules[primaryModel]
	if !exists || len(fallbacks) == 0 {
		return "", fmt.Errorf("[Fallback Engine] No fallback rules defined for model '%s'", primaryModel)
	}

	if attemptIndex < 0 || attemptIndex >= len(fallbacks) {
		return "", fmt.Errorf("[Fallback Engine] All fallback options exhausted for model '%s'", primaryModel)
	}

	chosen := fallbacks[attemptIndex]
	log.Printf("[Fallback Engine] Routing primary model '%s' (attempt %d) -> Fallback model '%s'", primaryModel, attemptIndex+1, chosen)
	return chosen, nil
}

func (f *FallbackEngine) RegisterRule(primaryModel string, fallbacks []string) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.rules[primaryModel] = fallbacks
}
