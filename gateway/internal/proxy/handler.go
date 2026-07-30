package proxy

import (
	"archive/tar"
	"bufio"
	"bytes"
	"context"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"net/http"
	"strings"
	"sync"
	"time"

	"gemini-enhanced-gateway/internal/admin"
	"gemini-enhanced-gateway/internal/config"
	"gemini-enhanced-gateway/internal/db"
	"gemini-enhanced-gateway/internal/fallback"
	"gemini-enhanced-gateway/internal/governor"
	"gemini-enhanced-gateway/internal/hook"
	"gemini-enhanced-gateway/internal/mcp"
	"gemini-enhanced-gateway/internal/pool"
	"gemini-enhanced-gateway/internal/scheduler"
	"gemini-enhanced-gateway/internal/task"
)

func keyPrefix(k string) string {
	if len(k) < 8 {
		return k
	}
	return k[:8]
}

type SnapshotCacheItem struct {
	Data     []byte
	Retained int
	ExpireAt time.Time
}

var envAccountMap sync.Map         // envID (string) -> accountID (string)
var sessionInteractionMap sync.Map // sessionID (string) -> lastInteractionID (string)
var sessionEnvMap sync.Map         // sessionID (string) -> envID (string)
var snapshotCache sync.Map         // envID (string) -> SnapshotCacheItem
var fileAccountMap sync.Map        // fileUri / fileID (string) -> accID (string)

var dlClient = &http.Client{
	Timeout:   120 * time.Second,
	Transport: &http.Transport{MaxIdleConns: 50, MaxIdleConnsPerHost: 50},
}

type Handler struct {
	cfg         *config.Config
	pool        *pool.Pool
	sched       *scheduler.Scheduler
	taskMgr     *task.TaskManager
	adminH      *admin.AdminHandler
	hookEngine  *hook.HookEngine
	fallbackEng *fallback.FallbackEngine
	sidecarMgr  *mcp.SidecarManager
	db          *db.DB
	transport   *http.Transport
}

func NewHandler(cfg *config.Config, pool *pool.Pool, sched *scheduler.Scheduler, taskMgr *task.TaskManager, database *db.DB, hookEngine *hook.HookEngine, fallbackEng *fallback.FallbackEngine, sidecarMgr *mcp.SidecarManager) *Handler {
	return &Handler{
		cfg:         cfg,
		pool:        pool,
		sched:       sched,
		taskMgr:     taskMgr,
		adminH:      admin.NewAdminHandler(cfg, pool, database),
		hookEngine:  hookEngine,
		fallbackEng: fallbackEng,
		sidecarMgr:  sidecarMgr,
		db:          database,
		transport: &http.Transport{
			MaxIdleConns:        100,
			MaxIdleConnsPerHost: 100,
			IdleConnTimeout:     90 * time.Second,
			DisableCompression:  true,
		},
	}
}

func (h *Handler) isTokenValid(token string) bool {
	// 🛡️ G2 修复：空 token 直接拒绝；config tokens 为空时自然落到 DB 检查，不再整体短路放行
	if token == "" {
		return false
	}
	for _, t := range h.cfg.Gateway.Tokens {
		if subtle.ConstantTimeCompare([]byte(token), []byte(t)) == 1 {
			return true
		}
	}
	if h.db != nil {
		var count int
		row := h.db.QueryRow(`SELECT COUNT(*) FROM gateway_tokens WHERE token = ? AND status = 'enabled'`, token)
		if err := row.Scan(&count); err == nil && count > 0 {
			return true
		}
	}
	return false
}

func (h *Handler) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	// 1. Universal CORS Header Injection for Tauri / Electron / Web Desktop Client
	// GW-P2-D5: admin 路径收紧 CORS，不再暴露给所有 Origin
	if !strings.HasPrefix(r.URL.Path, "/admin") && !strings.HasPrefix(r.URL.Path, "/api/admin") {
		w.Header().Set("Access-Control-Allow-Origin", "*")
		w.Header().Set("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS, PUT, PATCH")
		w.Header().Set("Access-Control-Allow-Headers", "*")
		w.Header().Set("Access-Control-Expose-Headers", "*")
	}

	if r.Method == http.MethodOptions {
		w.WriteHeader(http.StatusNoContent)
		return
	}

	if r.URL.Path == "/admin" || r.URL.Path == "/admin/" {
		admin.ServeAdminUI(w, r)
		return
	}

	if strings.HasPrefix(r.URL.Path, "/api/admin") {
		// 🛡️ G1 修复：Admin API 必须携带与数据面相同的网关 Token（/admin 静态页面不含密钥，保持公开）
		authHeader := r.Header.Get("Authorization")
		adminToken := strings.TrimPrefix(authHeader, "Bearer ")
		if !h.isTokenValid(adminToken) {
			w.Header().Set("Content-Type", "application/json")
			w.WriteHeader(http.StatusUnauthorized)
			_, _ = w.Write([]byte(`{"error":"Unauthorized: invalid admin token"}`))
			return
		}
		h.adminH.ServeHTTP(w, r)
		return
	}

	if r.URL.Path == "/health" || r.URL.Path == "/v1/health" {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusOK)
		_ = json.NewEncoder(w).Encode(map[string]string{
			"status":      "ok",
			"environment": "production",
			"version":     "1.0.0-enhanced",
		})
		return
	}

	authHeader := r.Header.Get("Authorization")
	token := strings.TrimPrefix(authHeader, "Bearer ")
	if !h.isTokenValid(token) {
		http.Error(w, `{"error": "Unauthorized: invalid gateway token"}`, http.StatusUnauthorized)
		return
	}

	sessionID := r.Header.Get("X-Session-Id")
	if strings.EqualFold(r.Header.Get("X-Reset-Session"), "true") || strings.EqualFold(r.Header.Get("X-Clear-Session"), "true") {
		if sessionID != "" {
			h.ResetSession(sessionID)
		}
	}
	if r.Method == http.MethodDelete && strings.HasPrefix(r.URL.Path, "/v1/sessions/") {
		sID := strings.TrimPrefix(r.URL.Path, "/v1/sessions/")
		h.ResetSession(sID)
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusOK)
		_ = json.NewEncoder(w).Encode(map[string]string{"status": "ok", "message": "session lock reset successfully"})
		return
	}

	if strings.HasPrefix(r.URL.Path, "/v1/tasks") {
		h.handleTasksRoute(w, r)
		return
	}

	if r.Method == http.MethodPost && (r.URL.Path == "/api/v1/sessions" || r.URL.Path == "/v1/sessions") {
		w.Header().Set("Content-Type", "application/json")
		sessID := fmt.Sprintf("session_%d", time.Now().UnixNano())
		_ = json.NewEncoder(w).Encode(map[string]interface{}{
			"status":     "ok",
			"session_id": sessID,
			"agent":      "antigravity-preview-05-2026",
			"expires_at": time.Now().Add(24 * time.Hour).Format(time.RFC3339),
		})
		return
	}

	// 🛡️ G3 请求体大小防线：上传路由上限 120MB，其余路由上限 20MB，超限直接 413 拒绝
	var bodyLimit int64 = 20 << 20
	if strings.HasPrefix(r.URL.Path, "/upload/") || r.URL.Path == "/v1/files/upload" {
		bodyLimit = 120 << 20
	}
	r.Body = http.MaxBytesReader(w, r.Body, bodyLimit)
	bodyBytes, err := io.ReadAll(r.Body)
	if err != nil {
		var maxBytesErr *http.MaxBytesError
		if errors.As(err, &maxBytesErr) {
			log.Printf("[BodyGuard 🛡️] Rejected oversized body on %s (limit %d MB)", r.URL.Path, bodyLimit>>20)
			w.Header().Set("Content-Type", "application/json")
			w.WriteHeader(http.StatusRequestEntityTooLarge)
			_, _ = w.Write([]byte(`{"error":{"code":413,"message":"请求体超过大小限制。大文件/项目请使用 /v1/files/upload 或 environment.sources（Git/GCS）挂载，不要将 base64 内联到 prompt"}}`))
			return
		}
		http.Error(w, `{"error": "failed to read request body"}`, http.StatusBadRequest)
		return
	}

	if strings.HasPrefix(r.URL.Path, "/upload/") || r.URL.Path == "/v1/files/upload" {
		h.handleFilesUploadRoute(w, r, bodyBytes)
		return
	}

	if r.URL.Path == "/v1/models" || r.URL.Path == "/v1beta/models" || r.URL.Path == "/api/v1/models" {
		h.handleModelsRoute(w, r)
		return
	}

	if strings.HasPrefix(r.URL.Path, "/v1beta/files/") || strings.Contains(r.URL.Path, "/environments/") {
		if strings.Contains(r.URL.Path, "/environments/") && strings.HasSuffix(r.URL.Path, "/snapshot") {
			parts := strings.Split(r.URL.Path, "/")
			for i, p := range parts {
				if p == "environments" && i+1 < len(parts) {
					envID := parts[i+1]
					r.URL.Path = fmt.Sprintf("/v1beta/files/environment-%s:download", envID)
					r.URL.RawQuery = "alt=media"
					break
				}
			}
		}
		h.handleFilesDownloadRoute(w, r)
		return
	}

	if r.URL.Path == "/v1beta/interactions" || strings.HasSuffix(r.URL.Path, "/interactions") {
		h.handleInteractionsRoute(w, r, bodyBytes)
		return
	}

	if r.URL.Path == "/v1/chat/completions" {
		h.handleOpenAIChatCompletions(w, r, bodyBytes)
		return
	}

	h.handleNativeGeminiProxy(w, r, bodyBytes)
}

func (h *Handler) ResetSession(sessionID string) {
	h.sched.ResetSession(sessionID)
	sessionInteractionMap.Delete(sessionID)
	if envIDVal, ok := sessionEnvMap.LoadAndDelete(sessionID); ok {
		if envID, isStr := envIDVal.(string); isStr && envID != "" {
			snapshotCache.Delete(envID)
			envAccountMap.Delete(envID)
		}
	}
}

func (h *Handler) handleOpenAIChatCompletions(w http.ResponseWriter, r *http.Request, rawBody []byte) {
	var openAIReq struct {
		Model    string `json:"model"`
		Messages []struct {
			Role    string          `json:"role"`
			Content json.RawMessage `json:"content"`
		} `json:"messages"`
		Stream          bool   `json:"stream"`
		StreamOptions   *struct {
			IncludeUsage bool `json:"include_usage"`
		} `json:"stream_options"`
		SessionID       string `json:"session_id"`
		Group           string `json:"group"`
		EnableGrounding bool   `json:"enable_grounding"`
	}
	if err := json.Unmarshal(rawBody, &openAIReq); err != nil {
		http.Error(w, fmt.Sprintf(`{"error": {"message": "Invalid request body: %v"}}`, err), http.StatusBadRequest)
		w.Header().Set("Content-Type", "application/json")
		return
	}
	
	var extractedMsgs []struct {
		Role    string `json:"role"`
		Content string `json:"content"`
	}
	
	for _, m := range openAIReq.Messages {
		var s string
		if err := json.Unmarshal(m.Content, &s); err == nil {
			extractedMsgs = append(extractedMsgs, struct {
				Role    string `json:"role"`
				Content string `json:"content"`
			}{Role: m.Role, Content: s})
		} else {
			http.Error(w, `{"error": {"message": "Only string content is supported. OpenAI multimodal array format is not supported yet."}}`, http.StatusBadRequest)
			w.Header().Set("Content-Type", "application/json")
			return
		}
	}

	if openAIReq.Model == "" {
		openAIReq.Model = "gemini-2.5-flash-lite"
	}

	if mapped, exists := h.cfg.Mapping[openAIReq.Model]; exists {
		openAIReq.Model = mapped
	} else if openAIReq.Model == "antigravity" || strings.HasPrefix(strings.ToLower(openAIReq.Model), "antigravity") {
		openAIReq.Model = "gemini-2.5-flash"
	} else if strings.HasPrefix(openAIReq.Model, "gemini-3") || strings.HasPrefix(openAIReq.Model, "gemma-4") {
		openAIReq.Model = "gemini-2.5-flash"
	}

	sessionID := r.Header.Get("X-Session-Id")
	if openAIReq.SessionID != "" {
		sessionID = openAIReq.SessionID
	}

	group := r.Header.Get("X-Gateway-Group")
	if openAIReq.Group != "" {
		group = openAIReq.Group
	}

	if group == "memory-agent" {
		if !h.sched.CheckMemoryGovernor() {
			http.Error(w, `{"error": "Memory Agent Governor: rate limit cooldown active (RPM <= 5 limit)"}`, http.StatusTooManyRequests)
			return
		}
	}

	var prefixText strings.Builder
	for i, m := range extractedMsgs {
		if i > 1 {
			break
		}
		prefixText.WriteString(m.Content)
	}
	hash := sha256.Sum256([]byte(prefixText.String()))
	prefixHash := hex.EncodeToString(hash[:])

	geminiReqBody := transformOpenAIToGeminiWithGrounding(extractedMsgs, openAIReq.EnableGrounding, openAIReq.Model)

	maxRetries := 3
	for attempt := 0; attempt < maxRetries; attempt++ {
		var targetAccID string
		for _, m := range extractedMsgs {
			fileAccountMap.Range(func(key, val interface{}) bool {
				kStr, vStr := key.(string), val.(string)
				if strings.Contains(m.Content, kStr) {
					targetAccID = vStr
					return false
				}
				return true
			})
			if targetAccID != "" {
				break
			}
		}

		var acc *config.AccountConfig
		var strategy string
		var accID string

		if targetAccID != "" {
			if a, ok := h.pool.GetAccount(targetAccID); ok {
				acc = a
				accID = targetAccID
				strategy = "file_affinity"
			}
		}

		if acc == nil {
			acc, strategy, accID = h.sched.PickAccountByGroup(sessionID, prefixHash, group)
		}

		if acc == nil {
			http.Error(w, `{"error": "All accounts in pool are currently rate limited / cooling down"}`, http.StatusServiceUnavailable)
			return
		}

		log.Printf("[Proxy OpenAI] Attempt %d: Model=%s, Account=%s (Group=%s), Strategy=%s, Stream=%v", attempt+1, openAIReq.Model, accID, acc.Group, strategy, openAIReq.Stream)

		endpoint := ":generateContent"
		if openAIReq.Stream {
			endpoint = ":streamGenerateContent?alt=sse"
		}
		upstreamURL := fmt.Sprintf("%s/v1beta/models/%s%s", h.cfg.Gateway.GeminiBaseURL, openAIReq.Model, endpoint)

		req, err := http.NewRequestWithContext(r.Context(), "POST", upstreamURL, bytes.NewBuffer(geminiReqBody))
		if err != nil {
			http.Error(w, `{"error": "failed to create upstream request"}`, http.StatusInternalServerError)
			return
		}

		req.Header.Set("Content-Type", "application/json")
		if acc.APIKey != "" {
			// 🛡️ G5 修复：Key 只走请求头，不再冗余拼进 URL query
			req.Header.Set("x-goog-api-key", acc.APIKey)
		}

		startReq := time.Now()
		resp, err := h.transport.RoundTrip(req)
		latency := time.Since(startReq).Milliseconds()

		if err != nil || resp.StatusCode == http.StatusTooManyRequests || resp.StatusCode == http.StatusForbidden {
			if resp != nil {
				resp.Body.Close()
			}
			h.pool.MarkCooldown(accID, time.Duration(h.cfg.Scheduler.DefaultCooldownSec)*time.Second)
			continue
		}

		if resp.StatusCode != http.StatusOK {
			body, _ := io.ReadAll(resp.Body)
			bodyStr := string(body)
			resp.Body.Close()

			if resp.StatusCode == http.StatusTooManyRequests || strings.Contains(bodyStr, "Quota exceeded") || strings.Contains(bodyStr, "RESOURCE_EXHAUSTED") {
				log.Printf("[Proxy Pool 429] Key=%s hit quota limit, marking cooling down and retrying next key...", accID)
				h.pool.MarkCooldown(accID, time.Duration(h.cfg.Scheduler.DefaultCooldownSec)*time.Second)
				continue
			}

			log.Printf("[Proxy OpenAI Upstream Error] Status=%d, Model=%s, Body=%s", resp.StatusCode, openAIReq.Model, bodyStr)
			h.recordAuditLog("/v1/chat/completions", accID, openAIReq.Model, 0, 0, 0, latency, resp.StatusCode)
			w.WriteHeader(resp.StatusCode)
			_, _ = w.Write([]byte(bodyStr))
			return
		}

		if sessionID != "" {
			w.Header().Set("X-Gateway-Session-ID", sessionID)
		}
		w.Header().Set("X-Gateway-Account-ID", accID)
		w.Header().Set("X-Gateway-Account-Group", acc.Group)
		if openAIReq.EnableGrounding {
			w.Header().Set("X-Gateway-Grounding-Used", "true")
		}

		if openAIReq.Stream {
			includeUsage := openAIReq.StreamOptions != nil && openAIReq.StreamOptions.IncludeUsage
			promptTok, cachedTok, completionTok := h.streamGeminiToOpenAI(w, resp.Body, openAIReq.Model, includeUsage)
			h.recordAuditLog("/v1/chat/completions", accID, openAIReq.Model, promptTok, cachedTok, completionTok, latency, 200)
		} else {
			promptTok, cachedTok, completionTok := h.formatGeminiToOpenAI(w, resp.Body, openAIReq.Model)
			h.recordAuditLog("/v1/chat/completions", accID, openAIReq.Model, promptTok, cachedTok, completionTok, latency, 200)
		}
		return
	}

	http.Error(w, `{"error": "Upstream request failed after retries"}`, http.StatusBadGateway)
}

func (h *Handler) streamGeminiToOpenAI(w http.ResponseWriter, body io.Reader, model string, includeUsage bool) (int, int, int) {
	w.Header().Set("Content-Type", "text/event-stream")
	w.Header().Set("Cache-Control", "no-cache")
	w.Header().Set("Connection", "keep-alive")

	flusher, _ := w.(http.Flusher)
	scanner := bufio.NewScanner(body)
	// 🛡️ G9 修复：SSE 单行 JSON 携带大段代码/表格时极易超默认 64KB 上限，
	// 扩到 4MB 防止"流莫名中断、无 [DONE]、无报错"
	scanner.Buffer(make([]byte, 0, 1<<20), 4<<20)
	promptTokens := 0
	cachedTokens := 0
	completionTokens := 0

	for scanner.Scan() {
		line := scanner.Text()
		if strings.HasPrefix(line, "data: ") {
			dataStr := strings.TrimPrefix(line, "data: ")
			var gChunk struct {
				Candidates []struct {
					Content struct {
						Parts []struct {
							Text string `json:"text"`
						} `json:"parts"`
					} `json:"content"`
				} `json:"candidates"`
				UsageMetadata struct {
					PromptTokenCount        int `json:"promptTokenCount"`
					CachedContentTokenCount int `json:"cachedContentTokenCount"`
					CandidatesTokenCount    int `json:"candidatesTokenCount"`
				} `json:"usageMetadata"`
			}

			if err := json.Unmarshal([]byte(dataStr), &gChunk); err == nil {
				if gChunk.UsageMetadata.PromptTokenCount > 0 {
					promptTokens = gChunk.UsageMetadata.PromptTokenCount
				}
				if gChunk.UsageMetadata.CachedContentTokenCount > 0 {
					cachedTokens = gChunk.UsageMetadata.CachedContentTokenCount
				}
				if gChunk.UsageMetadata.CandidatesTokenCount > 0 {
					completionTokens = gChunk.UsageMetadata.CandidatesTokenCount
				}

				if len(gChunk.Candidates) > 0 {
					parts := gChunk.Candidates[0].Content.Parts
					if len(parts) > 0 {
						text := parts[0].Text
						oChunk := map[string]interface{}{
							"id":      fmt.Sprintf("chatcmpl-%d", time.Now().UnixNano()/1e6),
							"object":  "chat.completion.chunk",
							"created": time.Now().Unix(),
							"model":   model,
							"choices": []map[string]interface{}{
								{
									"index": 0,
									"delta": map[string]string{
										"role":    "assistant",
										"content": text,
									},
									"finish_reason": nil,
								},
							},
						}
						chunkBytes, _ := json.Marshal(oChunk)
						_, _ = w.Write([]byte("data: " + string(chunkBytes) + "\n\n"))
						if flusher != nil {
							flusher.Flush()
						}
					}
				}
			}
		}
	}

	// 🛡️ G9 修复：scanner 出错必须显式暴露，不再静默截断
	if sErr := scanner.Err(); sErr != nil {
		log.Printf("[SSE ⚠️] stream scanner error for model %s: %v", model, sErr)
		errChunk, _ := json.Marshal(map[string]interface{}{
			"error": map[string]string{"message": fmt.Sprintf("upstream stream interrupted: %v", sErr)},
		})
		_, _ = w.Write([]byte("data: " + string(errChunk) + "\n\n"))
	}

	if includeUsage {
		usageChunk := map[string]interface{}{
			"id":      fmt.Sprintf("chatcmpl-%d", time.Now().UnixNano()/1e6),
			"object":  "chat.completion.chunk",
			"created": time.Now().Unix(),
			"model":   model,
			"choices": []interface{}{},
			"usage": map[string]int{
				"prompt_tokens":     promptTokens,
				"completion_tokens": completionTokens,
				"total_tokens":      promptTokens + completionTokens,
			},
		}
		b, _ := json.Marshal(usageChunk)
		_, _ = w.Write([]byte("data: " + string(b) + "\n\n"))
	}
	_, _ = w.Write([]byte("data: [DONE]\n\n"))
	if flusher != nil {
		flusher.Flush()
	}
	return promptTokens, cachedTokens, completionTokens
}

func (h *Handler) handleInteractionsRoute(w http.ResponseWriter, r *http.Request, rawBody []byte) {
	var payload map[string]interface{}
	_ = json.Unmarshal(rawBody, &payload)

	sessionID := r.Header.Get("X-Session-Id")
	if sessionID == "" && payload != nil {
		if sid, ok := payload["session_id"].(string); ok && sid != "" {
			sessionID = sid
		} else if sid, ok := payload["session"].(string); ok && sid != "" {
			sessionID = sid
		}
	}
	if sessionID == "" {
		sessionID = fmt.Sprintf("sess_%d", time.Now().UnixNano())
	}

	var acc *config.AccountConfig
	// 绝对 Session Affinity：当本会话已有跑在特定 Key 上的沙盒，100% 强制锁定原 Key
	if lastEnvVal, ok := sessionEnvMap.Load(sessionID); ok {
		if lastEnv, ok2 := lastEnvVal.(string); ok2 && lastEnv != "" {
			if boundAccIDVal, found := envAccountMap.Load(lastEnv); found {
				if boundAccID, ok3 := boundAccIDVal.(string); ok3 && boundAccID != "" {
					if targetAcc, healthy := h.pool.GetAccount(boundAccID); healthy {
						acc = targetAcc
						log.Printf("[SessionAffinity 🔒] Session '%s' locked to Account '%s' (Key Prefix: %s) for existing sandbox '%s'", sessionID, acc.ID, keyPrefix(acc.APIKey)+"...", lastEnv)
					}
				}
			}
		}
	}

	if acc == nil {
		acc, _, _ = h.sched.PickAccountByGroup(sessionID, "", "default")
	}
	if acc == nil {
		http.Error(w, `{"error": "All accounts cooling down"}`, http.StatusServiceUnavailable)
		return
	}

	if payload != nil {
		if ag, ok := payload["agent"].(string); !ok || ag == "" || ag == "antigravity" {
			payload["agent"] = "antigravity-preview-05-2026"
		}
		// 如果前端请求强制开新沙盒，清除 previous_interaction_id
		if forceNew, ok := payload["force_new_sandbox"].(bool); ok && forceNew {
			delete(payload, "previous_interaction_id")
		}
		if forceNew, ok := payload["forceNew"].(bool); ok && forceNew {
			delete(payload, "previous_interaction_id")
		}

		// 过滤删除所有前端专用控制字段与第三方不兼容字段
		nonStandardKeys := []string{
			"session_id", "force_new_sandbox", "force_new", "forceNew",
			"longJob", "chatMode", "stream_options",
		}
		for _, key := range nonStandardKeys {
			delete(payload, key)
		}

		// 保持同一个沙盒容器的 GCP 官方物理准则：显式传入 environment: "environment-{cleanID}"
		if lastEnvVal, ok := sessionEnvMap.Load(sessionID); ok {
			if lastEnv, ok2 := lastEnvVal.(string); ok2 && lastEnv != "" {
				cleanID := strings.TrimPrefix(lastEnv, "environments/")
				cleanID = strings.TrimPrefix(cleanID, "environment-")
				payload["environment"] = "environment-" + cleanID
				log.Printf("[InteractionsChain 🔗] Explicitly binding session '%s' -> environment 'environment-%s'", sessionID, cleanID)
			}
		}

		if prevID, hasPrev := payload["previous_interaction_id"].(string); !hasPrev || prevID == "" {
			if lastIDVal, ok := sessionInteractionMap.Load(sessionID); ok {
				if lastID, ok2 := lastIDVal.(string); ok2 && lastID != "" {
					payload["previous_interaction_id"] = lastID
					log.Printf("[InteractionsChain 🔗] Auto-attached previous_interaction_id '%s' for session '%s'", lastID, sessionID)
				}
			}
		}

		if _, hasEnv := payload["environment"]; !hasEnv {
			payload["environment"] = "remote"
		}
	} else {
		payload = map[string]interface{}{
			"agent":       "antigravity-preview-05-2026",
			"environment": "remote",
			"input":       string(rawBody),
		}
	}

	forwardBody, _ := json.Marshal(payload)
	// G8：客户端请求流式（stream:true 会透传给上游），200 时走 SSE 透传而非整包缓冲
	streamReq, _ := payload["stream"].(bool)
	// 🛡️ G5 修复：Key 只走 x-goog-api-key 请求头，不再拼进 URL（防止 url.Error 回吐时泄漏）
	upstreamURL := h.cfg.Gateway.GeminiBaseURL + "/v1beta/interactions"

	// 🛡️ G10 Governor 前置拦截：按 body 估算 token（~4字符/token + 输出预留），
	// 超出该账号 antigravity 分钟/日配额则直接 429 拒绝，不把必然超限的请求打到上游
	estTokens := len(forwardBody)/4 + 2048
	if ok, reason := governor.GlobalGovernor.Allow(acc.ID, "antigravity", estTokens); !ok {
		log.Printf("[Governor 🛡️] Pre-emptively rejected interactions request (account '%s', est ~%d tokens): %s", acc.ID, estTokens, reason)
		w.Header().Set("Content-Type", "application/json")
		w.Header().Set("Retry-After", "60")
		w.WriteHeader(http.StatusTooManyRequests)
		_, _ = w.Write([]byte(`{"error":{"code":429,"message":"` + reason + `（网关 Governor 前置拦截，未消耗上游配额）"}}`))
		return
	}

	agentCtx, agentCancel := context.WithTimeout(r.Context(), 300*time.Second)
	defer agentCancel()

	upstreamReq, err := http.NewRequestWithContext(agentCtx, "POST", upstreamURL, bytes.NewBuffer(forwardBody))
	if err != nil {
		http.Error(w, `{"error": "failed to create upstream request"}`, http.StatusInternalServerError)
		return
	}
	upstreamReq.Header.Set("Content-Type", "application/json")
	upstreamReq.Header.Set("x-goog-api-key", acc.APIKey)

	startReq := time.Now()
	resp, err := h.transport.RoundTrip(upstreamReq)
	if err != nil {
		// 🛡️ G5 修复：url.Error 含完整 URL，统一脱敏后再回吐
		http.Error(w, fmt.Sprintf(`{"error": "Upstream Agent call failed: %s"}`, sanitizeUpstreamErr(err)), http.StatusBadGateway)
		return
	}
	defer resp.Body.Close()

	// G8：流式请求 200 → SSE 透传（边下边刷），流末从首/尾采样缓冲学习绑定并审计
	if streamReq && resp.StatusCode == http.StatusOK {
		h.streamInteractionPassthrough(w, resp.Body, sessionID, acc, time.Since(startReq).Milliseconds())
		return
	}

	respBytes, _ := io.ReadAll(resp.Body)
	// 🛡️ G10：interactions 纳入审计（解析真实 usage，解析不到记 0）
	h.recordInteractionAudit(acc.ID, time.Since(startReq).Milliseconds(), resp.StatusCode, respBytes)

	// Self-Healing Fallback: If Environment Expired (404/400), Auto-Provision fresh remote environment
	if resp.StatusCode == http.StatusNotFound || resp.StatusCode == http.StatusBadRequest {
		errStr := string(respBytes)
		if strings.Contains(strings.ToLower(errStr), "environment") || strings.Contains(strings.ToLower(errStr), "not found") || strings.Contains(strings.ToLower(errStr), "expired") {
			payload["environment"] = "remote"
			delete(payload, "previous_interaction_id")
			sessionInteractionMap.Delete(sessionID)
			// 🛡️ G6 修复：旧沙箱已死，必须清掉陈旧 env 绑定，否则下一请求又注回死 env 造成永久双倍调用
			sessionEnvMap.Delete(sessionID)
			retryBody, _ := json.Marshal(payload)

			retryReq, rErr := http.NewRequestWithContext(agentCtx, "POST", upstreamURL, bytes.NewBuffer(retryBody))
			if rErr == nil {
				retryReq.Header.Set("Content-Type", "application/json")
				retryReq.Header.Set("x-goog-api-key", acc.APIKey)
				if retryResp, rErr2 := h.transport.RoundTrip(retryReq); rErr2 == nil {
					defer retryResp.Body.Close()
					// G8：自愈重试的流式请求同样透传
					if streamReq && retryResp.StatusCode == http.StatusOK {
						w.Header().Set("X-Environment-Self-Healed", "true")
						h.streamInteractionPassthrough(w, retryResp.Body, sessionID, acc, time.Since(startReq).Milliseconds())
						return
					}
					if retryBytes, rErr3 := io.ReadAll(retryResp.Body); rErr3 == nil {
						// 🛡️ G6 修复：自愈成功后学习新 env/interaction 绑定
						h.learnSessionBindings(sessionID, acc.ID, acc.APIKey, retryBytes)
						h.recordInteractionAudit(acc.ID, time.Since(startReq).Milliseconds(), retryResp.StatusCode, retryBytes)
						w.Header().Set("Content-Type", "application/json")
						w.Header().Set("X-Session-Id", sessionID)
						w.Header().Set("X-Environment-Self-Healed", "true")
						w.WriteHeader(retryResp.StatusCode)
						_, _ = w.Write(retryBytes)
						return
					}
				}
			}
		}
	}

	isCooldownStatus := resp.StatusCode == http.StatusTooManyRequests || resp.StatusCode == http.StatusServiceUnavailable
	if resp.StatusCode == http.StatusForbidden {
		bodyStr := strings.ToLower(string(respBytes))
		if strings.Contains(bodyStr, "quota") || strings.Contains(bodyStr, "resource_exhausted") || strings.Contains(bodyStr, "not enabled") {
			isCooldownStatus = true
		}
	}
	if isCooldownStatus {
		// 🛡️ G3 巨型请求守卫：body > 1MB（base64 ~4字符/token，必超 200K TPM 上限）时不做切 Key 重放，
		// 避免同一巨型 body 轮流打爆整个 Key 池；直接把上游响应原样回写给客户端
		if len(forwardBody) > 1<<20 {
			log.Printf("[FailoverGuard 🛡️] Upstream returned %d but forward body is %d bytes (>1MB), skipping key-cooling & failover replay to protect the key pool", resp.StatusCode, len(forwardBody))
		} else {
			h.sched.MarkAccountCooling(acc.ID, time.Duration(h.cfg.Scheduler.DefaultCooldownSec)*time.Second)
			if newAcc, _, _ := h.sched.PickAccountByGroup(sessionID, "", "default"); newAcc != nil && newAcc.ID != acc.ID {
				payload["environment"] = "remote"
				delete(payload, "previous_interaction_id")
				sessionInteractionMap.Delete(sessionID)
				// 🛡️ G6 修复：旧 env 绑在旧 Key 上，切 Key 后必须清掉，否则下一请求注回死 env
				sessionEnvMap.Delete(sessionID)
				retryBody, _ := json.Marshal(payload)
				// 🛡️ G5 修复：Key 只走请求头
				newURL := h.cfg.Gateway.GeminiBaseURL + "/v1beta/interactions"

				retryReq, rErr := http.NewRequestWithContext(agentCtx, "POST", newURL, bytes.NewBuffer(retryBody))
				if rErr == nil {
					retryReq.Header.Set("Content-Type", "application/json")
					retryReq.Header.Set("x-goog-api-key", newAcc.APIKey)
					if retryResp, rErr2 := h.transport.RoundTrip(retryReq); rErr2 == nil {
						defer retryResp.Body.Close()
						// G8：切 Key 重试的流式请求同样透传
						if streamReq && retryResp.StatusCode == http.StatusOK {
							w.Header().Set("X-Session-Key-Swapped", "true")
							h.streamInteractionPassthrough(w, retryResp.Body, sessionID, newAcc, time.Since(startReq).Milliseconds())
							return
						}
						if retryBytes, rErr3 := io.ReadAll(retryResp.Body); rErr3 == nil {
							// 🛡️ G6 修复：切 Key 成功后学习新 env/interaction 绑定（绑定到新 Key）
							h.learnSessionBindings(sessionID, newAcc.ID, newAcc.APIKey, retryBytes)
							h.recordInteractionAudit(newAcc.ID, time.Since(startReq).Milliseconds(), retryResp.StatusCode, retryBytes)
							w.Header().Set("Content-Type", "application/json")
							w.Header().Set("X-Session-Id", sessionID)
							w.Header().Set("X-Session-Key-Swapped", "true")
							w.WriteHeader(retryResp.StatusCode)
							_, _ = w.Write(retryBytes)
							return
						}
					}
				}
			}
		}
	}

	// 实时学习并记录环境 env_id 与使用的 AccountID 绑定表及 interaction_id 链条
	h.learnSessionBindings(sessionID, acc.ID, acc.APIKey, respBytes)

	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("X-Session-Id", sessionID)
	w.WriteHeader(resp.StatusCode)
	_, _ = w.Write(respBytes)
}

// learnSessionBindings 从 interactions 响应中学习 env_id / interaction_id 绑定（G6：自愈/切 Key 重试路径复用）
func (h *Handler) learnSessionBindings(sessionID, accountID, apiKey string, respBytes []byte) {
	var respObj map[string]interface{}
	if err := json.Unmarshal(respBytes, &respObj); err != nil {
		return
	}
	envStr := ""
	if envVal, ok := respObj["environment_id"].(string); ok && envVal != "" {
		envStr = envVal
	} else if envVal, ok := respObj["environment"].(string); ok && envVal != "" {
		envStr = envVal
	}
	if envStr != "" {
		cleanEnvID := strings.TrimPrefix(envStr, "environments/")
		cleanEnvID = strings.TrimPrefix(cleanEnvID, "environment-")
		envAccountMap.Store(cleanEnvID, accountID)
		sessionEnvMap.Store(sessionID, cleanEnvID)
		keyPrefix := apiKey
		if len(keyPrefix) > 8 {
			keyPrefix = keyPrefix[:8]
		}
		log.Printf("[EnvAffinity 🔗] Learned session '%s' -> env_id '%s' -> Account '%s' (Key Prefix: %s)", sessionID, cleanEnvID, accountID, keyPrefix+"...")
	}
	if interactionID, ok := respObj["id"].(string); ok && interactionID != "" {
		sessionInteractionMap.Store(sessionID, interactionID)
		if h.taskMgr != nil {
			_, _ = h.taskMgr.CreateTask(interactionID, sessionID, "agent-interaction", "Sandbox Interaction Task")
		}
	}
}

// sanitizeUpstreamErr 脱敏上游错误：剥离 url.Error 中的完整 URL（含 query），防止 API Key 随错误信息回吐（G5）
func sanitizeUpstreamErr(err error) string {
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

// ssePeekBuffer G8 流式透传采样缓冲：保留首 64KB（interaction.created，含 id/environment）
// 与尾 64KB（interaction.completed，含 usage），用于流结束后学习绑定与审计
type ssePeekBuffer struct {
	head []byte
	tail []byte
}

func (b *ssePeekBuffer) Write(p []byte) (int, error) {
	if len(b.head) < 64<<10 {
		n := 64<<10 - len(b.head)
		if n > len(p) {
			n = len(p)
		}
		b.head = append(b.head, p[:n]...)
	}
	b.tail = append(b.tail, p...)
	if len(b.tail) > 64<<10 {
		b.tail = b.tail[len(b.tail)-64<<10:]
	}
	return len(p), nil
}

// streamInteractionPassthrough G8：interactions 流式响应 SSE 透传（边下边 flush），
// 流结束后从采样缓冲学习会话绑定并记录审计
func (h *Handler) streamInteractionPassthrough(w http.ResponseWriter, body io.Reader, sessionID string, acc *config.AccountConfig, latency int64) {
	w.Header().Set("Content-Type", "text/event-stream")
	w.Header().Set("Cache-Control", "no-cache")
	w.Header().Set("Connection", "keep-alive")
	w.Header().Set("X-Accel-Buffering", "no")
	w.Header().Set("X-Session-Id", sessionID)
	w.WriteHeader(http.StatusOK)

	flusher, _ := w.(http.Flusher)
	peek := &ssePeekBuffer{}
	tee := io.TeeReader(body, peek)
	buf := make([]byte, 4096)
	for {
		n, err := tee.Read(buf)
		if n > 0 {
			_, _ = w.Write(buf[:n])
			if flusher != nil {
				flusher.Flush()
			}
		}
		if err != nil {
			break
		}
	}

	h.learnSessionBindingsFromSSE(sessionID, acc.ID, acc.APIKey, peek.head)
	inTok, cachedTok, outTok := parseInteractionUsageFromSSE(peek.tail)
	h.recordAuditLog("/v1beta/interactions", acc.ID, "antigravity", inTok, cachedTok, outTok, latency, http.StatusOK)
}

// learnSessionBindingsFromSSE 从 SSE 采样中定位 interaction 对象（含 id+status+environment）学习绑定；
// 只认带 status 字段的对象，避免把 step.delta 的内部 id 误当 interaction id
func (h *Handler) learnSessionBindingsFromSSE(sessionID, accountID, apiKey string, data []byte) {
	for _, line := range strings.Split(string(data), "\n") {
		line = strings.TrimSpace(line)
		if !strings.HasPrefix(line, "data:") {
			continue
		}
		js := strings.TrimSpace(strings.TrimPrefix(line, "data:"))
		if js == "" || js == "[DONE]" {
			continue
		}
		var probe map[string]interface{}
		if err := json.Unmarshal([]byte(js), &probe); err != nil {
			continue
		}
		if _, hasStatus := probe["status"]; !hasStatus {
			continue
		}
		h.learnSessionBindings(sessionID, accountID, apiKey, []byte(js))
		return
	}
}

// parseInteractionUsageFromSSE 从 SSE 尾采样解析最后一次出现的 usage（interaction.completed 通常携带最终用量）
func parseInteractionUsageFromSSE(data []byte) (int, int, int) {
	inTok, cachedTok, outTok := 0, 0, 0
	for _, line := range strings.Split(string(data), "\n") {
		line = strings.TrimSpace(line)
		if !strings.HasPrefix(line, "data:") || !strings.Contains(line, "usage") {
			continue
		}
		js := strings.TrimSpace(strings.TrimPrefix(line, "data:"))
		var obj struct {
			Usage struct {
				TotalInputTokens  int `json:"total_input_tokens"`
				TotalCachedTokens int `json:"total_cached_tokens"`
				TotalOutputTokens int `json:"total_output_tokens"`
			} `json:"usage"`
		}
		if err := json.Unmarshal([]byte(js), &obj); err != nil {
			continue
		}
		if obj.Usage.TotalInputTokens > 0 || obj.Usage.TotalOutputTokens > 0 {
			inTok, cachedTok, outTok = obj.Usage.TotalInputTokens, obj.Usage.TotalCachedTokens, obj.Usage.TotalOutputTokens
		}
	}
	return inTok, cachedTok, outTok
}

// recordInteractionAudit 🛡️ G10：interactions 管道审计，从响应 JSON 解析真实 usage（schema 经官方抓包确认），解析不到记 0
func (h *Handler) recordInteractionAudit(accountID string, latency int64, statusCode int, respBytes []byte) {
	inTok, cachedTok, outTok := 0, 0, 0
	var obj struct {
		Usage struct {
			TotalInputTokens  int `json:"total_input_tokens"`
			TotalCachedTokens int `json:"total_cached_tokens"`
			TotalOutputTokens int `json:"total_output_tokens"`
		} `json:"usage"`
	}
	if err := json.Unmarshal(respBytes, &obj); err == nil {
		inTok, cachedTok, outTok = obj.Usage.TotalInputTokens, obj.Usage.TotalCachedTokens, obj.Usage.TotalOutputTokens
	}
	h.recordAuditLog("/v1beta/interactions", accountID, "antigravity", inTok, cachedTok, outTok, latency, statusCode)
}

// 🛡️ G4 tar 清洗安全上限常量
const (
	maxPurifyEntrySize int64 = 32 << 20  // 单文件清洗上限 32MB，超出跳过
	maxPurifyTotalSize int64 = 128 << 20 // 清洗输出总量上限 128MB，超出截断
)

// sanitizeTarName 消毒 tar 条目名（Zip Slip 防护）：去掉前导 '/'，拒绝含 '..' 路径元素的名字
func sanitizeTarName(name string) (string, bool) {
	cleaned := strings.TrimPrefix(name, "./")
	cleaned = strings.TrimLeft(cleaned, "/")
	if cleaned == "" {
		return "", false
	}
	for _, part := range strings.Split(cleaned, "/") {
		if part == ".." {
			return "", false
		}
	}
	return cleaned, true
}

func isPurifiedArtifact(name string) bool {
	lowerName := strings.ToLower(name)
	cleaned := strings.TrimPrefix(lowerName, "./")

	// 1. 优先放行所有用户图表、文档、代码与产物文件后缀
	if strings.HasSuffix(cleaned, ".png") ||
		strings.HasSuffix(cleaned, ".jpg") ||
		strings.HasSuffix(cleaned, ".jpeg") ||
		strings.HasSuffix(cleaned, ".svg") ||
		strings.HasSuffix(cleaned, ".webp") ||
		strings.HasSuffix(cleaned, ".pdf") ||
		strings.HasSuffix(cleaned, ".csv") ||
		strings.HasSuffix(cleaned, ".xlsx") ||
		strings.HasSuffix(cleaned, ".html") ||
		strings.HasSuffix(cleaned, ".htm") ||
		strings.HasSuffix(cleaned, ".txt") ||
		strings.HasSuffix(cleaned, ".py") ||
		strings.HasSuffix(cleaned, ".json") ||
		strings.HasSuffix(cleaned, ".md") ||
		strings.HasSuffix(cleaned, ".markdown") ||
		strings.HasSuffix(cleaned, ".log") ||
		strings.HasSuffix(cleaned, ".dat") ||
		strings.HasSuffix(cleaned, ".zip") ||
		strings.HasSuffix(cleaned, ".sh") {

		// 排除依赖库内部的第三方垃圾代码
		if strings.Contains(cleaned, "site-packages/") ||
			strings.Contains(cleaned, "dist-packages/") ||
			strings.Contains(cleaned, "node_modules/") ||
			strings.Contains(cleaned, "__pycache__/") {
			return false
		}
		return true
	}

	// 2. 放行 tmp 目录下的动态产物
	if strings.Contains(cleaned, "/tmp/") || strings.HasPrefix(cleaned, "tmp/") {
		return true
	}

	return false
}

func (h *Handler) handleFilesDownloadRoute(w http.ResponseWriter, r *http.Request) {
	sessionID := r.Header.Get("X-Session-Id")
	if sessionID == "" {
		sessionID = fmt.Sprintf("sess_%d", time.Now().UnixNano())
	}

	// 1. 从 URL 提取 env_id
	var envID string
	if strings.HasPrefix(r.URL.Path, "/v1beta/files/environment-") {
		parts := strings.Split(r.URL.Path, ":")
		envID = strings.TrimPrefix(parts[0], "/v1beta/files/environment-")
	}

	var acc *config.AccountConfig
	if envID != "" {
		if cachedVal, ok := snapshotCache.Load(envID); ok {
			item := cachedVal.(SnapshotCacheItem)
			if time.Now().Before(item.ExpireAt) {
				log.Printf("[SnapshotCache ⚡ 0ms Hit] Returning memory-cached purified tar (%d bytes, %d files) for env '%s'", len(item.Data), item.Retained, envID)
				w.Header().Set("Content-Type", "application/x-tar")
				w.Header().Set("Access-Control-Allow-Origin", "*")
				w.Header().Set("Access-Control-Allow-Headers", "*")
				w.Header().Set("Access-Control-Expose-Headers", "*")
				w.Header().Set("X-Snapshot-Cache-Hit", "true")
				w.WriteHeader(http.StatusOK)
				_, _ = w.Write(item.Data)
				return
			}
		}

		if accIDVal, found := envAccountMap.Load(envID); found {
			if accID, ok := accIDVal.(string); ok {
				if boundAcc, exists := h.pool.GetAccount(accID); exists {
					acc = boundAcc
					log.Printf("[TarPurifier FlashLocate] ⚡ Direct cache hit: environment '%s' -> Account '%s'", envID, accID)
				}
			}
		}
	}

	if acc == nil {
		acc, _, _ = h.sched.PickAccountByGroup(sessionID, "", "default")
	}
	if acc == nil {
		http.Error(w, `{"error": "All accounts cooling down"}`, http.StatusServiceUnavailable)
		return
	}

	// 🛡️ G5 修复：Key 只走 x-goog-api-key 请求头，URL 不再携带 key
	upstreamURL := h.cfg.Gateway.GeminiBaseURL + r.URL.Path
	if r.URL.RawQuery != "" {
		upstreamURL += "?" + r.URL.RawQuery
	}

	dlCtx, dlCancel := context.WithTimeout(r.Context(), 120*time.Second)
	defer dlCancel()

	upstreamReq, err := http.NewRequestWithContext(dlCtx, "GET", upstreamURL, nil)
	if err != nil {
		http.Error(w, `{"error": "failed to create download request"}`, http.StatusInternalServerError)
		return
	}
	upstreamReq.Header.Set("x-goog-api-key", acc.APIKey)

	resp, err := dlClient.Do(upstreamReq)
	if err != nil {
		http.Error(w, fmt.Sprintf(`{"error": "Failed to download environment snapshot: %s"}`, sanitizeUpstreamErr(err)), http.StatusBadGateway)
		return
	}

	// 并发 Goroutine 高速寻址：如果首选账号找不到或未匹配沙盒，同时对所有账号发起并行探查，最快者胜出
	if resp.StatusCode != http.StatusOK {
		resp.Body.Close()
		log.Printf("[TarPurifier ParallelSearch] Primary account status %d, probing active account pool in parallel for env '%s'...", resp.StatusCode, envID)

		allAccounts := h.pool.GetAllAccounts()
		type result struct {
			resp *http.Response
			acc  *config.AccountConfig
		}
		resChan := make(chan result, len(allAccounts))
		var wg sync.WaitGroup

		// Fix GW-P2-A4: Drain remaining responses to prevent body leak
		defer func() {
			go func() {
				for extra := range resChan { // Note: wait for wg before close(resChan) ensures this loop completes
					if extra.resp != nil && extra.resp != resp {
						extra.resp.Body.Close()
					}
				}
			}()
		}()

		for _, altAccStatus := range allAccounts {
			altAcc := altAccStatus.Config
			if altAcc.ID == acc.ID || altAcc.APIKey == "" {
				continue
			}
			wg.Add(1)
			go func(account config.AccountConfig) {
				defer wg.Done()
				// 🛡️ G5 修复：Key 只走请求头
				altURL := h.cfg.Gateway.GeminiBaseURL + r.URL.Path
				if r.URL.RawQuery != "" {
					altURL += "?" + r.URL.RawQuery
				}
				altReq, aErr := http.NewRequestWithContext(dlCtx, "GET", altURL, nil)
				if aErr != nil {
					return
				}
				altReq.Header.Set("x-goog-api-key", account.APIKey)
				altResp, aErr2 := dlClient.Do(altReq)
				if aErr2 == nil && altResp.StatusCode == http.StatusOK {
					select {
					case resChan <- result{resp: altResp, acc: &account}:
					default:
						altResp.Body.Close()
					}
				} else if altResp != nil {
					altResp.Body.Close()
				}
			}(altAcc)
		}

		go func() {
			wg.Wait()
			close(resChan)
		}()

		select {
		case res, ok := <-resChan:
			if ok {
				resp = res.resp
				acc = res.acc
				if envID != "" {
					envAccountMap.Store(envID, acc.ID)
				}
				log.Printf("[TarPurifier ParallelSearch] ⚡ Parallel search winner: environment relocated under account '%s'", acc.ID)
			} else {
				http.Error(w, `{"error": "Environment sandbox not found across account pool"}`, http.StatusNotFound)
				return
			}
		case <-time.After(120 * time.Second):
			http.Error(w, `{"error": "Parallel account search timed out"}`, http.StatusGatewayTimeout)
			return
		}
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		w.WriteHeader(resp.StatusCode)
		_, _ = io.Copy(w, resp.Body)
		return
	}

	// 🛡️ G4 修复：仅沙箱快照（/v1beta/files/environment-*:download，envID 非空）才执行 tar 清洗；
	// 普通 Files 下载做纯透传流式代理，不进清洗、不进缓存，避免非 tar 内容被静默损毁
	if envID == "" {
		if ct := resp.Header.Get("Content-Type"); ct != "" {
			w.Header().Set("Content-Type", ct)
		}
		if cl := resp.Header.Get("Content-Length"); cl != "" {
			w.Header().Set("Content-Length", cl)
		}
		w.WriteHeader(resp.StatusCode)
		_, _ = io.Copy(w, resp.Body)
		return
	}

	// Purify raw tar stream in Go memory (带内存上限与条目名消毒)
	tarReader := tar.NewReader(resp.Body)
	var outBuf bytes.Buffer
	tarWriter := tar.NewWriter(&outBuf)

	retainedCount := 0
	truncated := false
	purifyFailed := false
	for {
		header, err := tarReader.Next()
		if err == io.EOF {
			break
		}
		if err != nil {
			// 🛡️ G4 上游 tar 流损坏：不再静默吞错产出半成品，返回 502 且结果不写缓存
			log.Printf("[TarPurifier ⚠️] Upstream snapshot tar corrupted for env '%s': %v", envID, err)
			purifyFailed = true
			break
		}

		if header.Typeflag != tar.TypeReg {
			continue
		}

		log.Printf("[TarPurifier RAW Entry] name: '%s', size: %d", header.Name, header.Size)
		if !isPurifiedArtifact(header.Name) {
			continue
		}

		// 🛡️ G4 条目名消毒（Zip Slip 防护）
		safeName, nameOK := sanitizeTarName(header.Name)
		if !nameOK {
			log.Printf("[TarPurifier 🛡️] Skipping unsafe entry name (zip-slip risk): '%s'", header.Name)
			continue
		}

		// 🛡️ G4 单文件 32MB 上限：超出直接跳过（tar.Reader.Next 会自动略过未读数据）
		if header.Size > maxPurifyEntrySize {
			log.Printf("[TarPurifier 🛡️] Skipping oversized entry '%s' (%d bytes > 32MB limit)", header.Name, header.Size)
			continue
		}

		// 🛡️ G4 清洗输出总量 128MB 上限：超出停止追加，标记 truncated
		if truncated || int64(outBuf.Len())+header.Size > maxPurifyTotalSize {
			if !truncated {
				truncated = true
				log.Printf("[TarPurifier 🛡️] Purified output hit 128MB total limit for env '%s', truncating remaining entries", envID)
			}
			continue
		}

		header.Name = safeName
		if err := tarWriter.WriteHeader(header); err != nil {
			log.Printf("[TarPurifier ⚠️] Failed to write tar header for '%s': %v", safeName, err)
			purifyFailed = true
			break
		}
		if _, err := io.Copy(tarWriter, tarReader); err != nil {
			log.Printf("[TarPurifier ⚠️] Failed to copy tar entry '%s': %v", safeName, err)
			purifyFailed = true
			break
		}
		retainedCount++
	}
	_ = tarWriter.Close()

	if purifyFailed {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusBadGateway)
		_, _ = w.Write([]byte(`{"error":"upstream snapshot corrupted"}`))
		return
	}

	purifiedBytes := outBuf.Bytes()
	// 🛡️ G4 truncated 或出错的结果不写入 snapshotCache，避免半成品被缓存 10 分钟
	if !truncated {
		snapshotCache.Store(envID, SnapshotCacheItem{
			Data:     purifiedBytes,
			Retained: retainedCount,
			ExpireAt: time.Now().Add(10 * time.Minute),
		})
	}

	w.Header().Set("Content-Type", "application/x-tar")
	w.Header().Set("Access-Control-Allow-Origin", "*")
	w.Header().Set("Access-Control-Allow-Headers", "*")
	w.Header().Set("Access-Control-Expose-Headers", "*")
	if truncated {
		w.Header().Set("X-Snapshot-Truncated", "true")
	}
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(purifiedBytes)
}

func (h *Handler) formatGeminiToOpenAI(w http.ResponseWriter, body io.Reader, model string) (int, int, int) {
	respBytes, _ := io.ReadAll(body)

	var gResp struct {
		Candidates []struct {
			Content struct {
				Parts []struct {
					Text string `json:"text"`
				} `json:"parts"`
			} `json:"content"`
		} `json:"candidates"`
		UsageMetadata struct {
			PromptTokenCount        int `json:"promptTokenCount"`
			CachedContentTokenCount int `json:"cachedContentTokenCount"`
			CandidatesTokenCount    int `json:"candidatesTokenCount"`
			TotalTokenCount         int `json:"totalTokenCount"`
		} `json:"usageMetadata"`
	}

	_ = json.Unmarshal(respBytes, &gResp)

	text := ""
	if len(gResp.Candidates) > 0 && len(gResp.Candidates[0].Content.Parts) > 0 {
		text = gResp.Candidates[0].Content.Parts[0].Text
	}

	oResp := map[string]interface{}{
		"id":      fmt.Sprintf("chatcmpl-%d", time.Now().UnixNano()/1e6),
		"object":  "chat.completion",
		"created": time.Now().Unix(),
		"model":   model,
		"choices": []map[string]interface{}{
			{
				"index": 0,
				"message": map[string]string{
					"role":    "assistant",
					"content": text,
				},
				"finish_reason": "stop",
			},
		},
		"usage": map[string]int{
			"prompt_tokens":     gResp.UsageMetadata.PromptTokenCount,
			"completion_tokens": gResp.UsageMetadata.CandidatesTokenCount,
			"total_tokens":      gResp.UsageMetadata.TotalTokenCount,
			"cached_tokens":     gResp.UsageMetadata.CachedContentTokenCount,
		},
	}

	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("X-Gateway-Cached-Tokens", fmt.Sprintf("%d", gResp.UsageMetadata.CachedContentTokenCount))
	w.WriteHeader(http.StatusOK)
	_ = json.NewEncoder(w).Encode(oResp)

	return gResp.UsageMetadata.PromptTokenCount, gResp.UsageMetadata.CachedContentTokenCount, gResp.UsageMetadata.CandidatesTokenCount
}

type MultimodalInlineData struct {
	MimeType string `json:"mimeType"`
	Data     string `json:"data"`
}

type FileData struct {
	MimeType string `json:"mimeType"`
	FileURI  string `json:"fileUri"`
}

type MultimodalPart struct {
	Text       string                `json:"text,omitempty"`
	InlineData *MultimodalInlineData `json:"inlineData,omitempty"`
	FileData   *FileData             `json:"fileData,omitempty"`
}

func extractInlineDataParts(raw string) ([]MultimodalPart, string) {
	var parts []MultimodalPart
	remaining := raw

	// 支持 Files API 的 fileUri 引用 (如 https://generativelanguage.googleapis.com/v1beta/files/xxx 或 files/xxx)
	for {
		uriIdx := strings.Index(remaining, "fileUri:")
		if uriIdx == -1 {
			uriIdx = strings.Index(remaining, "https://generativelanguage.googleapis.com/v1beta/files/")
		}
		if uriIdx == -1 {
			break
		}

		endIdx := uriIdx
		for endIdx < len(remaining) {
			ch := remaining[endIdx]
			if ch == ' ' || ch == '\n' || ch == '\r' || ch == '\t' || ch == '`' || ch == '"' || ch == '\'' || ch == '}' {
				break
			}
			endIdx++
		}

		fileUriStr := remaining[uriIdx:endIdx]
		if strings.HasPrefix(fileUriStr, "fileUri:") {
			fileUriStr = strings.TrimPrefix(fileUriStr, "fileUri:")
		}

		if fileUriStr != "" {
			preText := strings.TrimSpace(remaining[:uriIdx])
			if preText != "" {
				parts = append(parts, MultimodalPart{Text: preText})
			}
			mime := "application/pdf"
			lowerRem := strings.ToLower(remaining)
			if strings.Contains(lowerRem, ".zip") || strings.Contains(lowerRem, "application/zip") || strings.Contains(strings.ToLower(fileUriStr), "zip") {
				mime = "application/zip"
			} else if strings.Contains(lowerRem, ".png") || strings.Contains(lowerRem, "image/png") {
				mime = "image/png"
			} else if strings.Contains(lowerRem, ".jpg") || strings.Contains(lowerRem, ".jpeg") || strings.Contains(lowerRem, "image/jpeg") {
				mime = "image/jpeg"
			}
			parts = append(parts, MultimodalPart{
				FileData: &FileData{
					MimeType: mime,
					FileURI:  fileUriStr,
				},
			})
			remaining = remaining[endIdx:]
		} else {
			break
		}
	}

	for {
		startIdx := strings.Index(remaining, "data:")
		if startIdx == -1 {
			break
		}
		semiIdx := strings.Index(remaining[startIdx:], ";base64,")
		if semiIdx == -1 {
			break
		}
		semiIdx += startIdx

		mimeType := remaining[startIdx+5 : semiIdx]
		dataStart := semiIdx + 8

		dataEnd := dataStart
		for dataEnd < len(remaining) {
			ch := remaining[dataEnd]
			if ch == ' ' || ch == '\n' || ch == '\r' || ch == '\t' || ch == '`' || ch == '"' || ch == '\'' {
				break
			}
			dataEnd++
		}

		b64Data := remaining[dataStart:dataEnd]

		if len(b64Data) > 0 && (strings.HasPrefix(mimeType, "application/") || strings.HasPrefix(mimeType, "image/") || strings.HasPrefix(mimeType, "audio/")) {
			preText := strings.TrimSpace(remaining[:startIdx])
			if preText != "" {
				parts = append(parts, MultimodalPart{Text: preText})
			}
			parts = append(parts, MultimodalPart{
				InlineData: &MultimodalInlineData{
					MimeType: mimeType,
					Data:     b64Data,
				},
			})
			remaining = remaining[dataEnd:]
		} else {
			if startIdx+5 < len(remaining) {
				remaining = remaining[startIdx+5:]
			} else {
				break
			}
		}
	}

	remaining = strings.TrimSpace(remaining)
	return parts, remaining
}

func transformOpenAIToGeminiWithGrounding(messages []struct {
	Role    string `json:"role"`
	Content string `json:"content"`
}, enableGrounding bool, model string) []byte {
	type Content struct {
		Role  string           `json:"role"`
		Parts []MultimodalPart `json:"parts"`
	}
	type SysInstruction struct {
		Parts []MultimodalPart `json:"parts"`
	}

	var contents []Content
	var sysInst *SysInstruction

	for _, m := range messages {
		if m.Role == "system" {
			sysInst = &SysInstruction{Parts: []MultimodalPart{{Text: m.Content}}}
		} else {
			role := "user"
			if m.Role == "assistant" {
				role = "model"
			}

			var parts []MultimodalPart
			extractedParts, leftText := extractInlineDataParts(m.Content)
			if len(extractedParts) > 0 {
				parts = append(parts, extractedParts...)
				if leftText != "" {
					parts = append(parts, MultimodalPart{Text: leftText})
				}
			} else {
				parts = append(parts, MultimodalPart{Text: m.Content})
			}

			contents = append(contents, Content{
				Role:  role,
				Parts: parts,
			})
		}
	}

	// Auto-inject Guardrail Prompt for Gemma / CoT reasoning models
	if strings.Contains(strings.ToLower(model), "gemma") || strings.Contains(strings.ToLower(model), "reasoning") {
		guardrail := "\n\n[System Guardrail]: If you perform step-by-step reasoning or internal analysis before generating the final response, you MUST enclose your internal thinking process strictly inside <think>...</think> tags. Do not output raw unformatted reasoning text outside <think> tags."
		if sysInst == nil {
			sysInst = &SysInstruction{Parts: []MultimodalPart{{Text: guardrail}}}
		} else if len(sysInst.Parts) > 0 {
			sysInst.Parts[0].Text += guardrail
		}
	}

	payload := map[string]interface{}{
		"contents": contents,
	}
	if sysInst != nil {
		payload["system_instruction"] = sysInst
	}
	if enableGrounding {
		payload["tools"] = []map[string]interface{}{
			{
				"googleSearch": map[string]interface{}{},
			},
		}
	}

	b, _ := json.Marshal(payload)
	return b
}

func (h *Handler) handleNativeGeminiProxy(w http.ResponseWriter, r *http.Request, bodyBytes []byte) {
	sessionID := r.Header.Get("X-Session-Id")
	group := r.Header.Get("X-Gateway-Group")
	prefixHash := ""

	var bodyJSON map[string]interface{}
	if len(bodyBytes) > 0 && json.Unmarshal(bodyBytes, &bodyJSON) == nil {
		if sid, ok := bodyJSON["session_id"].(string); ok && sid != "" {
			sessionID = sid
		}
		if g, ok := bodyJSON["group"].(string); ok && g != "" {
			group = g
		}

		delete(bodyJSON, "session_id")
		delete(bodyJSON, "group")
		bodyBytes, _ = json.Marshal(bodyJSON)

		prefixText := extractPrefixText(bodyJSON)
		if prefixText != "" {
			hash := sha256.Sum256([]byte(prefixText))
			prefixHash = hex.EncodeToString(hash[:])
		}
	}

	maxRetries := 3
	for attempt := 0; attempt < maxRetries; attempt++ {
		acc, strategy, accID := h.sched.PickAccountByGroup(sessionID, prefixHash, group)
		if acc == nil {
			http.Error(w, `{"error": "All accounts in pool are currently rate limited / cooling down"}`, http.StatusServiceUnavailable)
			return
		}

		log.Printf("[Proxy Native] Attempt %d: Path=%s, Account=%s (Group=%s), Strategy=%s", attempt+1, r.URL.Path, accID, acc.Group, strategy)

		upstreamURL := h.cfg.Gateway.GeminiBaseURL + r.URL.Path
		if r.URL.RawQuery != "" {
			upstreamURL += "?" + r.URL.RawQuery
		}

		req, err := http.NewRequestWithContext(r.Context(), r.Method, upstreamURL, bytes.NewBuffer(bodyBytes))
		if err != nil {
			http.Error(w, `{"error": "failed to create upstream request"}`, http.StatusInternalServerError)
			return
		}

		for k, v := range r.Header {
			if strings.EqualFold(k, "Authorization") || strings.EqualFold(k, "Host") {
				continue
			}
			req.Header[k] = v
		}

		if acc.Type == "cloud_companion" && acc.BearerToken != "" {
			req.Header.Set("Authorization", "Bearer "+acc.BearerToken)
		} else if acc.APIKey != "" {
			// 🛡️ G5 修复：Key 只走请求头，不再冗余拼进 URL query
			req.Header.Set("x-goog-api-key", acc.APIKey)
		}

		startReq := time.Now()
		resp, err := h.transport.RoundTrip(req)
		latency := time.Since(startReq).Milliseconds()

		if err != nil {
			log.Printf("[Proxy Error] Account %s failed: %v", accID, err)
			h.pool.MarkCooldown(accID, time.Duration(h.cfg.Scheduler.DefaultCooldownSec)*time.Second)
			continue
		}

		if resp.StatusCode == http.StatusTooManyRequests || resp.StatusCode == http.StatusForbidden {
			resp.Body.Close()
			log.Printf("[Proxy Cooldown] Account %s returned status %d. Marking cooldown.", accID, resp.StatusCode)
			h.pool.MarkCooldown(accID, time.Duration(h.cfg.Scheduler.DefaultCooldownSec)*time.Second)
			continue
		}

		h.pool.RecordSuccess(accID)
		// 🛡️ G10 修复：审计记录真实模型（从 URL 路径提取），token 数流式透传无法解析记 0，不再写死假数据
		nativeModel := "unknown"
		if idx := strings.Index(r.URL.Path, "/models/"); idx >= 0 {
			rest := r.URL.Path[idx+len("/models/"):]
			if colon := strings.Index(rest, ":"); colon > 0 {
				nativeModel = rest[:colon]
			} else if slash := strings.Index(rest, "/"); slash > 0 {
				nativeModel = rest[:slash]
			} else if rest != "" {
				nativeModel = rest
			}
		}
		h.recordAuditLog(r.URL.Path, accID, nativeModel, 0, 0, 0, latency, resp.StatusCode)
		defer resp.Body.Close()

		if sessionID != "" {
			w.Header().Set("X-Gateway-Session-ID", sessionID)
		}
		w.Header().Set("X-Gateway-Account-ID", accID)
		w.Header().Set("X-Gateway-Account-Group", acc.Group)

		hopByHop := map[string]bool{
			"connection": true, "keep-alive": true, "proxy-authenticate": true,
			"proxy-authorization": true, "te": true, "trailers": true,
			"transfer-encoding": true, "upgrade": true,
		}
		for k, v := range resp.Header {
			if !hopByHop[strings.ToLower(k)] {
				w.Header()[k] = v
			}
		}
		w.WriteHeader(resp.StatusCode)

		flusher, isFlusher := w.(http.Flusher)
		buf := make([]byte, 4096)
		for {
			n, err := resp.Body.Read(buf)
			if n > 0 {
				_, _ = w.Write(buf[:n])
				if isFlusher {
					flusher.Flush()
				}
			}
			if err != nil {
				break
			}
		}
		return
	}

	http.Error(w, `{"error": "Upstream request failed after retries"}`, http.StatusBadGateway)
}

func (h *Handler) recordAuditLog(path, accountID, model string, promptTok, cachedTok, completionTok int, latency int64, statusCode int) {
	governor.GlobalGovernor.RecordUsage(accountID, model, promptTok, completionTok)
	if h.db != nil {
		reqID := fmt.Sprintf("req_%d", time.Now().UnixNano()/1e6)
		pipeline := "Pipeline A"
		if strings.Contains(path, "interactions") {
			pipeline = "Pipeline B"
		}
		// 🛡️ G10 修复：不再硬编码 10/18 假 token 数，解析不到就记真实值 0
		if promptTok < 0 {
			promptTok = 0
		}
		if completionTok < 0 {
			completionTok = 0
		}
		_, _ = h.db.Exec(`
			INSERT INTO audit_logs (request_id, account_id, pipeline, model, prompt_tokens, cached_tokens, completion_tokens, latency_ms, status_code)
			VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
		`, reqID, accountID, pipeline, model, promptTok, cachedTok, completionTok, latency, statusCode)
	}
}

func (h *Handler) handleTasksRoute(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "application/json")
	parts := strings.Split(strings.Trim(r.URL.Path, "/"), "/")

	if len(parts) == 2 && parts[0] == "v1" && parts[1] == "tasks" {
		if r.Method == http.MethodGet {
			w.WriteHeader(http.StatusOK)
			_ = json.NewEncoder(w).Encode(map[string]string{"status": "ok", "message": "task list API"})
			return
		}
	}

	if len(parts) >= 3 && parts[0] == "v1" && parts[1] == "tasks" {
		taskID := parts[2]
		if len(parts) == 3 && r.Method == http.MethodGet {
			t, err := h.taskMgr.GetTask(taskID)
			if err != nil {
				http.Error(w, `{"error": "task not found"}`, http.StatusNotFound)
				return
			}
			_ = json.NewEncoder(w).Encode(t)
			return
		}
		if len(parts) == 4 && parts[3] == "events" && r.Method == http.MethodGet {
			w.Header().Set("Content-Type", "text/event-stream")
			w.Header().Set("Cache-Control", "no-cache")
			w.Header().Set("Connection", "keep-alive")

			ch := h.taskMgr.Subscribe(taskID)
			defer h.taskMgr.Unsubscribe(taskID, ch)

			flusher, _ := w.(http.Flusher)
			for event := range ch {
				data, _ := json.Marshal(event)
				_, _ = w.Write([]byte("data: " + string(data) + "\n\n"))
				if flusher != nil {
					flusher.Flush()
				}
			}
			return
		}
	}

	http.Error(w, `{"error": "not found"}`, http.StatusNotFound)
}

func extractPrefixText(body map[string]interface{}) string {
	var builder strings.Builder
	if sys, ok := body["system_instruction"].(map[string]interface{}); ok {
		if parts, ok := sys["parts"].([]interface{}); ok && len(parts) > 0 {
			if p, ok := parts[0].(map[string]interface{}); ok {
				if text, ok := p["text"].(string); ok {
					builder.WriteString(text)
				}
			}
		}
	}

	if msgs, ok := body["messages"].([]interface{}); ok && len(msgs) > 0 {
		for i := 0; i < len(msgs) && i < 2; i++ {
			if msg, ok := msgs[i].(map[string]interface{}); ok {
				if content, ok := msg["content"].(string); ok {
					builder.WriteString(content)
				}
			}
		}
	}
	return builder.String()
}

type CategorizedModel struct {
	ID          string   `json:"id"`
	Name        string   `json:"name"`
	Category    string   `json:"category"`
	Description string   `json:"description"`
	Methods     []string `json:"methods"`
}

type ModelsResponse struct {
	Object     string                        `json:"object"`
	Data       []CategorizedModel            `json:"data"`
	Categories map[string][]CategorizedModel `json:"categories"`
}

func (h *Handler) handleModelsRoute(w http.ResponseWriter, r *http.Request) {
	cached := h.adminH.GetCachedModels()

	var models []CategorizedModel
	for _, m := range cached {
		cat := "text"
		idLower := strings.ToLower(m.ID)
		catLower := strings.ToLower(m.Category)

		if strings.Contains(idLower, "embedding") || strings.Contains(catLower, "向量") {
			cat = "embedding"
		} else if idLower == "antigravity" || strings.Contains(idLower, "agent") || strings.Contains(idLower, "research") || strings.Contains(idLower, "computer-use") || strings.Contains(catLower, "代理") {
			cat = "agent"
		} else if strings.Contains(idLower, "tts") || strings.Contains(idLower, "image") || strings.Contains(idLower, "imagen") || strings.Contains(idLower, "veo") || strings.Contains(idLower, "lyria") || strings.Contains(catLower, "多模态") {
			cat = "image"
		} else {
			cat = "text"
		}

		desc := m.Description
		if desc == "" {
			desc = fmt.Sprintf("额度限制: %d 次/天 · %d RPM / %s TPM", m.RPD, m.RPM, m.TPM)
		}

		methods := []string{m.Category}
		if m.RPD > 0 {
			methods = append(methods, fmt.Sprintf("%d RPD", m.RPD))
		}
		if m.RPM > 0 {
			methods = append(methods, fmt.Sprintf("%d RPM", m.RPM))
		}

		name := m.DisplayName
		if name == "" {
			name = m.ID
		}

		models = append(models, CategorizedModel{
			ID:          m.ID,
			Name:        name,
			Category:    cat,
			Description: desc,
			Methods:     methods,
		})
	}

	categories := map[string][]CategorizedModel{
		"agent":     {},
		"text":      {},
		"image":     {},
		"embedding": {},
	}

	for _, m := range models {
		categories[m.Category] = append(categories[m.Category], m)
	}

	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(http.StatusOK)
	_ = json.NewEncoder(w).Encode(ModelsResponse{
		Object:     "list",
		Data:       models,
		Categories: categories,
	})
}

func (h *Handler) handleFilesUploadRoute(w http.ResponseWriter, r *http.Request, bodyBytes []byte) {
	sessionID := r.Header.Get("X-Session-Id")
	acc, _, accID := h.sched.PickAccountByGroup(sessionID, "", "default")
	if acc == nil {
		http.Error(w, `{"error": "No accounts available in pool for file upload"}`, http.StatusServiceUnavailable)
		return
	}

	mimeType := r.Header.Get("Content-Type")
	if mimeType == "" || strings.HasPrefix(mimeType, "application/x-www-form-urlencoded") {
		mimeType = "application/pdf"
	}

	fileName := r.Header.Get("X-File-Name")
	if fileName == "" {
		fileName = "uploaded_file.bin"
	}

	// 🛡️ G5 修复：Key 只走请求头，URL 不再携带 key
	initURL := "https://generativelanguage.googleapis.com/upload/v1beta/files"
	metaJson := fmt.Sprintf(`{"file": {"displayName": "%s", "mimeType": "%s"}}`, fileName, mimeType)
	initReq, err := http.NewRequestWithContext(r.Context(), "POST", initURL, bytes.NewBufferString(metaJson))
	if err != nil {
		http.Error(w, `{"error": "failed to create resumable init request"}`, http.StatusInternalServerError)
		return
	}

	initReq.Header.Set("x-goog-api-key", acc.APIKey)
	initReq.Header.Set("X-Goog-Upload-Protocol", "resumable")
	initReq.Header.Set("X-Goog-Upload-Command", "start")
	initReq.Header.Set("X-Goog-Upload-Header-Content-Type", mimeType)
	initReq.Header.Set("X-Goog-Upload-Header-Content-Length", fmt.Sprintf("%d", len(bodyBytes)))
	initReq.Header.Set("Content-Type", "application/json")

	initResp, err := h.transport.RoundTrip(initReq)
	if err != nil {
		http.Error(w, fmt.Sprintf(`{"error": "resumable init failed: %s"}`, sanitizeUpstreamErr(err)), http.StatusBadGateway)
		return
	}
	defer initResp.Body.Close()

	uploadURL := initResp.Header.Get("X-Goog-Upload-URL")
	if uploadURL == "" {
		body, _ := io.ReadAll(initResp.Body)
		http.Error(w, fmt.Sprintf(`{"error": "resumable init failed status=%d body=%s"}`, initResp.StatusCode, string(body)), http.StatusBadRequest)
		return
	}

	uploadReq, err := http.NewRequestWithContext(r.Context(), "POST", uploadURL, bytes.NewBuffer(bodyBytes))
	if err != nil {
		http.Error(w, `{"error": "failed to create upload request"}`, http.StatusInternalServerError)
		return
	}

	uploadReq.Header.Set("Content-Type", mimeType)
	uploadReq.Header.Set("Content-Length", fmt.Sprintf("%d", len(bodyBytes)))
	uploadReq.Header.Set("X-Goog-Upload-Offset", "0")
	uploadReq.Header.Set("X-Goog-Upload-Command", "upload, finalize")

	uploadResp, err := h.transport.RoundTrip(uploadReq)
	if err != nil {
		http.Error(w, fmt.Sprintf(`{"error": "file upload transport error: %v"}`, err), http.StatusBadGateway)
		return
	}
	defer uploadResp.Body.Close()

	respBody, _ := io.ReadAll(uploadResp.Body)
	if uploadResp.StatusCode == http.StatusOK {
		var fInfo struct {
			File struct {
				Name string `json:"name"`
				URI  string `json:"uri"`
			} `json:"file"`
		}
		if err := json.Unmarshal(respBody, &fInfo); err == nil {
			if fInfo.File.URI != "" {
				fileAccountMap.Store(fInfo.File.URI, accID)
			}
			if fInfo.File.Name != "" {
				fileAccountMap.Store(fInfo.File.Name, accID)
			}
		}
	}
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(uploadResp.StatusCode)
	_, _ = w.Write(respBody)
	log.Printf("[Proxy Files API Resumable] Account=%s, File=%s, Size=%d, Status=%d", accID, fileName, len(bodyBytes), uploadResp.StatusCode)
}
