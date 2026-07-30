import urllib.request
import json
import time
import sys

GATEWAY_URL = "http://localhost:8090/v1/chat/completions"
BEARER_TOKEN = "sk-gemini-8f1c868647eaf498489c172f80b85d81051db3c31410919c"
SESSION_ID = "shakespeare_20_turn_benchmark"

prompts = [
    "请深入分析莎士比亚四大悲剧（《哈姆雷特》、《麦克白》、《奥赛罗》、《李尔王》）的艺术特色与悲剧成因，字数尽量详尽丰富，不少于1500字。",
    "继续探讨《哈姆雷特》中延宕（Procrastination）心理的戏剧张力，结合性格即命运的古典悲剧观点展开2000字深度长文剖析。",
    "请详细分析《麦克白》中麦克白夫人的心理演变历程，从野心勃勃到精神崩溃的罪咎心理，要求举例剧本台词详细论述。",
    "论述莎士比亚十四行诗（Sonnets）的音韵结构、五步抑扬格（Iambic Pentameter）以及对爱、时间与永恒主题的艺术表现。",
    "剖析《奥赛罗》中伊阿古（Iago）的‘无动机的恶’（Motiveless Malignity）以及奥赛罗嫉妒心理的悲剧根源。",
    "分析《李尔王》中的荒诞感与宇宙悲剧色彩，结合疯癫、眼瞎与真理的象征隐喻展开深入探讨。",
    "请探讨莎士比亚传奇剧（如《暴风雨》）中的宽恕、和解与超脱艺术，与早期悲剧形成怎样的艺术对照？",
    "结合文艺复兴时期的人文主义思想，探讨莎士比亚戏剧中‘人是万物的灵长’这一思想与悲剧现实的冲突。",
    "详细剖析莎士比亚戏剧中的丑角（Fool/Jester）形象，他们在推动情节、揭示真理与提供历史讽刺方面的艺术功能。",
    "探讨莎士比亚戏剧中的超自然元素（如《麦克白》的女巫、《哈姆雷特》的鬼魂、《暴风雨》的精灵）的戏剧美学价值。",
    "分析莎士比亚历史剧（如《亨利四世》、《理查三世》）中对权力、合法性与君王政治哲学的深刻思考。",
    "对比莎士比亚喜剧（如《威尼斯商人》、《第十二夜》）与悲剧在节奏、语言风格及社会批判维度的异同。",
    "探讨莎士比亚戏剧语言中的隐喻、双关语（Puns）与白话诗（Blank Verse）的表达艺术及其对后世文学的影响。",
    "详细剖析《威尼斯商人》中夏洛克（Shylock）这一复杂反派人物的社会阶级与反犹主义历史背景。",
    "请论述莎士比亚戏剧在19世纪浪漫主义时期及20世纪现代主义时期的批判性接收与演绎变革。",
    "探讨莎士比亚舞台剧的‘无景舞台’（Bare Stage）艺术特征，以及如何通过语言在观众脑海中构建宏大场景。",
    "分析《罗密欧与朱丽叶》中宿命感与青春热情、家族仇恨之间的剧烈碰撞与诗意悲剧美学。",
    "深入研究莎士比亚作品中的女性形象（女权视角）：从麦克白夫人的权力欲到考狄利娅的纯洁与坚贞。",
    "探讨莎士比亚戏剧电影化适配（如劳伦斯·奥利弗、黑泽明《蜘蛛巢城》、肯尼斯·布拉纳）的跨媒介艺术重构。",
    "总结总结：综合上述20轮讨论，全面梳理莎士比亚作为‘永恒的时代诗人’（Not of an age, but for all time）的终极美学成就与现代启示。"
]

def run_dialogue_benchmark():
    print("==========================================================================")
    print("🎭 莎士比亚艺术 20 轮长文本对话压测开始 (模型: gemini-3.5-flash-lite)")
    print("==========================================================================")
    
    messages = [
        {"role": "system", "content": "你是一位世界顶级的莎士比亚戏剧文学专家与美学批评家。你的回答应当学术严谨、文采斐然、深度极高，并且针对每个问题提供极其详尽、全面、长篇幅的深度剖析长文。"}
    ]

    total_prompt_tokens = 0
    total_cached_tokens = 0
    total_completion_tokens = 0
    total_latency_ms = 0

    results = []

    for i, user_prompt in enumerate(prompts):
        turn_num = i + 1
        messages.append({"role": "user", "content": user_prompt})

        payload = {
            "model": "gemini-3.5-flash-lite",
            "messages": messages,
            "session_id": SESSION_ID,
            "stream": False
        }

        headers = {
            "Authorization": f"Bearer {BEARER_TOKEN}",
            "Content-Type": "application/json"
        }

        req = urllib.request.Request(GATEWAY_URL, data=json.dumps(payload).encode("utf-8"), headers=headers)
        
        start_time = time.time()
        print(f"\n[轮次 {turn_num:02d}/20] 发起请求 (当前 Prompt 消息历史长度: {len(messages)} 条)...")
        
        try:
            with urllib.request.urlopen(req, timeout=90) as resp:
                latency_ms = int((time.time() - start_time) * 1000)
                res_data = json.loads(resp.read().decode("utf-8"))
                
                choice = res_data["choices"][0]["message"]
                assistant_reply = choice["content"]
                usage = res_data.get("usage", {})
                
                p_tok = usage.get("prompt_tokens", 0)
                c_tok = usage.get("cached_tokens", 0)
                o_tok = usage.get("completion_tokens", 0)

                total_prompt_tokens += p_tok
                total_cached_tokens += c_tok
                total_completion_tokens += o_tok
                total_latency_ms += latency_ms

                messages.append({"role": "assistant", "content": assistant_reply})

                reply_char_len = len(assistant_reply)
                print(f"  ✅ 轮次 {turn_num:02d} 成功! 耗时: {latency_ms} ms | 回复字数: {reply_char_len} 字")
                print(f"  📊 本轮 Usage: Prompt={p_tok}, Cached={c_tok}, Completion={o_tok}")
                
                results.append({
                    "turn": turn_num,
                    "latency_ms": latency_ms,
                    "prompt_tokens": p_tok,
                    "cached_tokens": c_tok,
                    "completion_tokens": o_tok,
                    "reply_len": reply_char_len
                })

        except Exception as e:
            print(f"  ❌ 轮次 {turn_num:02d} 请求失败: {e}")

        time.sleep(1)

    print("\n==========================================================================")
    print("🏆 莎士比亚 20 轮长文本对话真实测试汇总")
    print("==========================================================================")
    print(f"1. 总对话轮次: {len(results)}/20")
    print(f"2. 输入 Tokens 累计 (Prompt Tokens): {total_prompt_tokens}")
    print(f"3. 缓存节省 Tokens 累计 (Cached Tokens): {total_cached_tokens}")
    print(f"4. 输出 Tokens 累计 (Completion Tokens): {total_completion_tokens}")
    print(f"5. 平均单轮耗时: {total_latency_ms // len(results) if results else 0} ms")

if __name__ == "__main__":
    run_dialogue_benchmark()
