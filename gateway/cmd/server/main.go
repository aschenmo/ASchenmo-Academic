package main

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"fmt"
	"log"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"gemini-enhanced-gateway/internal/config"
	"gemini-enhanced-gateway/internal/db"
	"gemini-enhanced-gateway/internal/fallback"
	"gemini-enhanced-gateway/internal/hook"
	"gemini-enhanced-gateway/internal/mcp"
	"gemini-enhanced-gateway/internal/pool"
	"gemini-enhanced-gateway/internal/proxy"
	"gemini-enhanced-gateway/internal/scheduler"
	"gemini-enhanced-gateway/internal/task"
)

func main() {
	configPath := "config.yaml"
	if len(os.Args) > 1 {
		configPath = os.Args[1]
	}

	log.Printf("[Init] Loading gateway configuration from %s ...", configPath)
	cfg, err := config.LoadConfig(configPath)
	if err != nil {
		log.Fatalf("[Init Error] Failed to load config: %v", err)
	}

	log.Printf("[Init] Initializing SQLite database at %s ...", cfg.Server.DBPath)
	database, err := db.InitDB(cfg.Server.DBPath)
	if err != nil {
		log.Fatalf("[Init Error] Failed to initialize DB: %v", err)
	}
	defer database.Close()

	// 🔑 G2 启动引导：config tokens 为空且 DB 中无任何 token 时，自动生成一个初始网关 Token，
	// 杜绝"tokens 为空 = 全站裸奔"的鉴权真空
	if len(cfg.Gateway.Tokens) == 0 {
		var tokenCount int
		if err := database.QueryRow(`SELECT COUNT(*) FROM gateway_tokens`).Scan(&tokenCount); err != nil {
			log.Fatalf("[Init Error] Failed to count gateway tokens: %v", err)
		}
		if tokenCount == 0 {
			randBytes := make([]byte, 16) // 16 字节 = 32 位 hex
			if _, err := rand.Read(randBytes); err != nil {
				log.Fatalf("[Init Error] Failed to generate initial gateway token: %v", err)
			}
			initialToken := "sk-gw-" + hex.EncodeToString(randBytes)
			tokenID := fmt.Sprintf("tok_%d", time.Now().UnixNano()/1e6)
			if _, err := database.Exec(`INSERT INTO gateway_tokens (id, name, token, status) VALUES (?, ?, ?, 'enabled')`, tokenID, "Initial Bootstrap Token", initialToken); err != nil {
				log.Fatalf("[Init Error] Failed to insert initial gateway token: %v", err)
			}
			log.Printf("🔑 首次启动：已生成初始网关 Token，请妥善保存： %s", initialToken)
		} else {
			log.Printf("[Init] 🔐 认证使用 DB 中的 %d 个 token", tokenCount)
		}
	}

	log.Printf("[Init] Registering %d accounts in pool ...", len(cfg.Accounts))
	accountPool := pool.NewPool(cfg.Accounts, database)

	log.Printf("[Init] Initializing Scheduler (Prefix Locality Enabled: %t) ...", cfg.Scheduler.EnablePrefixLocality)
	sched := scheduler.NewScheduler(accountPool)

	log.Printf("[Init] Initializing Task Manager ...")
	taskMgr := task.NewTaskManager(database)

	log.Printf("[Init] Initializing Security Hook Engine ...")
	hookEngine := hook.NewHookEngine(cfg.Permissions)

	log.Printf("[Init] Initializing Multi-Model Fallback Engine ...")
	fallbackEng := fallback.NewFallbackEngine(cfg.Fallbacks)

	log.Printf("[Init] Initializing MCP Sidecar Manager ...")
	sidecarMgr := mcp.NewSidecarManager()
	for _, mcpCfg := range cfg.MCPServers {
		if err := sidecarMgr.StartServer(mcpCfg); err != nil {
			log.Printf("[Init Warning] Could not auto-start MCP sidecar '%s': %v", mcpCfg.Name, err)
		}
	}

	handler := proxy.NewHandler(cfg, accountPool, sched, taskMgr, database, hookEngine, fallbackEng, sidecarMgr)

	serverAddr := fmt.Sprintf(":%d", cfg.Server.Port)
	server := &http.Server{
		Addr:         serverAddr,
		Handler:      handler,
		ReadTimeout:  time.Duration(cfg.Server.ReadTimeout) * time.Second,
		WriteTimeout: time.Duration(cfg.Server.WriteTimeout) * time.Second,
	}

	go func() {
		log.Printf("[Ready] Gemini Enhanced Gateway listening on http://0.0.0.0%s", serverAddr)
		if err := server.ListenAndServe(); err != nil && err != http.ErrServerClosed {
			log.Fatalf("[Server Error] %v", err)
		}
	}()

	// Graceful shutdown
	quit := make(chan os.Signal, 1)
	signal.Notify(quit, syscall.SIGINT, syscall.SIGTERM)
	<-quit

	log.Println("[Shutdown] Shutting down gateway gracefully...")
	ctx, cancel := context.WithTimeout(context.Background(), 300*time.Second)
	defer cancel()

	sidecarMgr.Shutdown()
	
	if err := server.Shutdown(ctx); err != nil {
		log.Fatalf("[Shutdown Error] %v", err)
	}
	log.Println("[Shutdown] Gateway stopped.")
}
