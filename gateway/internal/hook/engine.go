package hook

import (
	"fmt"
	"path/filepath"
	"strings"
	"sync"
)

type ToolExecutionPolicy string

const (
	PolicyAlwaysProceed    ToolExecutionPolicy = "always-proceed"
	PolicyRequestReview    ToolExecutionPolicy = "request-review"
	PolicyStrict           ToolExecutionPolicy = "strict"
	PolicyProceedInSandbox ToolExecutionPolicy = "proceed-in-sandbox"
)

type PermissionsConfig struct {
	ToolExecutionPolicy    ToolExecutionPolicy `yaml:"tool_execution_policy" json:"tool_execution_policy"`
	NonWorkspaceFileAccess string              `yaml:"non_workspace_file_access" json:"non_workspace_file_access"` // "allow", "ask", "deny"
	CommandDenylist        []string            `yaml:"command_denylist" json:"command_denylist"`
	CommandAllowlist       []string            `yaml:"command_allowlist" json:"command_allowlist"`
	BrowserAllowlist       []string            `yaml:"browser_allowlist" json:"browser_allowlist"`
}

type HookEngine struct {
	mu     sync.RWMutex
	config PermissionsConfig
}

func NewHookEngine(cfg PermissionsConfig) *HookEngine {
	if cfg.ToolExecutionPolicy == "" {
		cfg.ToolExecutionPolicy = PolicyProceedInSandbox
	}
	if cfg.NonWorkspaceFileAccess == "" {
		cfg.NonWorkspaceFileAccess = "ask"
	}
	if len(cfg.CommandDenylist) == 0 {
		cfg.CommandDenylist = []string{
			"rm -rf /",
			"rm -rf ~",
			"mkfs",
			"dd if=",
			"chmod 777 /",
			"shutdown",
			"reboot",
		}
	}
	return &HookEngine{config: cfg}
}

func (h *HookEngine) ValidateCommand(cmd string) error {
	h.mu.RLock()
	defer h.mu.RUnlock()

	trimmed := strings.TrimSpace(cmd)
	for _, blocked := range h.config.CommandDenylist {
		if strings.Contains(trimmed, blocked) {
			return fmt.Errorf("[Hook Security Engine] Command '%s' blocked by denylist rule: contains '%s'", cmd, blocked)
		}
	}

	if len(h.config.CommandAllowlist) > 0 {
		allowed := false
		for _, allowPattern := range h.config.CommandAllowlist {
			if strings.HasPrefix(trimmed, allowPattern) {
				allowed = true
				break
			}
		}
		if !allowed {
			return fmt.Errorf("[Hook Security Engine] Command '%s' blocked: not in command allowlist", cmd)
		}
	}

	return nil
}

func (h *HookEngine) ValidateFilePath(targetPath string, workspaceRoot string) error {
	h.mu.RLock()
	defer h.mu.RUnlock()

	if h.config.NonWorkspaceFileAccess == "allow" {
		return nil
	}

	absTarget, err := filepath.Abs(targetPath)
	if err != nil {
		return fmt.Errorf("invalid path: %v", err)
	}

	absRoot, err := filepath.Abs(workspaceRoot)
	if err != nil {
		return fmt.Errorf("invalid workspace root: %v", err)
	}

	if !strings.HasPrefix(absTarget, absRoot) {
		if h.config.NonWorkspaceFileAccess == "deny" {
			return fmt.Errorf("[Hook Security Engine] Access to path '%s' denied (outside workspace root '%s')", absTarget, absRoot)
		}
	}

	return nil
}

func (h *HookEngine) ValidateURL(rawURL string) error {
	h.mu.RLock()
	defer h.mu.RUnlock()

	if len(h.config.BrowserAllowlist) == 0 {
		return nil
	}

	allowed := false
	for _, domain := range h.config.BrowserAllowlist {
		if strings.Contains(rawURL, domain) {
			allowed = true
			break
		}
	}

	if !allowed {
		return fmt.Errorf("[Hook Security Engine] URL '%s' blocked by browser domain allowlist", rawURL)
	}

	return nil
}

func (h *HookEngine) UpdateConfig(cfg PermissionsConfig) {
	h.mu.Lock()
	defer h.mu.Unlock()
	h.config = cfg
}
