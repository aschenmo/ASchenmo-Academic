import type { Provider } from '../stores/useSettingsStore';

export interface ChatMessage {
    role: 'system' | 'user' | 'assistant';
    content: string;
}

export interface ChatResponse {
    text: string;
    usage?: {
        prompt_tokens: number;
        completion_tokens: number;
        total_tokens: number;
    };
}

export interface LLMService {
    chat(modelId: string, messages: ChatMessage[]): Promise<ChatResponse>;
}

export function getLlmService(provider: Provider): LLMService {
    // A simplified OpenAI-compatible service abstraction
    return {
        async chat(modelId: string, messages: ChatMessage[]): Promise<ChatResponse> {
            const baseUrl = provider.baseUrl || 'https://api.openai.com/v1';
            const endpoint = baseUrl.endsWith('/') ? `${baseUrl}chat/completions` : `${baseUrl}/chat/completions`;

            const res = await fetch(endpoint, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${provider.apiKey}`
                },
                body: JSON.stringify({
                    model: modelId,
                    messages: messages
                })
            });

            if (!res.ok) {
                const errText = await res.text();
                throw new Error(`[${provider.name}] LLM 请求失败 (${res.status}): ${errText}`);
            }

            const data = await res.json();
            return {
                text: data.choices?.[0]?.message?.content || '',
                usage: data.usage
            };
        }
    };
}
