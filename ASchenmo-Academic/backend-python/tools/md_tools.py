"""
md_tools.py — AI-powered Markdown writing assistant tools.

Provides rewrite, expand, translate, and outline generation
via LiteLLM. Used by the /md/ API endpoints.
"""

import logging
from typing import Optional

logger = logging.getLogger(__name__)


REWRITE_SYSTEM = """你是一个专业的学术写作助手。
根据用户指定的风格，对选中的文本进行改写。
仅输出改写后的文本，不要包含任何解释或引导语。
保持学术论文的严谨性和准确性。"""

EXPAND_SYSTEM = """你是一个专业的学术写作助手。
根据用户提供的内容和上下文，对给定段落进行扩写。
扩写要保持原文主旨，增加细节、论证或引用。
仅输出扩写后的文本。"""

OUTLINE_SYSTEM = """你是一个专业的学术综述写作助手。
根据用户提供的主题，生成一个完整的学术综述大纲。
使用 Markdown 格式输出，包含一级和二级标题。
每个章节下列出 2-3 个要点。"""

TRANSLATE_SYSTEM = """你是一个专业的学术翻译专家。
将给定文本翻译为目标语言，保持学术术语的准确性。
仅输出翻译后的文本，不要包含原文或解释。"""


async def rewrite_selection(text: str, style: str = "academic") -> dict:
    """Rewrite selected text in a given style."""
    style_map = {
        "academic": "以更严谨的学术风格改写以下文本",
        "concise": "以更简洁的方式改写以下文本，保持核心含义",
        "elaborate": "以更详细、丰富的方式改写以下文本",
        "formal": "以更正式的语气改写以下文本",
    }
    instruction = style_map.get(style, f"按照「{style}」风格改写以下文本")

    try:
        import litellm
        response = await litellm.acompletion(
            model="deepseek-ai/DeepSeek-V3.2",
            messages=[
                {"role": "system", "content": REWRITE_SYSTEM},
                {"role": "user", "content": f"{instruction}：\n\n{text}"},
            ],
            temperature=0.4,
            max_tokens=2000,
        )
        return {"success": True, "result": response.choices[0].message.content.strip()}
    except Exception as e:
        logger.error(f"Rewrite failed: {e}")
        return {"success": False, "result": "", "error": str(e)}


async def expand_paragraph(text: str, context: str = "") -> dict:
    """Expand a paragraph with more detail."""
    try:
        import litellm
        user_msg = f"请扩写以下段落：\n\n{text}"
        if context:
            user_msg += f"\n\n参考上下文：\n{context[:2000]}"

        response = await litellm.acompletion(
            model="deepseek-ai/DeepSeek-V3.2",
            messages=[
                {"role": "system", "content": EXPAND_SYSTEM},
                {"role": "user", "content": user_msg},
            ],
            temperature=0.5,
            max_tokens=3000,
        )
        return {"success": True, "result": response.choices[0].message.content.strip()}
    except Exception as e:
        logger.error(f"Expand failed: {e}")
        return {"success": False, "result": "", "error": str(e)}


async def generate_outline(topic: str) -> dict:
    """Generate a review/paper outline for a given topic."""
    try:
        import litellm
        response = await litellm.acompletion(
            model="deepseek-ai/DeepSeek-V3.2",
            messages=[
                {"role": "system", "content": OUTLINE_SYSTEM},
                {"role": "user", "content": f"请为以下主题生成学术综述大纲：\n\n{topic}"},
            ],
            temperature=0.5,
            max_tokens=3000,
        )
        return {"success": True, "result": response.choices[0].message.content.strip()}
    except Exception as e:
        logger.error(f"Outline generation failed: {e}")
        return {"success": False, "result": "", "error": str(e)}


async def translate_text(text: str, target_lang: str = "en") -> dict:
    """Translate text to target language."""
    lang_names = {"en": "英语", "zh": "中文", "ja": "日语", "ko": "韩语", "de": "德语", "fr": "法语"}
    lang_name = lang_names.get(target_lang, target_lang)

    try:
        import litellm
        response = await litellm.acompletion(
            model="deepseek-ai/DeepSeek-V3.2",
            messages=[
                {"role": "system", "content": TRANSLATE_SYSTEM},
                {"role": "user", "content": f"请将以下文本翻译为{lang_name}：\n\n{text}"},
            ],
            temperature=0.3,
            max_tokens=3000,
        )
        return {"success": True, "result": response.choices[0].message.content.strip()}
    except Exception as e:
        logger.error(f"Translation failed: {e}")
        return {"success": False, "result": "", "error": str(e)}
