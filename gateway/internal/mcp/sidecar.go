package mcp

import (
	"context"
	"fmt"
	"log"
	"os"
	"os/exec"
	"sync"
	"time"
)

type MCPServerConfig struct {
	Name        string            `yaml:"name" json:"name"`
	Command     string            `yaml:"command" json:"command"`
	Args        []string          `yaml:"args" json:"args"`
	Env         map[string]string `yaml:"env" json:"env"`
	AutoRestart bool              `yaml:"auto_restart" json:"auto_restart"`
}

type SidecarInstance struct {
	Config    MCPServerConfig
	Cmd       *exec.Cmd
	Status    string // "running", "stopped", "failed"
	StartedAt time.Time
	cancel    context.CancelFunc
}

type SidecarManager struct {
	mu        sync.RWMutex
	instances map[string]*SidecarInstance
}

func NewSidecarManager() *SidecarManager {
	return &SidecarManager{
		instances: make(map[string]*SidecarInstance),
	}
}

func (sm *SidecarManager) StartServer(cfg MCPServerConfig) error {
	sm.mu.Lock()
	defer sm.mu.Unlock()

	if inst, exists := sm.instances[cfg.Name]; exists && inst.Status == "running" {
		return fmt.Errorf("MCP sidecar server '%s' is already running", cfg.Name)
	}

	ctx, cancel := context.WithCancel(context.Background())
	cmd := exec.CommandContext(ctx, cfg.Command, cfg.Args...)

	// Populate environment variables
	if len(cfg.Env) > 0 {
		cmd.Env = cmd.Environ()
		for k, v := range cfg.Env {
			cmd.Env = append(cmd.Env, fmt.Sprintf("%s=%s", k, v))
		}
	}

	// GW-P2-D11: 注入 stdout/stderr
	cmd.Stdout = os.Stdout
	cmd.Stderr = os.Stderr

	if err := cmd.Start(); err != nil {
		cancel()
		return fmt.Errorf("failed to start MCP sidecar '%s': %v", cfg.Name, err)
	}

	inst := &SidecarInstance{
		Config:    cfg,
		Cmd:       cmd,
		Status:    "running",
		StartedAt: time.Now(),
		cancel:    cancel,
	}
	sm.instances[cfg.Name] = inst

	log.Printf("[MCP Sidecar] Started sidecar process '%s' (PID %d)", cfg.Name, cmd.Process.Pid)

	// Monitor process exit in background
	go func() {
		err := cmd.Wait()
		sm.mu.Lock()
		defer sm.mu.Unlock()

		if inst.Status == "running" {
			inst.Status = "stopped"
			if err != nil {
				inst.Status = "failed"
				log.Printf("[MCP Sidecar Error] Process '%s' exited with error: %v", cfg.Name, err)
				// GW-P2-D11: AutoRestart
				if cfg.AutoRestart {
					go func(c MCPServerConfig) {
						time.Sleep(5 * time.Second)
						log.Printf("[MCP Sidecar] Auto-restarting '%s'", c.Name)
						sm.mu.Lock()
						delete(sm.instances, c.Name)
						sm.mu.Unlock()
						_ = sm.StartServer(c)
					}(cfg)
				}
			} else {
				log.Printf("[MCP Sidecar] Process '%s' stopped cleanly", cfg.Name)
			}
		}
	}()

	return nil
}

func (sm *SidecarManager) Shutdown() {
	sm.mu.Lock()
	defer sm.mu.Unlock()
	for name, inst := range sm.instances {
		if inst.cancel != nil {
			inst.cancel()
		}
		inst.Status = "stopped"
		log.Printf("[MCP Sidecar] Stopped process '%s' during shutdown", name)
	}
}

func (sm *SidecarManager) StopServer(name string) error {
	sm.mu.Lock()
	defer sm.mu.Unlock()

	inst, exists := sm.instances[name]
	if !exists {
		return fmt.Errorf("MCP sidecar '%s' not found", name)
	}

	if inst.cancel != nil {
		inst.cancel()
	}
	inst.Status = "stopped"
	log.Printf("[MCP Sidecar] Requested stop for process '%s'", name)
	return nil
}

func (sm *SidecarManager) ListServers() map[string]string {
	sm.mu.RLock()
	defer sm.mu.RUnlock()

	result := make(map[string]string)
	for name, inst := range sm.instances {
		result[name] = inst.Status
	}
	return result
}
