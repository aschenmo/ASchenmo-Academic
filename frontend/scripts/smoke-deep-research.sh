#!/usr/bin/env bash
# Smoke: create deep_research (or agent_run) task → poll until terminal → print artifacts.
# Usage:
#   export GATEWAY_URL=https://aschenmo.dpdns.org
#   export GATEWAY_TOKEN=...
#   ./scripts/smoke-deep-research.sh [agent_run|deep_research]
set -euo pipefail

BASE="${GATEWAY_URL:-https://aschenmo.dpdns.org}"
BASE="${BASE%/}"
TOKEN="${GATEWAY_TOKEN:?set GATEWAY_TOKEN}"
TYPE="${1:-agent_run}"
PROJECT="${PROJECT_ID:-proj_default}"

if [[ "$TYPE" == "deep_research" ]]; then
  PROMPT="${PROMPT:-用三句话说明 Antigravity Managed Agent 的沙箱能力（联调短任务）。}"
  AGENT="deep-research-preview-04-2026"
else
  PROMPT="${PROMPT:-在沙盒创建 /workspace/smoke.txt 写入 SMOKE_OK 并 cat 它。}"
  AGENT="antigravity-preview-05-2026"
  TYPE="agent_run"
fi

echo "== create $TYPE =="
CREATE=$(curl -sS -X POST "$BASE/api/v1/tasks" \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d "$(jq -n \
    --arg p "$PROJECT" \
    --arg t "$TYPE" \
    --arg prompt "$PROMPT" \
    --arg agent "$AGENT" \
    '{project_id:$p,type:$t,input:{prompt:$prompt,agent:$agent}}')")

echo "$CREATE" | jq .
TASK_ID=$(echo "$CREATE" | jq -r .task_id)
STATUS=$(echo "$CREATE" | jq -r .status)
if [[ -z "$TASK_ID" || "$TASK_ID" == "null" ]]; then
  echo "create failed" >&2
  exit 1
fi

echo "task_id=$TASK_ID status=$STATUS"
echo "== poll =="
for i in $(seq 1 120); do
  BODY=$(curl -sS "$BASE/api/v1/tasks/$TASK_ID" -H "Authorization: Bearer $TOKEN")
  ST=$(echo "$BODY" | jq -r .status)
  PROG=$(echo "$BODY" | jq -r .progress)
  MSG=$(echo "$BODY" | jq -r .message)
  echo "[$i] $ST $PROG% $MSG"
  if [[ "$ST" == "succeeded" || "$ST" == "failed" || "$ST" == "cancelled" ]]; then
    echo "$BODY" | jq '{status,progress,environment_id,interaction_id,artifact_ids,artifacts,result:(.result|if . then {output_len:(.output_text|length),artifact_ids} else null end)}'
    exit 0
  fi
  sleep 10
done

echo "timeout waiting for task" >&2
exit 2
