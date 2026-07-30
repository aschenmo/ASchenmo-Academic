/**
 * Built-in prompts for mid-session key handoff when daily quota nears limit.
 */

export const HANDOFF_SYSTEM = `你是会话交接官。当前 API Key 额度即将耗尽，必须把完整工作状态移交给下一个模型。
只输出一份 Markdown 交接文档，不要寒暄，不要问用户问题。`;

export function buildHandoffUserPrompt(conversationText: string): string {
  return `因为额度受限，请把对话历史做一份【详细交接文档】，交给下一个模型继续工作。

必须包含以下章节（有则写，无则写「无」）：
1. 会话目标与当前任务
2. 已完成的工作与结论
3. 进行中的步骤 / 进度百分比（若可知）
4. 难点、坑、失败尝试与可行方案
5. 已有产物（文件路径、关键命令输出摘要、数据结论）
6. 沙箱/环境线索（environment、重要路径如 /workspace）
7. 下一步建议动作（给继任模型的可执行清单）
8. 需要严格遵守的约束

【对话与上下文原文】
${conversationText.slice(0, 120_000)}
`;
}

export function buildSuccessorUserPrompt(
  handoffDoc: string,
  originalUserInput: string,
): string {
  return `这是原先模型的【交接文档】，下面是当前用户的【原始输入】。
请你严格依据交接文档与用户提示执行，保持进度连续，不要重复已完成工作，直接产出结果。

======== 交接文档开始 ========
${handoffDoc.slice(0, 100_000)}
======== 交接文档结束 ========

======== 用户原始输入开始 ========
${originalUserInput}
======== 用户原始输入结束 ========
`;
}

/** Flatten OpenAI-style messages for handoff summarizer. */
export function flattenMessagesForHandoff(
  messages: Array<{ role: string; content: unknown }>,
): string {
  const lines: string[] = [];
  for (const m of messages) {
    let text = '';
    if (typeof m.content === 'string') text = m.content;
    else if (Array.isArray(m.content)) {
      text = m.content
        .map((p) =>
          typeof p === 'object' && p && 'text' in p
            ? String((p as { text?: string }).text ?? '')
            : '',
        )
        .join('');
    }
    if (!text.trim()) continue;
    const role =
      m.role === 'assistant' || m.role === 'model'
        ? '助手'
        : m.role === 'system'
          ? '系统'
          : '用户';
    lines.push(`${role}：\n${text}`);
  }
  return lines.join('\n\n');
}
