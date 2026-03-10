from fastapi import APIRouter, HTTPException
from pydantic import BaseModel
from typing import Optional, Dict, Any
from tools.code_interpreter import SecureCodeInterpreter
from sciplot.generator import generate_plot_code

router = APIRouter(prefix="/sciplot", tags=["sciplot"])

class CodeExecutionRequest(BaseModel):
    code: str
    prompt: Optional[str] = None

class CodeExecutionResponse(BaseModel):
    success: bool
    stdout: str
    stderr: str
    plot_data: Optional[Any] = None
    plot_type: Optional[str] = None

class CodeGenerateRequest(BaseModel):
    prompt: str
    data_context: Optional[str] = None

class CodeGenerateResponse(BaseModel):
    success: bool
    code: str
    error: Optional[str] = None

@router.post("/execute", response_model=CodeExecutionResponse)
async def execute_plot(request: CodeExecutionRequest):
    """
    执行绘图代码并返回结果。
    代码由前端通过 LLM 生成，或者直接从编排器传来。
    """
    interpreter = SecureCodeInterpreter()
    result = interpreter.run(request.code)
    
    if not result["success"] and not result["stdout"] and not result["plot_data"]:
        # 如果彻底失败且没有任何输出，抛出 500
        raise HTTPException(status_code=500, detail=result.get("stderr", "Execution failed"))
        
    return CodeExecutionResponse(**result)


@router.post("/generate", response_model=CodeGenerateResponse)
async def generate_code(request: CodeGenerateRequest):
    """
    NL→Plotly: 根据自然语言描述，通过 LLM 生成绘图 Python 代码。
    生成的代码可直接传给 /execute 执行。
    """
    result = await generate_plot_code(request.prompt, request.data_context)
    return CodeGenerateResponse(**result)

