package task

import (
	"encoding/json"
	"fmt"
	"sync"
	"time"

	"gemini-enhanced-gateway/internal/db"
)

type TaskItem struct {
	ID            string    `json:"id"`
	SessionID     string    `json:"session_id,omitempty"`
	Model         string    `json:"model"`
	Status        string    `json:"status"` // "processing", "completed", "failed"
	PromptSummary string    `json:"prompt_summary"`
	ResultSummary string    `json:"result_summary,omitempty"`
	RawOutput     string    `json:"raw_output,omitempty"`
	CreatedAt     time.Time `json:"created_at"`
	UpdatedAt     time.Time `json:"updated_at"`
}

type Event struct {
	Type    string `json:"type"`
	Content string `json:"content"`
}

type TaskManager struct {
	db        *db.DB
	mu        sync.RWMutex
	listeners map[string][]chan Event
}

func NewTaskManager(database *db.DB) *TaskManager {
	return &TaskManager{
		db:        database,
		listeners: make(map[string][]chan Event),
	}
}

func (tm *TaskManager) CreateTask(taskID, sessionID, model, promptSummary string) (*TaskItem, error) {
	now := time.Now()
	item := &TaskItem{
		ID:            taskID,
		SessionID:     sessionID,
		Model:         model,
		Status:        "processing",
		PromptSummary: promptSummary,
		CreatedAt:     now,
		UpdatedAt:     now,
	}

	_, err := tm.db.Exec(`
		INSERT INTO tasks (id, session_id, model, status, prompt_summary, created_at, updated_at)
		VALUES (?, ?, ?, ?, ?, ?, ?)
	`, item.ID, item.SessionID, item.Model, item.Status, item.PromptSummary, item.CreatedAt, item.UpdatedAt)

	if err != nil {
		return nil, fmt.Errorf("failed to insert task: %w", err)
	}

	return item, nil
}

func (tm *TaskManager) GetTask(taskID string) (*TaskItem, error) {
	row := tm.db.QueryRow(`
		SELECT id, session_id, model, status, prompt_summary, result_summary, raw_output, created_at, updated_at
		FROM tasks WHERE id = ?
	`, taskID)

	var item TaskItem
	var sessionID, resultSummary, rawOutput json.RawMessage

	err := row.Scan(
		&item.ID, &sessionID, &item.Model, &item.Status,
		&item.PromptSummary, &resultSummary, &rawOutput,
		&item.CreatedAt, &item.UpdatedAt,
	)
	if err != nil {
		return nil, err
	}

	return &item, nil
}

func (tm *TaskManager) UpdateTask(taskID, status, resultSummary, rawOutput string) error {
	now := time.Now()
	_, err := tm.db.Exec(`
		UPDATE tasks
		SET status = ?, result_summary = ?, raw_output = ?, updated_at = ?
		WHERE id = ?
	`, status, resultSummary, rawOutput, now, taskID)

	// Notify SSE listeners
	tm.BroadcastEvent(taskID, Event{
		Type:    status,
		Content: resultSummary,
	})

	return err
}

func (tm *TaskManager) Subscribe(taskID string) chan Event {
	tm.mu.Lock()
	defer tm.mu.Unlock()

	ch := make(chan Event, 10)
	tm.listeners[taskID] = append(tm.listeners[taskID], ch)
	return ch
}

func (tm *TaskManager) Unsubscribe(taskID string, ch chan Event) {
	tm.mu.Lock()
	defer tm.mu.Unlock()

	listeners := tm.listeners[taskID]
	for i, listener := range listeners {
		if listener == ch {
			tm.listeners[taskID] = append(listeners[:i], listeners[i+1:]...)
			close(ch)
			break
		}
	}
}

func (tm *TaskManager) BroadcastEvent(taskID string, event Event) {
	tm.mu.RLock()
	defer tm.mu.RUnlock()

	for _, ch := range tm.listeners[taskID] {
		select {
		case ch <- event:
		default:
		}
	}
}
