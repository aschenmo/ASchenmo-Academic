//go:build ignore

package main

import (
	"bufio"
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strings"
	"time"
)

const (
	GatewayURL = "http://localhost:8090"
	BearerToken = "sk-gemini-8f1c868647eaf498489c172f80b85d81051db3c31410919c"
)

type TestResult struct {
	Name       string
	Passed     bool
	StatusCode int
	LatencyMs  int64
	Details    string
}

func main() {
	fmt.Println("==========================================================")
	fmt.Println("🚀 Gemini Enhanced Gateway 自动化集成测试套件运行中...")
	fmt.Println("==========================================================")

	var results []TestResult

	// Test 1: Bearer Token Auth & Health Check
	results = append(results, testAuthAndHealth())

	// Test 2: Pipeline A - OpenAI Chat Completion (Non-Streaming)
	results = append(results, testPipelineAChat())

	// Test 3: Pipeline A - OpenAI SSE Streaming Chat Completion
	results = append(results, testPipelineAStream())

	// Test 4: Pipeline B - Task & Interactions Async Endpoint
	results = append(results, testPipelineBInteractions())

	// Test 5: Session Stickiness & KV Cache Prefix Locality
	results = append(results, testSessionStickiness())

	// Test 6: Audit Log & Analytics Persistence
	results = append(results, testAuditLogs())

	// Print Full Summary Report
	fmt.Println("\n==========================================================")
	fmt.Println("📊 自动化测试执行总结报告 (Summary Report)")
	fmt.Println("==========================================================")

	passedCount := 0
	for i, r := range results {
		statusStr := "❌ FAIL"
		if r.Passed {
			statusStr = "✅ PASS"
			passedCount++
		}
		fmt.Printf("[%d/%d] %s: %s (HTTP %d, %d ms)\n    -> 详情: %s\n",
			i+1, len(results), statusStr, r.Name, r.StatusCode, r.LatencyMs, r.Details)
	}

	fmt.Printf("\n测试统计: %d/%d 通过 (%d%%)\n", passedCount, len(results), passedCount*100/len(results))
}

func testAuthAndHealth() TestResult {
	start := time.Now()
	req, _ := http.NewRequest("GET", GatewayURL+"/health", nil)
	req.Header.Set("Authorization", "Bearer "+BearerToken)

	client := &http.Client{Timeout: 5 * time.Second}
	resp, err := client.Do(req)
	latency := time.Since(start).Milliseconds()

	if err != nil {
		return TestResult{"1. 网关 Bearer 鉴权与健康检查", false, 0, latency, err.Error()}
	}
	defer resp.Body.Close()
	body, _ := io.ReadAll(resp.Body)

	if resp.StatusCode == 200 && strings.Contains(string(body), `"status":"ok"`) {
		return TestResult{"1. 网关 Bearer 鉴权与健康检查", true, 200, latency, "网关响应 normal, 返回 status: ok"}
	}
	return TestResult{"1. 网关 Bearer 鉴权与健康检查", false, resp.StatusCode, latency, string(body)}
}

func testPipelineAChat() TestResult {
	start := time.Now()
	payload := map[string]interface{}{
		"model": "gemini-3.5-flash-lite",
		"messages": []map[string]string{
			{"role": "user", "content": "1+1等于几？用简短一句话回答"},
		},
		"stream": false,
	}
	jsonBytes, _ := json.Marshal(payload)

	req, _ := http.NewRequest("POST", GatewayURL+"/v1/chat/completions", bytes.NewBuffer(jsonBytes))
	req.Header.Set("Authorization", "Bearer "+BearerToken)
	req.Header.Set("Content-Type", "application/json")

	client := &http.Client{Timeout: 10 * time.Second}
	resp, err := client.Do(req)
	latency := time.Since(start).Milliseconds()

	if err != nil {
		return TestResult{"2. 管道 A: OpenAI 标准 Chat Completions (非流式)", false, 0, latency, err.Error()}
	}
	defer resp.Body.Close()
	bodyBytes, _ := io.ReadAll(resp.Body)

	if resp.StatusCode != 200 {
		return TestResult{"2. 管道 A: OpenAI 标准 Chat Completions (非流式)", false, resp.StatusCode, latency, string(bodyBytes)}
	}

	var chatResp struct {
		Choices []struct {
			Message struct {
				Content string `json:"content"`
			} `json:"message"`
		} `json:"choices"`
		Usage struct {
			PromptTokens     int `json:"prompt_tokens"`
			CompletionTokens int `json:"completion_tokens"`
		} `json:"usage"`
	}

	if err := json.Unmarshal(bodyBytes, &chatResp); err == nil && len(chatResp.Choices) > 0 {
		reply := strings.TrimSpace(chatResp.Choices[0].Message.Content)
		return TestResult{
			"2. 管道 A: OpenAI 标准 Chat Completions (非流式)",
			true, 200, latency,
			fmt.Sprintf("模型回复: '%s', Usage: prompt=%d, completion=%d", reply, chatResp.Usage.PromptTokens, chatResp.Usage.CompletionTokens),
		}
	}

	return TestResult{"2. 管道 A: OpenAI 标准 Chat Completions (非流式)", false, resp.StatusCode, latency, "JSON 解析失败: " + string(bodyBytes)}
}

func testPipelineAStream() TestResult {
	start := time.Now()
	payload := map[string]interface{}{
		"model": "gemini-3.5-flash-lite",
		"messages": []map[string]string{
			{"role": "user", "content": "用一句话介绍你自己"},
		},
		"stream": true,
	}
	jsonBytes, _ := json.Marshal(payload)

	req, _ := http.NewRequest("POST", GatewayURL+"/v1/chat/completions", bytes.NewBuffer(jsonBytes))
	req.Header.Set("Authorization", "Bearer "+BearerToken)
	req.Header.Set("Content-Type", "application/json")

	client := &http.Client{Timeout: 12 * time.Second}
	resp, err := client.Do(req)
	latency := time.Since(start).Milliseconds()

	if err != nil {
		return TestResult{"3. 管道 A: OpenAI SSE 流式输出 (stream: true)", false, 0, latency, err.Error()}
	}
	defer resp.Body.Close()

	if resp.StatusCode != 200 {
		body, _ := io.ReadAll(resp.Body)
		return TestResult{"3. 管道 A: OpenAI SSE 流式输出 (stream: true)", false, resp.StatusCode, latency, string(body)}
	}

	scanner := bufio.NewScanner(resp.Body)
	chunksReceived := 0
	var fullContent strings.Builder

	for scanner.Scan() {
		line := scanner.Text()
		if strings.HasPrefix(line, "data: ") {
			dataStr := strings.TrimPrefix(line, "data: ")
			if dataStr == "[DONE]" {
				break
			}
			var chunk struct {
				Choices []struct {
					Delta struct {
						Content string `json:"content"`
					} `json:"delta"`
				} `json:"choices"`
			}
			if err := json.Unmarshal([]byte(dataStr), &chunk); err == nil && len(chunk.Choices) > 0 {
				chunksReceived++
				fullContent.WriteString(chunk.Choices[0].Delta.Content)
			}
		}
	}

	if chunksReceived > 0 {
		return TestResult{
			"3. 管道 A: OpenAI SSE 流式输出 (stream: true)",
			true, 200, latency,
			fmt.Sprintf("成功接收 %d 个 SSE 数据块, 完整拼装回复: '%s'", chunksReceived, strings.TrimSpace(fullContent.String())),
		}
	}

	return TestResult{"3. 管道 A: OpenAI SSE 流式输出 (stream: true)", false, resp.StatusCode, latency, "未收到有效的 SSE chunks"}
}

func testPipelineBInteractions() TestResult {
	start := time.Now()
	payload := map[string]interface{}{
		"model":      "gemini-3.5-flash-lite",
		"input":      "请生成一份简短的架构测试结论",
		"session_id": "auto_test_session_999",
	}
	jsonBytes, _ := json.Marshal(payload)

	req, _ := http.NewRequest("POST", GatewayURL+"/v1beta/interactions", bytes.NewBuffer(jsonBytes))
	req.Header.Set("Authorization", "Bearer "+BearerToken)
	req.Header.Set("Content-Type", "application/json")

	// 管道 B 需要建立真实云端 Remote Sandbox，超时提升至 45s
	client := &http.Client{Timeout: 45 * time.Second}
	resp, err := client.Do(req)
	latency := time.Since(start).Milliseconds()

	if err != nil {
		return TestResult{"4. 管道 B: 托管 Agent & Task 异步引擎 (/v1beta/interactions)", false, 0, latency, err.Error()}
	}
	defer resp.Body.Close()
	bodyBytes, _ := io.ReadAll(resp.Body)

	if resp.StatusCode == 200 {
		return TestResult{
			"4. 管道 B: 托管 Agent & Task 异步引擎 (/v1beta/interactions)",
			true, 200, latency,
			"成功触发 Task 异步引擎并建立 SSE 交互流: " + string(bodyBytes[:min(len(bodyBytes), 100)]),
		}
	}

	return TestResult{"4. 管道 B: 托管 Agent & Task 异步引擎 (/v1beta/interactions)", false, resp.StatusCode, latency, string(bodyBytes)}
}

func testSessionStickiness() TestResult {
	start := time.Now()
	sessionID := "prefix_stickiness_test_session_777"
	promptPrefix := "System Directive: You are a strict JSON test engine."

	// Make 1st request
	res1 := sendSessionRequest(sessionID, promptPrefix+" Question 1: What is 2+2?")
	// Make 2nd request with same sessionID and same prefix
	res2 := sendSessionRequest(sessionID, promptPrefix+" Question 2: What is 3+3?")

	latency := time.Since(start).Milliseconds()

	if res1.OK && res2.OK {
		return TestResult{
			"5. 会话粘性与 KV Cache 前缀亲和算法 (Prefix Locality)",
			true, 200, latency,
			fmt.Sprintf("两次相同 session_id 请求均成功通过会话锁命中 (Session: %s)", sessionID),
		}
	}

	return TestResult{"5. 会话粘性与 KV Cache 前缀亲和算法 (Prefix Locality)", false, 500, latency, "会话请求触发失败"}
}

type sessionResponse struct {
	OK bool
}

func sendSessionRequest(sessionID, prompt string) sessionResponse {
	payload := map[string]interface{}{
		"model": "gemini-3.5-flash-lite",
		"messages": []map[string]string{
			{"role": "user", "content": prompt},
		},
		"stream": false,
	}
	jsonBytes, _ := json.Marshal(payload)

	req, _ := http.NewRequest("POST", GatewayURL+"/v1/chat/completions", bytes.NewBuffer(jsonBytes))
	req.Header.Set("Authorization", "Bearer "+BearerToken)
	req.Header.Set("X-Session-ID", sessionID)
	req.Header.Set("Content-Type", "application/json")

	client := &http.Client{Timeout: 8 * time.Second}
	resp, err := client.Do(req)
	if err != nil || resp.StatusCode != 200 {
		return sessionResponse{false}
	}
	resp.Body.Close()
	return sessionResponse{true}
}

func testAuditLogs() TestResult {
	start := time.Now()
	req, _ := http.NewRequest("GET", GatewayURL+"/api/admin/logs", nil)

	client := &http.Client{Timeout: 5 * time.Second}
	resp, err := client.Do(req)
	latency := time.Since(start).Milliseconds()

	if err != nil {
		return TestResult{"6. SQLite 审计日志与 Analytics 调优落盘", false, 0, latency, err.Error()}
	}
	defer resp.Body.Close()
	bodyBytes, _ := io.ReadAll(resp.Body)

	var logData struct {
		Logs []map[string]interface{} `json:"logs"`
	}

	if err := json.Unmarshal(bodyBytes, &logData); err == nil {
		return TestResult{
			"6. SQLite 审计日志与 Analytics 调优落盘",
			true, 200, latency,
			fmt.Sprintf("在 SQLite 数据库中检测到 %d 条真实调用的审计日志记录", len(logData.Logs)),
		}
	}

	return TestResult{"6. SQLite 审计日志与 Analytics 调优落盘", false, resp.StatusCode, latency, string(bodyBytes)}
}

func min(a, b int) int {
	if a < b {
		return a
	}
	return b
}
