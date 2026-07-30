package db

import (
	"database/sql"
	"fmt"
	"os"
	"path/filepath"
	"time"

	_ "github.com/glebarez/go-sqlite"
)

type DB struct {
	*sql.DB
}

func InitDB(dbPath string) (*DB, error) {
	dir := filepath.Dir(dbPath)
	if err := os.MkdirAll(dir, 0755); err != nil {
		return nil, fmt.Errorf("failed to create db directory: %w", err)
	}

	db, err := sql.Open("sqlite", dbPath)
	if err != nil {
		return nil, fmt.Errorf("failed to open sqlite db: %w", err)
	}

	db.SetMaxOpenConns(4) // GW-P2-D8: 提高并发，依赖 busy_timeout 避免锁
	
	// GW-P2-D1: Ensure 600 permissions
	_ = os.Chmod(dbPath, 0600)

	schema := `
	PRAGMA busy_timeout=5000;
	PRAGMA journal_mode=WAL;
	PRAGMA foreign_keys=ON;

	CREATE TABLE IF NOT EXISTS accounts (
		id TEXT PRIMARY KEY,
		name TEXT DEFAULT '',
		type TEXT NOT NULL,
		api_key TEXT,
		bearer_token TEXT,
		project_id TEXT,
		group_name TEXT DEFAULT 'default',
		weight INTEGER DEFAULT 10,
		priority INTEGER DEFAULT 0,
		status TEXT DEFAULT 'enabled',
		response_time_ms INTEGER DEFAULT 0,
		total_requests INTEGER DEFAULT 0,
		failed_requests INTEGER DEFAULT 0,
		last_used_at DATETIME,
		cooldown_until DATETIME
	);

	CREATE TABLE IF NOT EXISTS gateway_tokens (
		id TEXT PRIMARY KEY,
		name TEXT NOT NULL,
		token TEXT UNIQUE NOT NULL,
		status TEXT DEFAULT 'enabled',
		created_at DATETIME DEFAULT CURRENT_TIMESTAMP
	);

	CREATE TABLE IF NOT EXISTS tasks (
		id TEXT PRIMARY KEY,
		session_id TEXT,
		model TEXT,
		status TEXT NOT NULL,
		prompt_summary TEXT,
		result_summary TEXT,
		raw_output TEXT,
		created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
		updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
	);

	CREATE TABLE IF NOT EXISTS audit_logs (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		request_id TEXT,
		task_id TEXT,
		account_id TEXT,
		pipeline TEXT,
		model TEXT,
		prompt_tokens INTEGER DEFAULT 0,
		cached_tokens INTEGER DEFAULT 0,
		completion_tokens INTEGER DEFAULT 0,
		latency_ms INTEGER DEFAULT 0,
		status_code INTEGER,
		created_at DATETIME DEFAULT CURRENT_TIMESTAMP
	);

	CREATE TABLE IF NOT EXISTS models_cache (
		id TEXT PRIMARY KEY,
		display_name TEXT,
		description TEXT,
		category TEXT,
		rpd INTEGER DEFAULT 0,
		rpm INTEGER DEFAULT 0,
		tpm TEXT DEFAULT '',
		input_limit INTEGER DEFAULT 0,
		output_limit INTEGER DEFAULT 0,
		status TEXT DEFAULT 'active',
		updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
	);
	`

	if _, err := db.Exec(schema); err != nil {
		db.Close()
		return nil, fmt.Errorf("failed to initialize db schema: %w", err)
	}

	// Migrations
	_, _ = db.Exec(`ALTER TABLE accounts ADD COLUMN name TEXT DEFAULT '';`)
	_, _ = db.Exec(`ALTER TABLE accounts ADD COLUMN api_key TEXT;`)
	_, _ = db.Exec(`ALTER TABLE accounts ADD COLUMN bearer_token TEXT;`)
	_, _ = db.Exec(`ALTER TABLE accounts ADD COLUMN project_id TEXT;`)
	_, _ = db.Exec(`ALTER TABLE accounts ADD COLUMN group_name TEXT DEFAULT 'default';`)
	_, _ = db.Exec(`ALTER TABLE accounts ADD COLUMN priority INTEGER DEFAULT 0;`)
	_, _ = db.Exec(`ALTER TABLE accounts ADD COLUMN status TEXT DEFAULT 'enabled';`)
	_, _ = db.Exec(`ALTER TABLE accounts ADD COLUMN response_time_ms INTEGER DEFAULT 0;`)

	// GW-P2-D9: 定期清理日志和任务
	go func() {
		// Wait a bit before first cleanup
		time.Sleep(5 * time.Minute)
		for {
			_, _ = db.Exec(`DELETE FROM audit_logs WHERE created_at < datetime('now','-30 days')`)
			_, _ = db.Exec(`DELETE FROM tasks WHERE created_at < datetime('now','-30 days')`)
			time.Sleep(1 * time.Hour)
		}
	}()

	return &DB{DB: db}, nil
}

type ModelMetaDB struct {
	ID               string
	DisplayName      string
	Description      string
	Category         string
	RPD              int
	RPM              int
	TPM              string
	InputTokenLimit  int
	OutputTokenLimit int
	Status           string
}

func (db *DB) SaveModelsCache(models []ModelMetaDB) error {
	tx, err := db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()

	_, _ = tx.Exec("DELETE FROM models_cache;")
	stmt, err := tx.Prepare(`INSERT INTO models_cache (id, display_name, description, category, rpd, rpm, tpm, input_limit, output_limit, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`)
	if err != nil {
		return err
	}
	defer stmt.Close()

	for _, m := range models {
		_, _ = stmt.Exec(m.ID, m.DisplayName, m.Description, m.Category, m.RPD, m.RPM, m.TPM, m.InputTokenLimit, m.OutputTokenLimit, m.Status)
	}

	return tx.Commit()
}

func (db *DB) LoadModelsCache() ([]ModelMetaDB, error) {
	rows, err := db.Query(`SELECT id, display_name, description, category, rpd, rpm, tpm, input_limit, output_limit, status FROM models_cache ORDER BY rpd DESC;`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var list []ModelMetaDB
	for rows.Next() {
		var m ModelMetaDB
		if err := rows.Scan(&m.ID, &m.DisplayName, &m.Description, &m.Category, &m.RPD, &m.RPM, &m.TPM, &m.InputTokenLimit, &m.OutputTokenLimit, &m.Status); err == nil {
			list = append(list, m)
		}
	}
	return list, nil
}
