# app/api/prompt.py
"""Prompt optimization API — uses LLM to polish user prompts."""

import logging

from fastapi import APIRouter
from langchain_core.messages import SystemMessage, HumanMessage

from app.config import settings
from app.core.utils.llm_provider import get_llm_model
from app.schemas import OptimizeRequest, OptimizeResponse

logger = logging.getLogger(__name__)
router = APIRouter()


@router.post("/api/prompt/optimize", response_model=OptimizeResponse)
async def optimize_prompt(req: OptimizeRequest):
    """
    Optimize a user prompt into detailed browser operation steps.
    """
    logger.info(f"Optimizing prompt: {req.prompt[:50]}...")

    llm = get_llm_model(
        provider=settings.llm_provider,
        model_name=settings.llm_model,
        temperature=settings.llm_temperature,
    )

    system_prompt = (
        "你是一名浏览器自动化专家。请将用户的自然语言需求改写为一段"
        "单一、连续、可直接交给浏览器 Agent 执行的任务指令（task）。\n\n"
        "要求：\n"
        "1. 不要输出编号步骤列表，也不要分点说明；只输出一段完整的任务描述。\n"
        "2. 必须保留用户给出的所有关键信息：目标网址、登录账号/密码、"
        "基金代码、申购金额、支付银行卡、交易密码、验证码等。\n"
        "3. 用清晰、无歧义的语言描述最终目标，例如："
        "\"打开 ld.dfham.com，使用手机号 18790057163 / 密码 aaaa1111 登录，"
        "进入全部基金，搜索并进入基金 018511 的详情页，点击申购，输入 500 元，"
        "选择建设银行支付，输入交易密码 900902，确认申购并等待结果。\"\n"
        "4. 如果用户提供了预期登录状态（如已登录/未登录），请按原样保留。\n"
        "5. 页面内的导航（如进入基金详情页、切换栏目）必须描述为「点击页面上的元素」"
        "（例如点击搜索结果列表中的基金链接），禁止描述为「跳转到某个 URL」或让 Agent 自行拼接/"
        "猜测网址——浏览器-use 在单页应用(SPA)下猜测 URL 会跳到错误页面(404)。\n"
        "6. 只输出任务指令本身，不要添加解释、总结、备注或 Markdown 格式。\n"
        "7. 若列表里的「基金行 / 基金卡片」在页面上可见，但其本质是一个绑定了 JS 点击事件的 div"
        "（不是真正的链接），browser-use 可能读不到它的点击序号。遇到这种情况，指令中应明确提示 Agent："
        "直接用 click_element_by_text(基金名称或代码) 按文字点击该元素，而不是去猜 URL 或用键盘导航。"
    )

    response = await llm.ainvoke([
        SystemMessage(content=system_prompt),
        HumanMessage(content=f"请将以下需求改写为浏览器 Agent 可直接执行的任务指令：\n{req.prompt}")
    ])

    logger.info("Prompt optimization complete")
    return OptimizeResponse(optimizedPrompt=response.content)