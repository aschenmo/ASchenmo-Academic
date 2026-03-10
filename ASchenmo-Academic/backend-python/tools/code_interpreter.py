import sys
import io
import json
import traceback
from typing import Dict, Any, Optional
from RestrictedPython import compile_restricted, safe_globals, limited_builtins
from RestrictedPython.Guards import safe_builtins, full_write_guard
from RestrictedPython.PrintCollector import PrintCollector
import numpy as np
import pandas as pd
import plotly.graph_objects as go
import plotly.express as px
import matplotlib.pyplot as plt

class SecureCodeInterpreter:
    """
    一个安全的 Python 代码解释器，专门用于科研绘图。
    使用 RestrictedPython 限制 builtins 和文件系统访问。
    """
    
    def __init__(self):
        # 准备安全的全局变量
        self.globals = safe_globals.copy()
        
        # 注入受限的 builtins
        my_builtins = safe_builtins.copy()
        my_builtins.update(limited_builtins)
        
        # 允许基础类型转换
        allowed_builtins = ['list', 'dict', 'set', 'tuple', 'str', 'int', 'float', 'bool', 'len', 'range', 'enumerate', 'zip', 'min', 'max', 'sum']
        for b in allowed_builtins:
            if hasattr(__builtins__, b):
                 my_builtins[b] = getattr(__builtins__, b)
            elif isinstance(__builtins__, dict) and b in __builtins__:
                 my_builtins[b] = __builtins__[b]

        self.globals['__builtins__'] = my_builtins
        self.globals['_getattr_'] = getattr
        self.globals['_write_'] = full_write_guard 
        self.globals['_print_'] = PrintCollector # 必须注入 _print_ 才能使用 print()
        self.globals['print'] = PrintCollector # 同时映射 print 到收集器
        
        # 注入科学计算库
        self.globals['np'] = np
        self.globals['pd'] = pd
        self.globals['go'] = go
        self.globals['px'] = px
        self.globals['plt'] = plt
        
    def run(self, code: str) -> Dict[str, Any]:
        """
        运行代码并捕获结果。
        绘图建议：
        - Plotly: 赋值给 `fig` 变量
        - Matplotlib: 直接使用 plt.plot() 等，最后会捕获当前 figure
        """
        # 重定向 stdout 以捕获 print 输出
        stdout = io.StringIO()
        old_stdout = sys.stdout
        sys.stdout = stdout
        
        result = {
            "success": False,
            "stdout": "",
            "stderr": "",
            "plot_data": None, # Plotly JSON or Base64 Image
            "plot_type": None  # 'plotly' or 'matplotlib'
        }
        
        try:
            # 编译代码
            byte_code = compile_restricted(code, filename='<inline_plot>', mode='exec')
            
            # 在受限环境执行
            exec(byte_code, self.globals)
            
            # 1. 检查是否有 plotly 图像 (fig 变量)
            if 'fig' in self.globals:
                fig = self.globals['fig']
                if hasattr(fig, 'to_json'):
                    result['plot_data'] = json.loads(fig.to_json())
                    result['plot_type'] = 'plotly'
                    
            # 2. 如果没有 plotly，检查 matplotlib 是否有当前的绘图
            if not result['plot_data']:
                 if plt.get_fignums():
                    buf = io.BytesIO()
                    plt.savefig(buf, format='png', bbox_inches='tight')
                    plt.close() # 运行完关闭，防止内存泄漏
                    import base64
                    result['plot_data'] = base64.b64encode(buf.getvalue()).decode('utf-8')
                    result['plot_type'] = 'matplotlib'

            result['success'] = True
            
        except Exception as e:
            result['success'] = False
            result['stderr'] = f"{type(e).__name__}: {str(e)}\n" + traceback.format_exc()
        finally:
            sys.stdout = old_stdout
            result['stdout'] = stdout.getvalue()
            
        return result

# 辅助测试函数
if __name__ == "__main__":
    interpreter = SecureCodeInterpreter()
    
    test_code_safe = """
x = [1, 2, 3, 4, 5]
y = [10, 20, 15, 25, 30]
print("Plotting simple line...")
fig = go.Figure(data=go.Scatter(x=x, y=y))
"""
    res = interpreter.run(test_code_safe)
    print(f"Success: {res['success']}")
    print(f"Stdout: {res['stdout']}")
    if not res['success']:
        print(f"Stderr: {res['stderr']}")
    if res['plot_type'] == 'plotly':
        print("Plotly JSON structure captured.")
