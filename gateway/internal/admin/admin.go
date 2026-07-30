package admin

import (
	"bytes"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"net/http"
	"sort"
	"strings"
	"sync"
	"time"

	"gemini-enhanced-gateway/internal/config"
	"gemini-enhanced-gateway/internal/db"
	"gemini-enhanced-gateway/internal/governor"
	"gemini-enhanced-gateway/internal/pool"
)

type AdminHandler struct {
	cfg          *config.Config
	pool         *pool.Pool
	db           *db.DB
	cachedModels []ModelMeta
	modelsMu     sync.RWMutex
}

type ModelMeta struct {
	ID               string `json:"id"`
	DisplayName      string `json:"display_name"`
	Description      string `json:"description"`
	Category         string `json:"category"`
	RPD              int    `json:"rpd"`
	RPM              int    `json:"rpm"`
	TPM              string `json:"tpm"`
	InputTokenLimit  int    `json:"input_limit"`
	OutputTokenLimit int    `json:"output_limit"`
	Status           string `json:"status"`
}

func NewAdminHandler(cfg *config.Config, p *pool.Pool, database *db.DB) *AdminHandler {
	ah := &AdminHandler{
		cfg:  cfg,
		pool: p,
		db:   database,
	}
	ah.initDefaultModels()
	return ah
}

func (a *AdminHandler) initDefaultModels() {
	a.modelsMu.Lock()
	defer a.modelsMu.Unlock()

	// 100% Calibrated models strictly matching agents-api/rate-limit.txt (12 Models Only)
	calibrated := []ModelMeta{
		{ID: "antigravity", DisplayName: "Antigravity", Category: "代理模型", RPD: 100, RPM: 60, TPM: "100K", Status: "active"},
		{ID: "gemini-2.5-flash", DisplayName: "Gemini 2.5 Flash", Category: "文本输出模型", RPD: 20, RPM: 5, TPM: "250K", Status: "active"},
		{ID: "gemini-2.5-flash-lite", DisplayName: "Gemini 2.5 Flash Lite", Category: "文本输出模型", RPD: 20, RPM: 10, TPM: "250K", Status: "active"},
		{ID: "gemini-3-flash", DisplayName: "Gemini 3 Flash", Category: "文本输出模型", RPD: 20, RPM: 5, TPM: "250K", Status: "active"},
		{ID: "gemini-3.1-flash-lite", DisplayName: "Gemini 3.1 Flash Lite", Category: "文本输出模型", RPD: 500, RPM: 15, TPM: "250K", Status: "active"},
		{ID: "gemini-3.5-flash", DisplayName: "Gemini 3.5 Flash", Category: "文本输出模型", RPD: 20, RPM: 5, TPM: "250K", Status: "active"},
		{ID: "gemini-3.5-flash-lite", DisplayName: "Gemini 3.5 Flash Lite", Category: "文本输出模型", RPD: 500, RPM: 15, TPM: "250K", Status: "active"},
		{ID: "gemini-3.6-flash", DisplayName: "Gemini 3.6 Flash", Category: "文本输出模型", RPD: 20, RPM: 5, TPM: "250K", Status: "active"},
		{ID: "gemini-embedding-001", DisplayName: "Gemini Embedding 1", Category: "向量模型", RPD: 1000, RPM: 100, TPM: "30K", Status: "active"},
		{ID: "gemini-embedding-2", DisplayName: "Gemini Embedding 2", Category: "向量模型", RPD: 1000, RPM: 100, TPM: "30K", Status: "active"},
		{ID: "gemma-4-26b-it", DisplayName: "Gemma 4 26B", Category: "文本输出模型", RPD: 14400, RPM: 30, TPM: "16K", Status: "active"},
		{ID: "gemma-4-31b-it", DisplayName: "Gemma 4 31B", Category: "文本输出模型", RPD: 14400, RPM: 30, TPM: "16K", Status: "active"},
	}

	a.cachedModels = calibrated
	if a.db != nil {
		var dbList []db.ModelMetaDB
		for _, m := range calibrated {
			dbList = append(dbList, db.ModelMetaDB{
				ID:               m.ID,
				DisplayName:      m.DisplayName,
				Description:      m.Description,
				Category:         m.Category,
				RPD:              m.RPD,
				RPM:              m.RPM,
				TPM:              m.TPM,
				InputTokenLimit:  m.InputTokenLimit,
				OutputTokenLimit: m.OutputTokenLimit,
				Status:           m.Status,
			})
		}
		_ = a.db.SaveModelsCache(dbList)
	}
}

func (a *AdminHandler) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "application/json")

	path := r.URL.Path

	switch path {
	case "/api/admin/stats":
		a.handleStats(w, r)
	case "/api/admin/analytics":
		a.handleAnalytics(w, r)
	case "/api/admin/analytics/charts":
		a.handleChartAnalytics(w, r)
	case "/api/admin/governor/status":
		a.handleGovernorStatus(w, r)
	case "/api/admin/accounts":
		if r.Method == http.MethodGet {
			a.handleListAccounts(w, r)
		} else if r.Method == http.MethodPost {
			a.handleUpsertAccount(w, r)
		} else if r.Method == http.MethodDelete {
			a.handleDeleteAccount(w, r)
		} else {
			http.Error(w, `{"error": "method not allowed"}`, http.StatusMethodNotAllowed)
		}
	case "/api/admin/accounts/batch":
		a.handleBatchImport(w, r)
	case "/api/admin/accounts/batch-test":
		a.handleBatchTest(w, r)
	case "/api/admin/accounts/reset":
		a.handleResetCooldown(w, r)
	case "/api/admin/accounts/toggle":
		a.handleToggleStatus(w, r)
	case "/api/admin/accounts/test":
		a.handleTestAccount(w, r)
	case "/api/admin/tokens":
		if r.Method == http.MethodGet {
			a.handleListTokens(w, r)
		} else if r.Method == http.MethodPost {
			a.handleCreateToken(w, r)
		} else if r.Method == http.MethodDelete {
			a.handleDeleteToken(w, r)
		}
	case "/api/admin/logs":
		a.handleLogs(w, r)
	case "/api/admin/tasks":
		a.handleTaskList(w, r)
	case "/api/admin/models":
		a.handleModels(w, r)
	case "/api/admin/models/fetch-official":
		a.handleFetchOfficialModels(w, r)
	case "/api/admin/mapping":
		if r.Method == http.MethodGet {
			json.NewEncoder(w).Encode(a.cfg.Mapping)
		} else if r.Method == http.MethodPost {
			var m map[string]string
			if err := json.NewDecoder(r.Body).Decode(&m); err == nil {
				a.cfg.Mapping = m
				json.NewEncoder(w).Encode(map[string]interface{}{"status": "ok", "mapping": m})
			}
		}
	case "/api/admin/settings":
		if r.Method == http.MethodGet {
			json.NewEncoder(w).Encode(a.cfg)
		} else if r.Method == http.MethodPost {
			var update struct {
				BaseURL           string `json:"gemini_base_url"`
				PrefixLocality    bool   `json:"enable_prefix_locality"`
				CooldownSec       int    `json:"default_cooldown_sec"`
				ExplicitThreshold int    `json:"explicit_cache_threshold_tokens"`
			}
			if err := json.NewDecoder(r.Body).Decode(&update); err == nil {
				if update.BaseURL != "" {
					a.cfg.Gateway.GeminiBaseURL = update.BaseURL
				}
				a.cfg.Scheduler.EnablePrefixLocality = update.PrefixLocality
				if update.CooldownSec > 0 {
					a.cfg.Scheduler.DefaultCooldownSec = update.CooldownSec
				}
				if update.ExplicitThreshold > 0 {
					a.cfg.Gateway.ExplicitCacheThreshold = update.ExplicitThreshold
				}
				json.NewEncoder(w).Encode(map[string]interface{}{"status": "ok", "message": "settings updated"})
			}
		}
	default:
		http.Error(w, `{"error": "admin endpoint not found"}`, http.StatusNotFound)
	}
}

func (a *AdminHandler) handleGovernorStatus(w http.ResponseWriter, r *http.Request) {
	accountID := r.URL.Query().Get("account_id")
	accounts := a.pool.GetAllAccounts()

	if accountID != "" {
		specs := governor.GlobalGovernor.GetAccountModelSpecs(accountID)
		json.NewEncoder(w).Encode(map[string]interface{}{
			"account_id":  accountID,
			"model_specs": specs,
		})
		return
	}

	specs := governor.GlobalGovernor.GetModelSpecs()
	sort.Slice(accounts, func(i, j int) bool {
		if accounts[i].Config.Priority != accounts[j].Config.Priority {
			return accounts[i].Config.Priority > accounts[j].Config.Priority
		}
		return accounts[i].Config.ID < accounts[j].Config.ID
	})

	accountUsageMap := make(map[string][]governor.ModelQuotaSpec)
	for _, acc := range accounts {
		accountUsageMap[acc.Config.ID] = governor.GlobalGovernor.GetAccountModelSpecs(acc.Config.ID)
	}

	json.NewEncoder(w).Encode(map[string]interface{}{
		"model_specs":       specs,
		"accounts":          maskAccountStatuses(accounts), // 🛡️ G1 掩码防泄漏
		"account_usage_map": accountUsageMap,
	})
}

func (a *AdminHandler) handleStats(w http.ResponseWriter, r *http.Request) {
	accounts := a.pool.GetAllAccounts()
	totalKeys := len(accounts)
	coolingDownKeys := 0
	var totalRequests int64
	var totalFailures int64

	for _, acc := range accounts {
		if acc.IsCoolingDown {
			coolingDownKeys++
		}
		totalRequests += acc.TotalRequests
		totalFailures += acc.FailedRequests
	}

	successRate := 100.0
	if totalRequests > 0 {
		successRate = float64(totalRequests-totalFailures) / float64(totalRequests) * 100.0
	}

	json.NewEncoder(w).Encode(map[string]interface{}{
		"total_keys":      totalKeys,
		"active_keys":     totalKeys - coolingDownKeys,
		"cooldown_keys":   coolingDownKeys,
		"total_requests":  totalRequests,
		"total_failures":  totalFailures,
		"success_rate":    fmt.Sprintf("%.1f%%", successRate),
		"gemini_base_url": a.cfg.Gateway.GeminiBaseURL,
		"prefix_locality": a.cfg.Scheduler.EnablePrefixLocality,
		"model_mappings":  len(a.cfg.Mapping),
	})
}

func (a *AdminHandler) handleAnalytics(w http.ResponseWriter, r *http.Request) {
	var totalPrompt, totalCached, totalCompletion int64
	row := a.db.QueryRow(`
		SELECT COALESCE(SUM(prompt_tokens), 0), COALESCE(SUM(cached_tokens), 0), COALESCE(SUM(completion_tokens), 0)
		FROM audit_logs
	`)
	_ = row.Scan(&totalPrompt, &totalCached, &totalCompletion)

	json.NewEncoder(w).Encode(map[string]interface{}{
		"prompt_tokens":     totalPrompt,
		"cached_tokens":     totalCached,
		"completion_tokens": totalCompletion,
		"kv_cache_saved":    fmt.Sprintf("%d Tokens", totalCached),
	})
}

func (a *AdminHandler) handleChartAnalytics(w http.ResponseWriter, r *http.Request) {
	timeframe := r.URL.Query().Get("timeframe")
	modelFilter := r.URL.Query().Get("model")

	timeFormat := "%H:%M"
	whereClause := "1=1"
	var args []interface{}

	switch timeframe {
	case "1h":
		whereClause += " AND created_at >= datetime('now', '-1 hour')"
		timeFormat = "%H:%M"
	case "7d":
		whereClause += " AND created_at >= datetime('now', '-7 days')"
		timeFormat = "%m-%d"
	case "all":
		timeFormat = "%m-%d %H:00"
	default: // 24h
		whereClause += " AND created_at >= datetime('now', '-24 hours')"
		timeFormat = "%H:00"
	}

	if modelFilter != "" && modelFilter != "all" {
		whereClause += " AND model = ?"
		args = append(args, modelFilter)
	}

	timeLabels := make([]string, 0)
	reqCounts := make([]int, 0)
	latencies := make([]int, 0)

	queryStr := fmt.Sprintf(`
		SELECT strftime('%s', created_at) AS time_slot, COUNT(*) AS req_count, CAST(AVG(latency_ms) AS INTEGER) AS avg_latency
		FROM audit_logs
		WHERE %s
		GROUP BY strftime('%s', created_at)
		ORDER BY min(id) ASC
		LIMIT 24
	`, timeFormat, whereClause, timeFormat)

	rows, err := a.db.Query(queryStr, args...)
	if err == nil {
		defer rows.Close()
		for rows.Next() {
			var slot string
			var cnt, avgLat int
			if err := rows.Scan(&slot, &cnt, &avgLat); err == nil {
				timeLabels = append(timeLabels, slot)
				reqCounts = append(reqCounts, cnt)
				latencies = append(latencies, avgLat)
			}
		}
	}

	if len(timeLabels) == 0 {
		timeLabels = []string{time.Now().Format("15:04")}
		reqCounts = []int{0}
		latencies = []int{0}
	}

	modelMap := make(map[string]int)
	mRows, mErr := a.db.Query(`SELECT model, COUNT(*) FROM audit_logs GROUP BY model`)
	if mErr == nil {
		defer mRows.Close()
		for mRows.Next() {
			var m string
			var cnt int
			if err := mRows.Scan(&m, &cnt); err == nil {
				modelMap[m] = cnt
			}
		}
	}

	modelLabels := make([]string, 0)
	modelData := make([]int, 0)
	for m, c := range modelMap {
		modelLabels = append(modelLabels, m)
		modelData = append(modelData, c)
	}

	if len(modelLabels) == 0 {
		modelLabels = []string{"暂无请求调用记录"}
		modelData = []int{1}
	}

	accounts := a.pool.GetAllAccounts()
	activeCount := 0
	cooldownCount := 0
	disabledCount := 0
	for _, acc := range accounts {
		if acc.Config.Status == "disabled" {
			disabledCount++
		} else if acc.IsCoolingDown {
			cooldownCount++
		} else {
			activeCount++
		}
	}

	json.NewEncoder(w).Encode(map[string]interface{}{
		"time_labels":  timeLabels,
		"req_counts":   reqCounts,
		"latencies":    latencies,
		"model_labels": modelLabels,
		"model_data":   modelData,
		"channel_health": map[string]int{
			"active":   activeCount,
			"cooldown": cooldownCount,
			"disabled": disabledCount,
		},
	})
}

// 🛡️ G1 密钥脱敏：保留前 8 字符 + "****"，长度不足 8 则全掩码
func maskSecret(s string) string {
	if s == "" {
		return ""
	}
	if len(s) < 8 {
		return "****"
	}
	return s[:8] + "****"
}

// maskAccountStatuses 对账户列表做密钥脱敏，返回脱敏副本，不污染池内真实配置
func maskAccountStatuses(accounts []*pool.AccountStatus) []*pool.AccountStatus {
	masked := make([]*pool.AccountStatus, 0, len(accounts))
	for _, acc := range accounts {
		item := *acc
		item.Config.APIKey = maskSecret(item.Config.APIKey)
		item.Config.BearerToken = maskSecret(item.Config.BearerToken)
		masked = append(masked, &item)
	}
	return masked
}

func (a *AdminHandler) handleListAccounts(w http.ResponseWriter, r *http.Request) {
	// 🛡️ G1 修复：账户列表返回前对 api_key / bearer_token 掩码，杜绝明文 Key 泄漏
	accounts := maskAccountStatuses(a.pool.GetAllAccounts())
	json.NewEncoder(w).Encode(map[string]interface{}{
		"accounts": accounts,
	})
}

func (a *AdminHandler) handleUpsertAccount(w http.ResponseWriter, r *http.Request) {
	var accCfg config.AccountConfig
	if err := json.NewDecoder(r.Body).Decode(&accCfg); err != nil {
		http.Error(w, `{"error": "invalid JSON body"}`, http.StatusBadRequest)
		return
	}

	if accCfg.ID == "" {
		accCfg.ID = fmt.Sprintf("%d", time.Now().UnixNano()/1e6)
	}
	if accCfg.Name == "" {
		accCfg.Name = "ASchenmo Key " + accCfg.ID
	}
	if accCfg.Type == "" {
		accCfg.Type = "Google Gemini"
	}
	if accCfg.Weight == 0 {
		accCfg.Weight = 10
	}
	if accCfg.Status == "" {
		accCfg.Status = "enabled"
	}

	// 🛡️ G1 防回写覆盖：列表已脱敏，前端编辑/调优先级时会回传掩码值（"****" 结尾），
	// 此时保留库内真实密钥，避免明文 Key 被掩码字符串顶掉
	if existing, ok := a.pool.GetAccountRaw(accCfg.ID); ok {
		if accCfg.APIKey == "" || strings.HasSuffix(accCfg.APIKey, "****") {
			accCfg.APIKey = existing.APIKey
		}
		if accCfg.BearerToken == "" || strings.HasSuffix(accCfg.BearerToken, "****") {
			accCfg.BearerToken = existing.BearerToken
		}
	}

	a.pool.UpsertAccount(accCfg)
	// 🛡️ G1 响应回显同样脱敏
	accCfg.APIKey = maskSecret(accCfg.APIKey)
	accCfg.BearerToken = maskSecret(accCfg.BearerToken)
	json.NewEncoder(w).Encode(map[string]interface{}{
		"status":  "ok",
		"message": "account saved successfully",
		"account": accCfg,
	})
}

func (a *AdminHandler) handleBatchImport(w http.ResponseWriter, r *http.Request) {
	var body struct {
		KeysText string `json:"keys_text"`
		Group    string `json:"group"`
		Type     string `json:"type"`
		Name     string `json:"name"`
		Weight   int    `json:"weight"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		http.Error(w, `{"error": "invalid JSON payload"}`, http.StatusBadRequest)
		return
	}

	lines := strings.Split(body.KeysText, "\n")
	importedCount := 0

	for _, line := range lines {
		key := strings.TrimSpace(line)
		if key == "" || strings.HasPrefix(key, "#") {
			continue
		}

		accID := fmt.Sprintf("%d", time.Now().UnixNano()/1e5+int64(importedCount))
		name := body.Name
		if name == "" {
			name = "ASchenmo"
		}
		accType := body.Type
		if accType == "" {
			accType = "Google Gemini"
		}
		weight := body.Weight
		if weight <= 0 {
			weight = 10
		}

		cfg := config.AccountConfig{
			ID:     accID,
			Name:   name,
			Type:   accType,
			APIKey: key,
			Group:  body.Group,
			Weight: weight,
			Status: "enabled",
		}
		a.pool.UpsertAccount(cfg)
		importedCount++
	}

	json.NewEncoder(w).Encode(map[string]interface{}{
		"status":         "ok",
		"imported_count": importedCount,
		"message":        fmt.Sprintf("Successfully imported %d keys", importedCount),
	})
}

func (a *AdminHandler) handleBatchTest(w http.ResponseWriter, r *http.Request) {
	accounts := a.pool.GetAllAccounts()
	results := make([]map[string]interface{}, 0)
	var wg sync.WaitGroup
	var mu sync.Mutex

	for _, acc := range accounts {
		wg.Add(1)
		go func(status *pool.AccountStatus) {
			defer wg.Done()
			start := time.Now()
			// 🛡️ G5 修复：Key 只走请求头，防止 err.Error() 含完整 URL 泄漏到 admin 响应
			testURL := fmt.Sprintf("%s/v1beta/models/gemini-2.5-flash:generateContent", a.cfg.Gateway.GeminiBaseURL)
			reqBody := []byte(`{"contents":[{"parts":[{"text":"ping"}]}]}`)
			req, _ := http.NewRequest(http.MethodPost, testURL, bytes.NewBuffer(reqBody))
			req.Header.Set("Content-Type", "application/json")
			req.Header.Set("x-goog-api-key", status.Config.APIKey)

			client := &http.Client{Timeout: 6 * time.Second}
			resp, err := client.Do(req)
			latency := time.Since(start).Milliseconds()

			resItem := map[string]interface{}{
				"id":         status.Config.ID,
				"latency_ms": latency,
				"valid":      false,
			}

			if err != nil {
				resItem["error"] = sanitizeUpstreamErr(err)
				a.pool.MarkCooldown(status.Config.ID, time.Duration(a.cfg.Scheduler.DefaultCooldownSec)*time.Second)
			} else {
				defer resp.Body.Close()
				if resp.StatusCode == http.StatusOK {
					resItem["valid"] = true
					resItem["status_code"] = 200
					a.pool.SetResponseTime(status.Config.ID, latency)
					a.pool.ResetCooldown(status.Config.ID)
				} else {
					resItem["status_code"] = resp.StatusCode
					resItem["error"] = fmt.Sprintf("HTTP %d", resp.StatusCode)
					a.pool.MarkCooldown(status.Config.ID, time.Duration(a.cfg.Scheduler.DefaultCooldownSec)*time.Second)
				}
			}

			mu.Lock()
			results = append(results, resItem)
			mu.Unlock()
		}(acc)
	}

	wg.Wait()
	json.NewEncoder(w).Encode(map[string]interface{}{
		"total_tested": len(results),
		"results":      results,
	})
}

func (a *AdminHandler) handleToggleStatus(w http.ResponseWriter, r *http.Request) {
	id := r.URL.Query().Get("id")
	if id == "" {
		http.Error(w, `{"error": "missing id"}`, http.StatusBadRequest)
		return
	}

	if acc, ok := a.pool.GetAccountRaw(id); ok {
		if acc.Status == "enabled" {
			acc.Status = "disabled"
		} else {
			acc.Status = "enabled"
		}
		a.pool.UpsertAccount(*acc)
		json.NewEncoder(w).Encode(map[string]interface{}{"status": "ok", "new_status": acc.Status})
		return
	}

	http.Error(w, `{"error": "account not found"}`, http.StatusNotFound)
}

func (a *AdminHandler) handleDeleteAccount(w http.ResponseWriter, r *http.Request) {
	id := r.URL.Query().Get("id")
	if id == "" {
		http.Error(w, `{"error": "missing account id"}`, http.StatusBadRequest)
		return
	}

	a.pool.RemoveAccount(id)
	json.NewEncoder(w).Encode(map[string]interface{}{
		"status":  "ok",
		"message": "account deleted successfully",
	})
}

func (a *AdminHandler) handleResetCooldown(w http.ResponseWriter, r *http.Request) {
	id := r.URL.Query().Get("id")
	if id == "" {
		http.Error(w, `{"error": "missing account id"}`, http.StatusBadRequest)
		return
	}

	a.pool.ResetCooldown(id)
	json.NewEncoder(w).Encode(map[string]interface{}{
		"status":  "ok",
		"message": "cooldown reset successfully",
	})
}

func (a *AdminHandler) handleTestAccount(w http.ResponseWriter, r *http.Request) {
	var body struct {
		ID          string `json:"id"`
		APIKey      string `json:"api_key"`
		BearerToken string `json:"bearer_token"`
		Model       string `json:"model"`
	}
	_ = json.NewDecoder(r.Body).Decode(&body)

	id := body.ID
	if id == "" {
		id = r.URL.Query().Get("id")
	}

	apiKey := body.APIKey
	if apiKey == "" && id != "" {
		if acc, ok := a.pool.GetAccountRaw(id); ok {
			apiKey = acc.APIKey
		}
	}

	if apiKey == "" {
		http.Error(w, `{"error": "no API Key provided"}`, http.StatusBadRequest)
		return
	}

	targetModels := []string{"gemini-3.5-flash-lite", "gemini-2.5-flash", "gemini-2.5-pro", "gemini-3.6-flash"}
	if body.Model != "" && body.Model != "all" {
		targetModels = []string{body.Model}
	}

	type TestModelResult struct {
		Model      string `json:"model"`
		StatusCode int    `json:"status_code"`
		Valid      bool   `json:"valid"`
		LatencyMs  int64  `json:"latency_ms"`
		Error      string `json:"error,omitempty"`
	}

	modelResults := make([]TestModelResult, 0)
	var overallValid bool = true
	var minLatency int64 = 999999

	client := &http.Client{Timeout: 8 * time.Second}

	for _, m := range targetModels {
		start := time.Now()
		// 🛡️ G5 修复：Key 只走请求头
		testURL := fmt.Sprintf("%s/v1beta/models/%s:generateContent", a.cfg.Gateway.GeminiBaseURL, m)
		reqBody := []byte(`{"contents":[{"parts":[{"text":"ping"}]}]}`)

		req, _ := http.NewRequest(http.MethodPost, testURL, bytes.NewBuffer(reqBody))
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("x-goog-api-key", apiKey)

		resp, err := client.Do(req)
		latency := time.Since(start).Milliseconds()

		if latency < minLatency {
			minLatency = latency
		}

		res := TestModelResult{
			Model:     m,
			LatencyMs: latency,
		}

		if err != nil {
			res.Valid = false
			res.StatusCode = 0
			res.Error = sanitizeUpstreamErr(err)
			overallValid = false
		} else {
			res.StatusCode = resp.StatusCode
			resp.Body.Close()
			if resp.StatusCode == http.StatusOK {
				res.Valid = true
			} else if resp.StatusCode == http.StatusTooManyRequests {
				res.Valid = false
				res.Error = "429 Rate Limit Exceeded (配额爆表)"
				overallValid = false
			} else {
				res.Valid = false
				res.Error = fmt.Sprintf("HTTP %d Forbidden/Unavailable for this Key", resp.StatusCode)
				overallValid = false
			}
		}

		modelResults = append(modelResults, res)
	}

	if id != "" {
		if overallValid {
			a.pool.SetResponseTime(id, minLatency)
			a.pool.ResetCooldown(id)
		} else {
			hasOneSuccess := false
			for _, r := range modelResults {
				if r.Valid {
					hasOneSuccess = true
					break
				}
			}
			if !hasOneSuccess {
				a.pool.MarkCooldown(id, time.Duration(a.cfg.Scheduler.DefaultCooldownSec)*time.Second)
			} else {
				a.pool.SetResponseTime(id, minLatency)
			}
		}
	}

	json.NewEncoder(w).Encode(map[string]interface{}{
		"valid":         overallValid,
		"id":            id,
		"model_results": modelResults,
		"min_latency":   minLatency,
	})
}

type GatewayTokenItem struct {
	ID        string `json:"id"`
	Name      string `json:"name"`
	Token     string `json:"token"`
	Status    string `json:"status"`
	CreatedAt string `json:"created_at"`
}

func (a *AdminHandler) handleListTokens(w http.ResponseWriter, r *http.Request) {
	rows, err := a.db.Query(`SELECT id, name, token, status, COALESCE(created_at, CURRENT_TIMESTAMP) FROM gateway_tokens ORDER BY id DESC`)
	var tokens []GatewayTokenItem

	if err == nil {
		defer rows.Close()
		for rows.Next() {
			var t GatewayTokenItem
			if err := rows.Scan(&t.ID, &t.Name, &t.Token, &t.Status, &t.CreatedAt); err == nil {
				tokens = append(tokens, t)
			}
		}
	}

	json.NewEncoder(w).Encode(map[string]interface{}{
		"tokens": tokens,
	})
}

func (a *AdminHandler) handleCreateToken(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Name  string `json:"name"`
		Token string `json:"token"`
	}
	_ = json.NewDecoder(r.Body).Decode(&body)

	if body.Name == "" {
		body.Name = "Desktop App Token"
	}
	if body.Token == "" {
		b := make([]byte, 24)
		_, _ = rand.Read(b)
		body.Token = "sk-gemini-" + hex.EncodeToString(b)
	}

	id := fmt.Sprintf("tok_%d", time.Now().UnixNano()/1e6)
	_, err := a.db.Exec(`INSERT INTO gateway_tokens (id, name, token, status) VALUES (?, ?, ?, 'enabled')`, id, body.Name, body.Token)
	if err != nil {
		http.Error(w, fmt.Sprintf(`{"error": "failed to insert token: %s"}`, sanitizeUpstreamErr(err)), http.StatusInternalServerError)
		return
	}

	json.NewEncoder(w).Encode(map[string]interface{}{"status": "ok", "token": body.Token, "id": id, "name": body.Name})
}

func (a *AdminHandler) handleDeleteToken(w http.ResponseWriter, r *http.Request) {
	id := r.URL.Query().Get("id")
	if id != "" {
		_, _ = a.db.Exec(`DELETE FROM gateway_tokens WHERE id = ?`, id)
	}
	json.NewEncoder(w).Encode(map[string]interface{}{"status": "ok"})
}

func (a *AdminHandler) handleLogs(w http.ResponseWriter, r *http.Request) {
	rows, err := a.db.Query(`
		SELECT id, request_id, task_id, account_id, pipeline, model, prompt_tokens, cached_tokens, completion_tokens, latency_ms, status_code, created_at
		FROM audit_logs ORDER BY id DESC LIMIT 50
	`)

	var logs []map[string]interface{}
	if err == nil {
		defer rows.Close()
		for rows.Next() {
			var id, prompt, cached, completion, latency, statusCode int
			var reqID, taskID, accID, pipeline, model, createdAt string
			if err := rows.Scan(&id, &reqID, &taskID, &accID, &pipeline, &model, &prompt, &cached, &completion, &latency, &statusCode, &createdAt); err == nil {
				logs = append(logs, map[string]interface{}{
					"id":                id,
					"request_id":        reqID,
					"account_id":        accID,
					"pipeline":          pipeline,
					"model":             model,
					"prompt_tokens":     prompt,
					"cached_tokens":     cached,
					"completion_tokens": completion,
					"latency_ms":        latency,
					"status_code":       statusCode,
					"created_at":        createdAt,
				})
			}
		}
	}

	json.NewEncoder(w).Encode(map[string]interface{}{
		"logs": logs,
	})
}

func (a *AdminHandler) handleTaskList(w http.ResponseWriter, r *http.Request) {
	rows, err := a.db.Query(`
		SELECT id, session_id, model, status, prompt_summary, result_summary, created_at, updated_at
		FROM tasks ORDER BY updated_at DESC LIMIT 30
	`)

	var tasks []map[string]interface{}
	if err == nil {
		defer rows.Close()
		for rows.Next() {
			var id, sessionID, model, status, promptSum, resultSum, createdAt, updatedAt string
			if err := rows.Scan(&id, &sessionID, &model, &status, &promptSum, &resultSum, &createdAt, &updatedAt); err == nil {
				tasks = append(tasks, map[string]interface{}{
					"id":             id,
					"session_id":     sessionID,
					"model":          model,
					"status":         status,
					"prompt_summary": promptSum,
					"result_summary": resultSum,
					"created_at":     createdAt,
					"updated_at":     updatedAt,
				})
			}
		}
	}

	json.NewEncoder(w).Encode(map[string]interface{}{
		"tasks": tasks,
	})
}

func (a *AdminHandler) GetCachedModels() []ModelMeta {
	a.modelsMu.RLock()
	defer a.modelsMu.RUnlock()
	res := make([]ModelMeta, len(a.cachedModels))
	copy(res, a.cachedModels)
	return res
}

func sanitizeUpstreamErr(err error) string {
	if err == nil {
		return ""
	}
	errStr := err.Error()
	if idx := strings.Index(errStr, "http"); idx >= 0 {
		if end := strings.IndexAny(errStr[idx:], " \t\n\r\"']"); end > 0 {
			errStr = errStr[:idx] + "[upstream]" + errStr[idx+end:]
		} else {
			errStr = errStr[:idx] + "[upstream]"
		}
	}
	return errStr
}

func (a *AdminHandler) handleModels(w http.ResponseWriter, r *http.Request) {
	a.modelsMu.RLock()
	defer a.modelsMu.RUnlock()

	json.NewEncoder(w).Encode(map[string]interface{}{
		"models":   a.cachedModels,
		"mappings": a.cfg.Mapping,
	})
}

func (a *AdminHandler) handleFetchOfficialModels(w http.ResponseWriter, r *http.Request) {
	acc, ok := a.pool.SelectRoundRobin()
	if !ok || acc.APIKey == "" {
		http.Error(w, `{"error": "no active API Key in pool to query official endpoint"}`, http.StatusBadRequest)
		return
	}

	// 🛡️ G5 修复：Key 只走请求头
	apiURL := fmt.Sprintf("%s/v1beta/models", a.cfg.Gateway.GeminiBaseURL)
	client := &http.Client{Timeout: 10 * time.Second}
	modelsReq, _ := http.NewRequest(http.MethodGet, apiURL, nil)
	modelsReq.Header.Set("x-goog-api-key", acc.APIKey)
	resp, err := client.Do(modelsReq)

	if err != nil || resp.StatusCode != http.StatusOK {
		http.Error(w, `{"error": "failed to query official Gemini models endpoint"}`, http.StatusInternalServerError)
		return
	}
	defer resp.Body.Close()

	var officialResp struct {
		Models []struct {
			Name             string `json:"name"`
			DisplayName      string `json:"displayName"`
			Description      string `json:"description"`
			InputTokenLimit  int    `json:"inputTokenLimit"`
			OutputTokenLimit int    `json:"outputTokenLimit"`
		} `json:"models"`
	}

	if err := json.NewDecoder(resp.Body).Decode(&officialResp); err != nil {
		http.Error(w, `{"error": "invalid response format from official endpoint"}`, http.StatusInternalServerError)
		return
	}

	var fetched []ModelMeta

	fetched = append(fetched, ModelMeta{
		ID:          "antigravity",
		DisplayName: "Antigravity Agent",
		Category:    "代理模型",
		RPD:         100,
		RPM:         60,
		TPM:         "100K",
		Status:      "active",
	})

	for _, m := range officialResp.Models {
		id := strings.TrimPrefix(m.Name, "models/")
		category := "文本输出模型"
		rpm := 5
		rpd := 20
		tpm := "250K"

		if strings.Contains(id, "embedding") || strings.Contains(id, "embed") {
			category = "向量模型"
			rpm = 100
			rpd = 1000
			tpm = "30K"
		} else if strings.Contains(id, "tts") || strings.Contains(id, "image") || strings.Contains(id, "banana") {
			category = "多模态生成模型"
		}

		// Filter out 0-RPD paid-only / unavailable models
		if strings.Contains(id, "imagen") || strings.Contains(id, "veo") || strings.Contains(id, "lyria") || strings.Contains(id, "aqa") {
			rpd = 0
		} else if category == "向量模型" {
			// keep rpd 1000
		} else if strings.Contains(id, "lite") {
			rpm = 15
			rpd = 500
			if strings.Contains(id, "2.5") {
				rpm = 10
				rpd = 20
			}
		} else if strings.Contains(id, "pro") {
			rpm = 2
			rpd = 20
			tpm = "32K"
		} else if strings.Contains(id, "tts") {
			rpm = 3
			rpd = 10
			tpm = "10K"
		}

		if rpd == 0 {
			continue // Filter out models with 0 free daily limit
		}

		fetched = append(fetched, ModelMeta{
			ID:               id,
			DisplayName:      m.DisplayName,
			Description:      m.Description,
			Category:         category,
			RPD:              rpd,
			RPM:              rpm,
			TPM:              tpm,
			InputTokenLimit:  m.InputTokenLimit,
			OutputTokenLimit: m.OutputTokenLimit,
			Status:           "active",
		})
	}

	sort.Slice(fetched, func(i, j int) bool {
		return fetched[i].RPD > fetched[j].RPD
	})

	a.modelsMu.Lock()
	a.cachedModels = fetched
	a.modelsMu.Unlock()

	if a.db != nil {
		var dbList []db.ModelMetaDB
		for _, m := range fetched {
			dbList = append(dbList, db.ModelMetaDB{
				ID:               m.ID,
				DisplayName:      m.DisplayName,
				Description:      m.Description,
				Category:         m.Category,
				RPD:              m.RPD,
				RPM:              m.RPM,
				TPM:              m.TPM,
				InputTokenLimit:  m.InputTokenLimit,
				OutputTokenLimit: m.OutputTokenLimit,
				Status:           m.Status,
			})
		}
		_ = a.db.SaveModelsCache(dbList)
	}

	json.NewEncoder(w).Encode(map[string]interface{}{
		"status":        "ok",
		"models":        fetched,
		"total_fetched": len(fetched),
		"message":       fmt.Sprintf("Successfully fetched %d official free-tier models", len(fetched)),
	})
}
