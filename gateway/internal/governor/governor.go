package governor

import (
	"sync"
	"time"
)

type ModelQuotaSpec struct {
	ModelID    string `json:"model_id"`
	Name       string `json:"name"`
	LimitRPM   int    `json:"limit_rpm"`
	LimitTPM   int    `json:"limit_tpm"`
	LimitRPD   int    `json:"limit_rpd"`
	CurrentRPM int    `json:"current_rpm"`
	CurrentTPM int    `json:"current_tpm"`
	CurrentRPD int    `json:"current_rpd"`

	// Deducted remaining quotas
	RemRPM int `json:"rem_rpm"`
	RemTPM int `json:"rem_tpm"`
	RemRPD int `json:"rem_rpd"`
}

type KeyRateStatus struct {
	AccountID      string `json:"account_id"`
	AccountName    string `json:"account_name"`
	Status         string `json:"status"`
	CurrentRPM     int    `json:"current_rpm"`
	CurrentTPM     int    `json:"current_tpm"`
	CurrentRPD     int    `json:"current_rpd"`
	CooldownSecRem int    `json:"cooldown_sec_rem"`
}

// tokenEvent 一次 token 消耗事件（用于分钟级滑动窗口统计）
type tokenEvent struct {
	t time.Time
	n int
}

// rpdEntry 日请求计数（按自然日重置）
type rpdEntry struct {
	day string
	n   int
}

type Governor struct {
	mu          sync.RWMutex
	requestLogs map[string][]time.Time  // key: accountID + ":" + model
	tokenLogs   map[string][]tokenEvent // 🛡️ G10 修复：分钟滑动窗口，不再终身累计
	rpdLogs     map[string]rpdEntry     // 🛡️ G10 修复：按自然日重置，不再终身累计
}

var GlobalGovernor = NewGovernor()

func NewGovernor() *Governor {
	g := &Governor{
		requestLogs: make(map[string][]time.Time),
		tokenLogs:   make(map[string][]tokenEvent),
		rpdLogs:     make(map[string]rpdEntry),
	}
	go g.startPruner()
	return g
}

func (g *Governor) RecordUsage(accountID, model string, promptTok, completionTok int) {
	g.mu.Lock()
	defer g.mu.Unlock()

	now := time.Now()
	key := accountID + ":" + model

	g.requestLogs[key] = append(g.requestLogs[key], now)
	g.tokenLogs[key] = append(g.tokenLogs[key], tokenEvent{t: now, n: promptTok + completionTok})

	today := now.Format("2006-01-02")
	entry := g.rpdLogs[key]
	if entry.day != today {
		entry = rpdEntry{day: today, n: 0}
	}
	entry.n++
	g.rpdLogs[key] = entry
}

// Allow 🛡️ G10 前置拦截：调度前检查该账号在该模型的 RPM/TPM/RPD 余量，不足则拒绝（避免把必然超限的请求打到上游）
func (g *Governor) Allow(accountID, model string, estTokens int) (bool, string) {
	specs := g.GetAccountModelSpecs(accountID)
	for _, s := range specs {
		if s.ModelID != model {
			continue
		}
		if s.LimitRPD > 0 && s.CurrentRPD+1 > s.LimitRPD {
			return false, "本日请求配额（RPD）已用尽"
		}
		if s.RemRPM < 1 {
			return false, "每分钟请求数（RPM）已达上限，请稍候"
		}
		if estTokens > 0 && s.LimitTPM > 0 && s.CurrentTPM+estTokens > s.LimitTPM {
			return false, "每分钟 token 额度（TPM）不足：该请求估算 ~" + itoa(estTokens) + " tokens，已超出剩余分钟配额"
		}
		return true, ""
	}
	return true, "" // 未登记的模型不做拦截
}

func itoa(n int) string {
	if n == 0 {
		return "0"
	}
	neg := n < 0
	if neg {
		n = -n
	}
	var buf [20]byte
	i := len(buf)
	for n > 0 {
		i--
		buf[i] = byte('0' + n%10)
		n /= 10
	}
	if neg {
		i--
		buf[i] = '-'
	}
	return string(buf[i:])
}

func (g *Governor) GetModelSpecs() []ModelQuotaSpec {
	return g.GetAccountModelSpecs("")
}

func (g *Governor) GetAccountModelSpecs(accountID string) []ModelQuotaSpec {
	g.mu.RLock()
	defer g.mu.RUnlock()

	now := time.Now()
	oneMinAgo := now.Add(-1 * time.Minute)

	specs := []ModelQuotaSpec{
		{ModelID: "antigravity", Name: "Antigravity", LimitRPM: 60, LimitTPM: 100000, LimitRPD: 100},
		{ModelID: "gemini-2.5-flash", Name: "Gemini 2.5 Flash", LimitRPM: 5, LimitTPM: 250000, LimitRPD: 20},
		{ModelID: "gemini-2.5-flash-lite", Name: "Gemini 2.5 Flash Lite", LimitRPM: 10, LimitTPM: 250000, LimitRPD: 20},
		{ModelID: "gemini-3-flash", Name: "Gemini 3 Flash", LimitRPM: 5, LimitTPM: 250000, LimitRPD: 20},
		{ModelID: "gemini-3.1-flash-lite", Name: "Gemini 3.1 Flash Lite", LimitRPM: 15, LimitTPM: 250000, LimitRPD: 500},
		{ModelID: "gemini-3.5-flash", Name: "Gemini 3.5 Flash", LimitRPM: 5, LimitTPM: 250000, LimitRPD: 20},
		{ModelID: "gemini-3.5-flash-lite", Name: "Gemini 3.5 Flash Lite", LimitRPM: 15, LimitTPM: 250000, LimitRPD: 500},
		{ModelID: "gemini-3.6-flash", Name: "Gemini 3.6 Flash", LimitRPM: 5, LimitTPM: 250000, LimitRPD: 20},
		{ModelID: "gemini-embedding-001", Name: "Gemini Embedding 1", LimitRPM: 100, LimitTPM: 30000, LimitRPD: 1000},
		{ModelID: "gemini-embedding-2", Name: "Gemini Embedding 2", LimitRPM: 100, LimitTPM: 30000, LimitRPD: 1000},
		{ModelID: "gemma-4-26b-it", Name: "Gemma 4 26B", LimitRPM: 30, LimitTPM: 16000, LimitRPD: 14400},
		{ModelID: "gemma-4-31b-it", Name: "Gemma 4 31B", LimitRPM: 30, LimitTPM: 16000, LimitRPD: 14400},
	}

	today := now.Format("2006-01-02")
	for i := range specs {
		mID := specs[i].ModelID
		rpmCount := 0
		tpmCount := 0
		rpdCount := 0

		for k, timestamps := range g.requestLogs {
			// If accountID is specified, only match "accountID:modelID"
			if accountID != "" {
				if k != accountID+":"+mID {
					continue
				}
			} else {
				if len(k) <= len(mID) || k[len(k)-len(mID):] != mID {
					continue
				}
			}

			for _, t := range timestamps {
				if t.After(oneMinAgo) {
					rpmCount++
				}
			}
			// 🛡️ G10 修复：TPM 只统计最近一分钟滑动窗口内的事件
			for _, ev := range g.tokenLogs[k] {
				if ev.t.After(oneMinAgo) {
					tpmCount += ev.n
				}
			}
			// 🛡️ G10 修复：RPD 只统计当日的计数
			if entry, ok := g.rpdLogs[k]; ok && entry.day == today {
				rpdCount += entry.n
			}
		}

		specs[i].CurrentRPM = rpmCount
		specs[i].CurrentTPM = tpmCount
		specs[i].CurrentRPD = rpdCount

		// Deduct remaining
		remRPM := specs[i].LimitRPM - rpmCount
		if remRPM < 0 {
			remRPM = 0
		}
		remTPM := specs[i].LimitTPM - tpmCount
		if remTPM < 0 {
			remTPM = 0
		}
		remRPD := specs[i].LimitRPD - rpdCount
		if remRPD < 0 {
			remRPD = 0
		}

		specs[i].RemRPM = remRPM
		specs[i].RemTPM = remTPM
		specs[i].RemRPD = remRPD
	}

	return specs
}

func (g *Governor) GetAccountUsage(accountID string) map[string]ModelQuotaSpec {
	specs := g.GetAccountModelSpecs(accountID)
	res := make(map[string]ModelQuotaSpec)
	for _, s := range specs {
		res[s.ModelID] = s
	}
	return res
}

func (g *Governor) startPruner() {
	ticker := time.NewTicker(30 * time.Second)
	for range ticker.C {
		g.mu.Lock()
		now := time.Now()
		oneMinAgo := now.Add(-1 * time.Minute)

		for k, timestamps := range g.requestLogs {
			var fresh []time.Time
			for _, t := range timestamps {
				if t.After(oneMinAgo) {
					fresh = append(fresh, t)
				}
			}
			if len(fresh) == 0 {
				delete(g.requestLogs, k)
			} else {
				g.requestLogs[k] = fresh
			}
		}
		// 🛡️ G10 修复：同步清理超过一分钟的 token 事件与昨日之前的 RPD 条目，防止 map 无限增长
		for k, events := range g.tokenLogs {
			var fresh []tokenEvent
			for _, ev := range events {
				if ev.t.After(oneMinAgo) {
					fresh = append(fresh, ev)
				}
			}
			if len(fresh) == 0 {
				delete(g.tokenLogs, k)
			} else {
				g.tokenLogs[k] = fresh
			}
		}
		today := now.Format("2006-01-02")
		for k, entry := range g.rpdLogs {
			if entry.day != today {
				delete(g.rpdLogs, k)
			}
		}
		g.mu.Unlock()
	}
}
