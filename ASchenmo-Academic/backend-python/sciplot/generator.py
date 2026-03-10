"""
sciplot/generator.py — NL→Plotly code generation via LLM.

Takes a natural language description and generates a Python script
that produces a Plotly figure. The generated code is meant to be
run in SecureCodeInterpreter.
"""

import logging
from typing import Optional

logger = logging.getLogger(__name__)

# System prompt that constrains the LLM to generate valid, sandboxed Plotly code
SCIPLOT_SYSTEM_PROMPT = """你是一个专业的科研数据可视化代码生成器。
你的任务是根据用户描述，生成 Python 绘图代码。

**严格遵守以下规则：**
1. 只使用以下预导入的库：`plotly.graph_objects as go`, `plotly.express as px`, `numpy as np`, `pandas as pd`, `matplotlib.pyplot as plt`
2. 不要使用 `import` 语句（所有库已预导入）
3. 最终结果必须赋值给一个名为 `fig` 的变量（Plotly）或使用 `plt.plot()`（Matplotlib）
4. 优先使用 Plotly，除非用户明确要求 Matplotlib
5. 设置好图表标题、轴标签、图例
6. 使用学术风格配色（Nature/Science 期刊风格）
7. 只输出纯 Python 代码，不要包含 ```python``` 标记或其他说明文字

**示例：**
用户输入: "绘制 y=sin(x) 在 0 到 2π 之间的曲线"

输出:
x = np.linspace(0, 2*np.pi, 200)
y = np.sin(x)
fig = go.Figure()
fig.add_trace(go.Scatter(x=x, y=y, mode='lines', name='sin(x)', line=dict(color='#2563eb', width=2.5)))
fig.update_layout(title='y = sin(x)', xaxis_title='x', yaxis_title='y', template='plotly_white', font=dict(family='Arial'))
"""


async def generate_plot_code(prompt: str, data_context: Optional[str] = None) -> dict:
    """
    Generate Plotly Python code from a natural language description.
    
    Returns:
        {"success": bool, "code": str, "error": str | None}
    """
    try:
        import litellm

        messages = [
            {"role": "system", "content": SCIPLOT_SYSTEM_PROMPT},
        ]

        if data_context:
            messages.append({
                "role": "system",
                "content": f"用户提供了以下数据背景/数据样本，请基于此生成绘图代码：\n\n{data_context[:3000]}"
            })

        messages.append({"role": "user", "content": prompt})

        response = await litellm.acompletion(
            model="deepseek-ai/DeepSeek-V3.2",
            messages=messages,
            temperature=0.3,
            max_tokens=2000,
        )

        code = response.choices[0].message.content.strip()

        # Clean up: remove markdown fences if LLM wraps code in them
        if code.startswith("```python"):
            code = code[len("```python"):].strip()
        if code.startswith("```"):
            code = code[len("```"):].strip()
        if code.endswith("```"):
            code = code[:-3].strip()

        return {"success": True, "code": code, "error": None}

    except Exception as e:
        logger.error(f"Code generation failed: {e}")
        return {"success": False, "code": "", "error": str(e)}
