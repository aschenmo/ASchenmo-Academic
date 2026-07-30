package pool

import (
	"log"
	"math/rand"
	"sync"
	"time"

	"gemini-enhanced-gateway/internal/config"
	"gemini-enhanced-gateway/internal/db"
)

type AccountStatus struct {
	Config         config.AccountConfig `json:"config"`
	TotalRequests  int64                `json:"total_requests"`
	FailedRequests int64                `json:"failed_requests"`
	LastUsedAt     time.Time            `json:"last_used_at"`
	CooldownUntil  time.Time            `json:"cooldown_until"`
	IsCoolingDown  bool                 `json:"is_cooling_down"`
	ResponseTimeMs int64                `json:"response_time_ms"`
}

type Pool struct {
	mu          sync.RWMutex
	accounts    map[string]*AccountStatus
	accountKeys []string
	db          *db.DB
	rrIndex     int
}

func NewPool(cfgs []config.AccountConfig, database *db.DB) *Pool {
	p := &Pool{
		accounts: make(map[string]*AccountStatus),
		db:       database,
	}

	for _, cfg := range cfgs {
		p.UpsertAccount(cfg)
	}

	if database != nil {
		rows, err := database.Query(`
			SELECT id, COALESCE(name, ''), type, COALESCE(api_key, ''), COALESCE(bearer_token, ''), COALESCE(project_id, ''), COALESCE(group_name, 'default'), weight, priority, COALESCE(status, 'enabled'), response_time_ms, total_requests, failed_requests
			FROM accounts
		`)
		if err == nil {
			defer rows.Close()
			for rows.Next() {
				var cfg config.AccountConfig
				var totalReq, failedReq int64
				if err := rows.Scan(&cfg.ID, &cfg.Name, &cfg.Type, &cfg.APIKey, &cfg.BearerToken, &cfg.ProjectID, &cfg.Group, &cfg.Weight, &cfg.Priority, &cfg.Status, &cfg.ResponseTimeMs, &totalReq, &failedReq); err == nil {
					p.mu.Lock()
					acc, exists := p.accounts[cfg.ID]
					if !exists {
						if cfg.Name == "" {
							cfg.Name = "Gemini Channel " + cfg.ID
						}
						p.accounts[cfg.ID] = &AccountStatus{
							Config:         cfg,
							TotalRequests:  totalReq,
							FailedRequests: failedReq,
							ResponseTimeMs: cfg.ResponseTimeMs,
						}
						p.accountKeys = append(p.accountKeys, cfg.ID)
					} else {
						if cfg.APIKey != "" {
							acc.Config.APIKey = cfg.APIKey
						}
						acc.Config.Name = cfg.Name
						acc.Config.Group = cfg.Group
						acc.Config.Status = cfg.Status
						acc.Config.Priority = cfg.Priority
						acc.TotalRequests = totalReq
						acc.FailedRequests = failedReq
						acc.ResponseTimeMs = cfg.ResponseTimeMs
					}
					p.mu.Unlock()
				}
			}
		}
	}

	log.Printf("[Pool] Pool loaded with %d keys", len(p.accounts))
	return p
}

func (p *Pool) UpsertAccount(cfg config.AccountConfig) {
	p.mu.Lock()
	defer p.mu.Unlock()

	if cfg.Name == "" {
		cfg.Name = "Gemini Channel " + cfg.ID
	}
	if cfg.Status == "" {
		cfg.Status = "enabled"
	}
	if cfg.Type == "" {
		cfg.Type = "Google Gemini"
	}
	if cfg.Group == "" {
		cfg.Group = "default"
	}

	acc, exists := p.accounts[cfg.ID]
	if !exists {
		p.accounts[cfg.ID] = &AccountStatus{
			Config:         cfg,
			ResponseTimeMs: cfg.ResponseTimeMs,
		}
		p.accountKeys = append(p.accountKeys, cfg.ID)
	} else {
		acc.Config = cfg
		if cfg.ResponseTimeMs > 0 {
			acc.ResponseTimeMs = cfg.ResponseTimeMs
		}
	}

	if p.db != nil {
		_, _ = p.db.Exec(`
			INSERT INTO accounts (id, name, type, api_key, bearer_token, project_id, group_name, weight, priority, status, response_time_ms)
			VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
			ON CONFLICT(id) DO UPDATE SET
				name=excluded.name,
				type=excluded.type,
				api_key=excluded.api_key,
				bearer_token=excluded.bearer_token,
				project_id=excluded.project_id,
				group_name=excluded.group_name,
				weight=excluded.weight,
				priority=excluded.priority,
				status=excluded.status,
				response_time_ms=excluded.response_time_ms
		`, cfg.ID, cfg.Name, cfg.Type, cfg.APIKey, cfg.BearerToken, cfg.ProjectID, cfg.Group, cfg.Weight, cfg.Priority, cfg.Status, cfg.ResponseTimeMs)
	}
}

func (p *Pool) SetResponseTime(id string, latencyMs int64) {
	p.mu.Lock()
	defer p.mu.Unlock()

	if acc, exists := p.accounts[id]; exists {
		acc.ResponseTimeMs = latencyMs
		acc.Config.ResponseTimeMs = latencyMs
		if p.db != nil {
			_, _ = p.db.Exec(`UPDATE accounts SET response_time_ms = ? WHERE id = ?`, latencyMs, id)
		}
	}
}

func (p *Pool) RemoveAccount(id string) {
	p.mu.Lock()
	defer p.mu.Unlock()

	delete(p.accounts, id)
	for i, key := range p.accountKeys {
		if key == id {
			p.accountKeys = append(p.accountKeys[:i], p.accountKeys[i+1:]...)
			break
		}
	}

	if p.db != nil {
		_, _ = p.db.Exec(`DELETE FROM accounts WHERE id = ?`, id)
	}
}

func (p *Pool) ResetCooldown(id string) {
	p.mu.Lock()
	defer p.mu.Unlock()

	if acc, exists := p.accounts[id]; exists {
		acc.CooldownUntil = time.Time{}
		acc.Config.Status = "enabled"
		if p.db != nil {
			_, _ = p.db.Exec(`UPDATE accounts SET cooldown_until = NULL, status = 'enabled' WHERE id = ?`, id)
		}
	}
}

func (p *Pool) MarkCooldown(id string, duration time.Duration) {
	p.mu.Lock()
	defer p.mu.Unlock()

	acc, exists := p.accounts[id]
	if !exists {
		return
	}

	acc.CooldownUntil = time.Now().Add(duration)
	acc.FailedRequests++

	if p.db != nil {
		_, _ = p.db.Exec(`
			UPDATE accounts
			SET failed_requests = failed_requests + 1, cooldown_until = ?
			WHERE id = ?
		`, acc.CooldownUntil, id)
	}
}

func (p *Pool) RecordSuccess(id string) {
	p.mu.Lock()
	defer p.mu.Unlock()

	acc, exists := p.accounts[id]
	if !exists {
		return
	}

	acc.TotalRequests++
	acc.LastUsedAt = time.Now()

	if p.db != nil {
		_, _ = p.db.Exec(`
			UPDATE accounts
			SET total_requests = total_requests + 1, last_used_at = ?
			WHERE id = ?
		`, acc.LastUsedAt, id)
	}
}

func (p *Pool) GetAccountRaw(id string) (*config.AccountConfig, bool) {
	p.mu.RLock()
	defer p.mu.RUnlock()

	acc, exists := p.accounts[id]
	if !exists {
		return nil, false
	}
	return &acc.Config, true
}

func (p *Pool) GetAccount(id string) (*config.AccountConfig, bool) {
	p.mu.RLock()
	defer p.mu.RUnlock()

	acc, exists := p.accounts[id]
	if !exists || acc.Config.Status == "disabled" {
		return nil, false
	}

	if time.Now().Before(acc.CooldownUntil) {
		return nil, false
	}

	return &acc.Config, true
}

func (p *Pool) SelectRoundRobin() (*config.AccountConfig, bool) {
	return p.SelectRoundRobinByGroup("")
}

func (p *Pool) SelectRoundRobinByGroup(group string) (*config.AccountConfig, bool) {
	p.mu.Lock()
	defer p.mu.Unlock()

	total := len(p.accountKeys)
	if total == 0 {
		return nil, false
	}

	now := time.Now()
	var candidates []*AccountStatus

	// First pass: try matching specified group
	if group != "" {
		for _, id := range p.accountKeys {
			acc := p.accounts[id]
			if acc.Config.Status != "disabled" && !now.Before(acc.CooldownUntil) && acc.Config.Group == group {
				candidates = append(candidates, acc)
			}
		}
	}

	// Fallback pass: select any healthy account if group didn't match anything
	if len(candidates) == 0 {
		for _, id := range p.accountKeys {
			acc := p.accounts[id]
			if acc.Config.Status != "disabled" && !now.Before(acc.CooldownUntil) {
				candidates = append(candidates, acc)
			}
		}
	}

	if len(candidates) == 0 {
		return nil, false
	}

	// Priority Filter (Highest Priority Wins)
	highestPriority := -999999
	for _, acc := range candidates {
		if acc.Config.Priority > highestPriority {
			highestPriority = acc.Config.Priority
		}
	}
	var priorityCandidates []*AccountStatus
	for _, acc := range candidates {
		if acc.Config.Priority == highestPriority {
			priorityCandidates = append(priorityCandidates, acc)
		}
	}

	// Weighted Random Selection among priority candidates
	totalWeight := 0
	for _, acc := range priorityCandidates {
		if acc.Config.Weight > 0 {
			totalWeight += acc.Config.Weight
		}
	}

	if totalWeight > 0 {
		r := rand.Intn(totalWeight)
		current := 0
		for _, acc := range priorityCandidates {
			if acc.Config.Weight > 0 {
				current += acc.Config.Weight
				if r < current {
					return &acc.Config, true
				}
			}
		}
	}

	// Fallback to Round Robin among priority candidates if weights are 0
	p.rrIndex = (p.rrIndex + 1) % len(priorityCandidates)
	return &priorityCandidates[p.rrIndex].Config, true
}

func (p *Pool) GetAllAccounts() []*AccountStatus {
	p.mu.RLock()
	defer p.mu.RUnlock()

	now := time.Now()
	var res []*AccountStatus
	for _, acc := range p.accounts {
		item := *acc
		item.IsCoolingDown = now.Before(acc.CooldownUntil)
		res = append(res, &item)
	}
	return res
}
