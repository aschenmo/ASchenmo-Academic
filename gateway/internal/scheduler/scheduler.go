package scheduler

import (
	"crypto/sha256"
	"encoding/hex"
	"sync"
	"time"

	"gemini-enhanced-gateway/internal/config"
	"gemini-enhanced-gateway/internal/pool"
)

type SessionBinding struct {
	AccountID string
	UpdatedAt time.Time
}

type PrefixAffinity struct {
	AccountID string
	UpdatedAt time.Time
}

type Scheduler struct {
	pool             *pool.Pool
	mu               sync.RWMutex
	sessions         map[string]*SessionBinding
	prefixes         map[string]*PrefixAffinity
	prefixTTL        time.Duration
	sessionTTL       time.Duration
	lastMemoryAccess time.Time
}

func NewScheduler(p *pool.Pool) *Scheduler {
	s := &Scheduler{
		pool:       p,
		sessions:   make(map[string]*SessionBinding),
		prefixes:   make(map[string]*PrefixAffinity),
		prefixTTL:  1 * time.Hour,
		sessionTTL: 24 * time.Hour,
	}

	go s.startCleaner()
	return s
}

func (s *Scheduler) startCleaner() {
	ticker := time.NewTicker(5 * time.Minute)
	for range ticker.C {
		s.mu.Lock()
		now := time.Now()
		for k, v := range s.sessions {
			if now.Sub(v.UpdatedAt) > s.sessionTTL {
				delete(s.sessions, k)
			}
		}
		for k, v := range s.prefixes {
			if now.Sub(v.UpdatedAt) > s.prefixTTL {
				delete(s.prefixes, k)
			}
		}
		s.mu.Unlock()
	}
}

// CheckMemoryGovernor enforces RPM <= 5 (at least 12s cooldown between memory agent calls)
func (s *Scheduler) CheckMemoryGovernor() bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	now := time.Now()
	if now.Sub(s.lastMemoryAccess) < 12*time.Second {
		return false
	}
	s.lastMemoryAccess = now
	return true
}

func (s *Scheduler) ResetSession(sessionID string) {
	if sessionID == "" {
		return
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	delete(s.sessions, sessionID)
}

func ComputeHash(prefixText string) string {
	if prefixText == "" {
		return ""
	}
	hash := sha256.Sum256([]byte(prefixText))
	return hex.EncodeToString(hash[:])
}

func (s *Scheduler) PickAccount(sessionID string, prefixHash string) (*config.AccountConfig, string, string) {
	return s.PickAccountByGroup(sessionID, prefixHash, "")
}

func (s *Scheduler) PickAccountByGroup(sessionID string, prefixHash string, group string) (*config.AccountConfig, string, string) {
	s.mu.Lock()
	defer s.mu.Unlock()

	// 1. Session Stickiness check
	if sessionID != "" {
		if binding, ok := s.sessions[sessionID]; ok {
			if acc, healthy := s.pool.GetAccount(binding.AccountID); healthy {
				binding.UpdatedAt = time.Now()
				return acc, "session_affinity", binding.AccountID
			}
		}
	}

	// 2. Prefix Locality Affinity check
	if prefixHash != "" {
		if aff, ok := s.prefixes[prefixHash]; ok {
			if acc, healthy := s.pool.GetAccount(aff.AccountID); healthy {
				aff.UpdatedAt = time.Now()
				if sessionID != "" {
					s.sessions[sessionID] = &SessionBinding{
						AccountID: aff.AccountID,
						UpdatedAt: time.Now(),
					}
				}
				return acc, "prefix_affinity", aff.AccountID
			}
		}
	}

	// 3. Fallback to Round-Robin by Group
	acc, ok := s.pool.SelectRoundRobinByGroup(group)
	if !ok {
		return nil, "none_available", ""
	}

	now := time.Now()
	if sessionID != "" {
		s.sessions[sessionID] = &SessionBinding{
			AccountID: acc.ID,
			UpdatedAt: now,
		}
	}
	if prefixHash != "" {
		s.prefixes[prefixHash] = &PrefixAffinity{
			AccountID: acc.ID,
			UpdatedAt: now,
		}
	}

	return acc, "round_robin", acc.ID
}

func (s *Scheduler) MarkAccountCooling(id string, d time.Duration) {
	s.pool.MarkCooldown(id, d)
}
