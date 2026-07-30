package config

import (
	"os"

	"gemini-enhanced-gateway/internal/fallback"
	"gemini-enhanced-gateway/internal/hook"
	"gemini-enhanced-gateway/internal/mcp"

	"gopkg.in/yaml.v3"
)

type Config struct {
	Server      ServerConfig            `yaml:"server" json:"server"`
	Gateway     GatewayConfig           `yaml:"gateway" json:"gateway"`
	Scheduler   SchedulerConfig         `yaml:"scheduler" json:"scheduler"`
	Accounts    []AccountConfig         `yaml:"accounts" json:"accounts"`
	Mapping     map[string]string       `yaml:"model_mapping" json:"model_mapping"`
	Permissions hook.PermissionsConfig  `yaml:"permissions" json:"permissions"`
	Fallbacks   []fallback.FallbackRule `yaml:"fallbacks" json:"fallbacks"`
	MCPServers  []mcp.MCPServerConfig   `yaml:"mcp_servers" json:"mcp_servers"`
}

type ServerConfig struct {
	Port         int    `yaml:"port" json:"port"`
	ReadTimeout  int    `yaml:"read_timeout" json:"read_timeout"`
	WriteTimeout int    `yaml:"write_timeout" json:"write_timeout"`
	DBPath       string `yaml:"db_path" json:"db_path"`
}

type GatewayConfig struct {
	Tokens                 []string `yaml:"tokens" json:"tokens"`
	GeminiBaseURL          string   `yaml:"gemini_base_url" json:"gemini_base_url"`
	ExplicitCacheThreshold int      `yaml:"explicit_cache_threshold_tokens" json:"explicit_cache_threshold_tokens"`
}

type SchedulerConfig struct {
	EnablePrefixLocality bool `yaml:"enable_prefix_locality" json:"enable_prefix_locality"`
	DefaultCooldownSec   int  `yaml:"default_cooldown_sec" json:"default_cooldown_sec"`
}

type AccountConfig struct {
	ID             string            `yaml:"id" json:"id"`
	Name           string            `yaml:"name" json:"name"`
	Type           string            `yaml:"type" json:"type"` // "google_gemini" or "ai_studio"
	APIKey         string            `yaml:"api_key" json:"api_key"`
	BearerToken    string            `yaml:"bearer_token" json:"bearer_token"`
	ProjectID      string            `yaml:"project_id" json:"project_id"`
	Weight         int               `yaml:"weight" json:"weight"`
	Priority       int               `yaml:"priority" json:"priority"`
	Group          string            `yaml:"group" json:"group"`   // "default", "vip", "paid"
	Status         string            `yaml:"status" json:"status"` // "enabled", "disabled"
	ResponseTimeMs int64             `yaml:"response_time_ms" json:"response_time_ms"`
	Mapping        map[string]string `yaml:"mapping" json:"mapping"`
}

func LoadConfig(path string) (*Config, error) {
	data, err := os.ReadFile(path)
	if err != nil {
		return nil, err
	}

	var cfg Config
	if err := yaml.Unmarshal(data, &cfg); err != nil {
		return nil, err
	}

	if cfg.Server.Port == 0 {
		cfg.Server.Port = 8090
	}
	if cfg.Server.DBPath == "" {
		cfg.Server.DBPath = "./data/gateway.db"
	}
	if cfg.Gateway.GeminiBaseURL == "" {
		cfg.Gateway.GeminiBaseURL = "https://generativelanguage.googleapis.com"
	}
	if cfg.Scheduler.DefaultCooldownSec == 0 {
		cfg.Scheduler.DefaultCooldownSec = 600
	}
	if cfg.Mapping == nil {
		cfg.Mapping = make(map[string]string)
	}

	return &cfg, nil
}
