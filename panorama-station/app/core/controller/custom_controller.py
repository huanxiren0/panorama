import pyperclip
from typing import Optional, Type, Callable, Dict, Any, Union, Awaitable, TypeVar, Tuple
from urllib.parse import urlparse
from pydantic import BaseModel
from browser_use.agent.views import ActionResult
from browser_use.browser.context import BrowserContext
from browser_use.controller.service import Controller
from browser_use.controller.registry.service import Registry, RegisteredAction
from browser_use.controller.views import (
    ClickElementAction,
    DoneAction,
    ExtractPageContentAction,
    GoToUrlAction,
    InputTextAction,
    OpenTabAction,
    ScrollAction,
    SearchGoogleAction,
    SendKeysAction,
    SwitchTabAction,
)
import logging
import inspect
import asyncio
import os
from langchain_core.language_models.chat_models import BaseChatModel
from browser_use.agent.views import ActionModel

from app.core.utils.mcp_client import create_tool_param_model, setup_mcp_client_and_tools

from browser_use.utils import time_execution_sync

logger = logging.getLogger(__name__)

Context = TypeVar('Context')


class CustomController(Controller):
    def __init__(self, exclude_actions: list[str] = [],
                 output_model: Optional[Type[BaseModel]] = None,
                 ask_assistant_callback: Optional[Union[Callable[[str, BrowserContext], Dict[str, Any]], Callable[
                     [str, BrowserContext], Awaitable[Dict[str, Any]]]]] = None,
                 ):
        super().__init__(exclude_actions=exclude_actions, output_model=output_model)
        self._register_custom_actions()
        self._tighten_navigation_descriptions()
        self.ask_assistant_callback = ask_assistant_callback
        self.mcp_client = None
        self.mcp_server_config = None

    def _tighten_navigation_descriptions(self):
        """方案 B：收紧导航类动作描述，引导模型点击页面元素而非拼接 URL（避免 SPA 404）。"""
        nav_desc = (
            "仅在需要【打开一个与当前页面不同域名的新网站】时使用，例如任务一开始打开目标站点。"
            "一旦已经进入目标网站，后续所有页面内导航（进入详情页、切换栏目等）都【必须】通过 "
            "click_element(index=...) 点击页面上的可见元素完成；禁止用本动作跳转到猜测或拼接出的同域地址，"
            "否则会跳到错误页面。参数 url 为目标网址。"
        )
        for name in ('go_to_url', 'open_tab'):
            action = self.registry.registry.actions.get(name)
            if action is not None:
                action.description = nav_desc

    def _register_custom_actions(self):
        """Register all custom browser actions"""

        @self.registry.action(
            "When executing tasks, prioritize autonomous completion. However, if you encounter a definitive blocker "
            "that prevents you from proceeding independently – such as needing credentials you don't possess, "
            "requiring subjective human judgment, needing a physical action performed, encountering complex CAPTCHAs, "
            "or facing limitations in your capabilities – you must request human assistance."
        )
        async def ask_for_assistant(query: str, browser: BrowserContext):
            if self.ask_assistant_callback:
                if inspect.iscoroutinefunction(self.ask_assistant_callback):
                    user_response = await self.ask_assistant_callback(query, browser)
                else:
                    user_response = self.ask_assistant_callback(query, browser)
                # 兼容回调返回字符串或 {"response": ...} 两种情况
                if isinstance(user_response, dict):
                    response_text = user_response.get("response", "")
                else:
                    response_text = str(user_response)
                msg = f"AI ask: {query}. User response: {response_text}"
                logger.info(msg)
                return ActionResult(extracted_content=msg, include_in_memory=True)
            else:
                return ActionResult(extracted_content="Human cannot help you. Please try another way.",
                                    include_in_memory=True)

        @self.registry.action(
            'Upload file to interactive element with file path ',
        )
        async def upload_file(index: int, path: str, browser: BrowserContext, available_file_paths: Optional[list[str]] = None):
            # 未配置白名单目录，或路径不在白名单内：拒绝（防止路径遍历）
            if not available_file_paths:
                return ActionResult(error='No file upload paths are whitelisted by the server')
            abs_path = os.path.realpath(path)
            if not any(abs_path.startswith(os.path.realpath(p)) for p in available_file_paths):
                return ActionResult(error=f'File path {path} is not within an allowed directory')

            if not os.path.exists(path):
                return ActionResult(error=f'File {path} does not exist')

            dom_el = await browser.get_dom_element_by_index(index)

            file_upload_dom_el = dom_el.get_file_upload_element()

            if file_upload_dom_el is None:
                msg = f'No file upload element found at index {index}'
                logger.info(msg)
                return ActionResult(error=msg)

            file_upload_el = await browser.get_locate_element(file_upload_dom_el)

            if file_upload_el is None:
                msg = f'No file upload element found at index {index}'
                logger.info(msg)
                return ActionResult(error=msg)

            try:
                await file_upload_el.set_input_files(path)
                msg = f'Successfully uploaded file to index {index}'
                logger.info(msg)
                return ActionResult(extracted_content=msg, include_in_memory=True)
            except Exception as e:
                msg = f'Failed to upload file to index {index}: {str(e)}'
                logger.info(msg)
                return ActionResult(error=msg)

        @self.registry.action(
            "Click a visible element by matching the text shown on screen. "
            "Use this whenever the target element (e.g. a list row / card / bottom-bar button in a JavaScript SPA "
            "such as ld.dfham.com) is clearly visible but has NO interactive index assigned — browser-use cannot "
            "detect it as a button/link because its click handler is attached via JS (Vue/React @click), "
            "not via an <a>/<button> tag or role. This action finds the element whose visible text matches the given "
            "string and clicks it; the click bubbles up to the framework's JS click handler. "
            "It first tries an EXACT text match (so '申购' will NOT accidentally match '开放申购'), and only falls back "
            "to a substring match if no exact match exists. If the Playwright click fails (e.g. element covered or "
            "event listener lives on an ancestor), it falls back to a JavaScript click on the exact, visible, deepest "
            "matching element. Provide a unique substring such as the fund name, fund code (e.g. '018511'), or button "
            "text (e.g. '申购')."
        )
        async def click_element_by_text(text: str, browser: BrowserContext):
            page = await browser.get_current_page()

            def _norm(s: str) -> str:
                return (s or '').replace('\n', ' ').replace('\t', ' ').strip()

            async def _visible_matches(locator):
                out = []
                try:
                    n = await locator.count()
                except Exception:
                    return out
                for i in range(n):
                    el = locator.nth(i)
                    try:
                        if await el.is_visible():
                            out.append(el)
                    except Exception:
                        pass
                return out

            async def _click_candidates(cands):
                # 在 contains 模式下，优先点击「文字最短（最具体）」的候选，避免点到
                # 「开放申购」这类包含目标文字但非按钮的元素。
                if not cands:
                    return False
                if len(cands) > 1:
                    scored = []
                    for el in cands:
                        try:
                            t = _norm(await el.inner_text())
                        except Exception:
                            t = text
                        scored.append((len(t), el))
                    scored.sort(key=lambda x: x[0])
                    target = scored[0][1]
                else:
                    target = cands[0]
                try:
                    await target.scroll_into_view_if_needed(timeout=5000)
                    await target.click(timeout=8000)
                    return True
                except Exception:
                    try:
                        await target.click(timeout=8000, force=True)
                        return True
                    except Exception as e:
                        logger.warning(f"Playwright click on text '{text}' failed: {e}")
                        return False

            # 策略 1：精确匹配（可见）
            if await _click_candidates(await _visible_matches(page.get_by_text(text, exact=True))):
                msg = f"Clicked element with exact text: {text}"
                logger.info(msg)
                return ActionResult(extracted_content=msg, include_in_memory=True)

            # 策略 1b：子串匹配（可见，取最具体）
            if await _click_candidates(await _visible_matches(page.get_by_text(text, exact=False))):
                msg = f"Clicked element containing text: {text}"
                logger.info(msg)
                return ActionResult(extracted_content=msg, include_in_memory=True)

            # 策略 2：JS 兜底 —— 精确 + 可见 + 最深层
            try:
                result = await page.evaluate(
                    """(text) => {
                        const norm = s => (s || '').replace(/\\s+/g, ' ').trim();
                        const target = norm(text);
                        const candidates = [];
                        const all = document.querySelectorAll('*');
                        for (const el of all) {
                            const t = norm(el.textContent);
                            if (t === target || (t.includes(target) && t.length <= target.length + 6)) {
                                const r = el.getBoundingClientRect();
                                const cs = getComputedStyle(el);
                                const visible = r.width > 0 && r.height > 0 &&
                                    cs.visibility !== 'hidden' && cs.display !== 'none';
                                if (!visible) continue;
                                // 跳过「自身文字精确匹配、但有后代也精确匹配」的包裹元素，找最深层叶子
                                const hasExactChild = Array.from(el.querySelectorAll('*'))
                                    .some(c => norm(c.textContent) === t);
                                if (t === target && hasExactChild) continue;
                                candidates.push({ el, exact: t === target, area: r.width * r.height });
                            }
                        }
                        if (candidates.length === 0) return 'not_found';
                        candidates.sort((a, b) => (a.exact === b.exact ? a.area - b.area : (a.exact ? -1 : 1)));
                        const el = candidates[0].el;
                        el.click();
                        const cls = (typeof el.className === 'string') ? el.className : '';
                        return 'clicked:' + el.tagName.toLowerCase() + '.' + cls;
                    }""",
                    text,
                )
                if result == 'not_found':
                    raise RuntimeError(f"No visible element contains text '{text}'")
                msg = f"Clicked element containing text via JS fallback ({result}): {text}"
                logger.info(msg)
                return ActionResult(extracted_content=msg, include_in_memory=True)
            except Exception as e2:
                msg = f"Could not click element with text '{text}': {e2}"
                logger.warning(msg)
                return ActionResult(error=msg, include_in_memory=True)

        @self.registry.action(
            "Click an element located by an XPath expression. Use when click_element_by_text is ambiguous "
            "(multiple matches) or when you can derive the exact XPath from the page structure. "
            "If the Playwright click fails, falls back to a JavaScript click on the first matched element."
        )
        async def click_element_by_xpath(xpath: str, browser: BrowserContext):
            page = await browser.get_current_page()
            try:
                locator = page.locator(f"xpath={xpath}").first
                if await locator.is_visible():
                    await locator.scroll_into_view_if_needed(timeout=5000)
                    await locator.click(timeout=8000)
                else:
                    await locator.click(timeout=8000, force=True)
                msg = f"Clicked element by xpath: {xpath}"
                logger.info(msg)
                return ActionResult(extracted_content=msg, include_in_memory=True)
            except Exception as e:
                logger.warning(f"Direct xpath click failed: {e}, trying JS fallback")
                try:
                    clicked = await page.evaluate(
                        """(xpath) => {
                            const result = document.evaluate(xpath, document, null,
                                XPathResult.FIRST_ORDERED_NODE_TYPE, null);
                            const el = result.singleNodeValue;
                            if (!el) return 'not_found';
                            if (el instanceof HTMLElement || el instanceof SVGElement) {
                                el.click();
                                const cls = (typeof el.className === 'string') ? el.className : '';
                                return el.tagName.toLowerCase() + '.' + cls;
                            }
                            return 'not_clickable';
                        }""",
                        xpath,
                    )
                    if clicked == 'not_found':
                        raise RuntimeError(f"No element matched xpath '{xpath}'")
                    if clicked == 'not_clickable':
                        raise RuntimeError(f"Matched element has no click method for xpath '{xpath}'")
                    msg = f"Clicked element by xpath via JS fallback ({clicked}): {xpath}"
                    logger.info(msg)
                    return ActionResult(extracted_content=msg, include_in_memory=True)
                except Exception as e2:
                    msg = f"Could not click xpath '{xpath}': direct={e}; js_fallback={e2}"
                    logger.warning(msg)
                    return ActionResult(error=msg, include_in_memory=True)

        @self.registry.action(
            'Extract page content to retrieve specific information from the page, e.g. all company names, a specific '
            'description, all information about, links with companies in structured format or simply links. '
            'The single required parameter is "goal" (a natural-language description of what to extract). '
            '"should_strip_link_urls" is OPTIONAL and defaults to false.'
        )
        async def extract_content(goal: str, should_strip_link_urls: bool = False,
                                  browser: BrowserContext = None,
                                  page_extraction_llm: BaseChatModel = None):
            # 覆盖 browser-use 默认实现：把 should_strip_link_urls 设为可选（默认 False），
            # 避免 raw 模式下模型只传 goal 时触发 Pydantic "Field required" 校验失败。
            page = await browser.get_current_page()
            import markdownify

            strip = []
            if should_strip_link_urls:
                strip = ['a', 'img']

            content = markdownify.markdownify(await page.content(), strip=strip)

            # manually append iframe text into the content so it's readable by the LLM
            for iframe in page.frames:
                if iframe.url != page.url and not iframe.url.startswith('data:'):
                    content += f'\n\nIFRAME {iframe.url}:\n'
                    content += markdownify.markdownify(await iframe.content())

            prompt = (
                'Your task is to extract the content of the page. You will be given a page and a goal and you '
                'should extract all relevant information around this goal from the page. If the goal is vague, '
                'summarize the page. Respond in json format. '
                f'Extraction goal: {goal}, Page: {content}'
            )
            try:
                output = await page_extraction_llm.ainvoke(prompt)
                msg = f'📄  Extracted from page\n: {output.content}\n'
                logger.info(msg)
                return ActionResult(extracted_content=msg, include_in_memory=True)
            except Exception as e:
                logger.debug(f'Error extracting content: {e}')
                msg = f'📄  Extracted from page\n: {content}\n'
                logger.info(msg)
                return ActionResult(extracted_content=msg)

    @time_execution_sync('--act')
    async def act(
            self,
            action: ActionModel,
            browser_context: Optional[BrowserContext] = None,
            #
            page_extraction_llm: Optional[BaseChatModel] = None,
            sensitive_data: Optional[Dict[str, str]] = None,
            available_file_paths: Optional[list[str]] = None,
            #
            context: Context | None = None,
    ) -> ActionResult:
        """Execute an action"""

        try:
            for action_name, params in action.model_dump(exclude_unset=True).items():
                if params is not None:
                    # 方案 A：拦截同域 URL 跳转，强制通过点击页面元素导航
                    if action_name in ('go_to_url', 'open_tab'):
                        target_url = (params.get('url') if isinstance(params, dict) else None) or ''
                        allowed, reason = await self._check_navigation(target_url, browser_context)
                        if not allowed:
                            logger.warning(f"[nav-block] blocked {action_name} -> {target_url}: {reason}")
                            return ActionResult(error=reason, include_in_memory=True)
                    if action_name.startswith("mcp"):
                        # this is a mcp tool
                        logger.debug(f"Invoke MCP tool: {action_name}")
                        mcp_tool = self.registry.registry.actions.get(action_name).function
                        result = await mcp_tool.ainvoke(params)
                    else:
                        result = await self.registry.execute_action(
                            action_name,
                            params,
                            browser=browser_context,
                            page_extraction_llm=page_extraction_llm,
                            sensitive_data=sensitive_data,
                            available_file_paths=available_file_paths,
                            context=context,
                        )

                    if isinstance(result, str):
                        return ActionResult(extracted_content=result)
                    elif isinstance(result, ActionResult):
                        return result
                    elif result is None:
                        return ActionResult()
                    else:
                        raise ValueError(f'Invalid action result type: {type(result)} of {result}')
            return ActionResult()
        except Exception as e:
            raise e

    async def _check_navigation(self, target_url: str, browser_context) -> Tuple[bool, str]:
        """
        方案 A 核心规则：
        - 允许【跨域】导航（如从 about:blank 首次打开目标站点 ld.dfham.com）。
        - 禁止【同域】URL 跳转（如已在 ld.dfham.com 上却用 go_to_url 跳到猜测的详情页地址），
          因为浏览器-use 在 SPA 下容易猜错 hash 路由导致 404；这类导航必须改用 click_element 点击元素。
        """
        try:
            if browser_context is None:
                return True, ""
            page = await browser_context.get_current_page()
            current_url = page.url
        except Exception as e:
            logger.debug(f"[nav-block] cannot read current page, allow navigation: {e}")
            return True, ""  # 读不到当前页（初始态）则放行

        target_host = urlparse(target_url).netloc.lower()
        current_host = urlparse(current_url).netloc.lower()
        if not target_host:
            return False, f"目标地址无效或缺少域名：{target_url}"
        if target_host == current_host:
            return False, (
                f"禁止通过 URL 跳转到与当前页面同域的地址（{target_host}）。当前已在 {current_url}。"
                f"请改用 click_element(index=...) 点击页面上的可见元素完成导航，"
                f"例如点击搜索结果中的基金链接进入详情页，不要拼接或猜测 URL。"
            )
        return True, ""

    async def setup_mcp_client(self, mcp_server_config: Optional[Dict[str, Any]] = None):
        self.mcp_server_config = mcp_server_config
        if self.mcp_server_config:
            self.mcp_client = await setup_mcp_client_and_tools(self.mcp_server_config)
            self.register_mcp_tools()

    def register_mcp_tools(self):
        """
        Register the MCP tools used by this controller.
        """
        if self.mcp_client:
            for server_name in self.mcp_client.server_name_to_tools:
                for tool in self.mcp_client.server_name_to_tools[server_name]:
                    tool_name = f"mcp.{server_name}.{tool.name}"
                    self.registry.registry.actions[tool_name] = RegisteredAction(
                        name=tool_name,
                        description=tool.description,
                        function=tool,
                        param_model=create_tool_param_model(tool),
                    )
                    logger.info(f"Add mcp tool: {tool_name}")
                logger.debug(
                    f"Registered {len(self.mcp_client.server_name_to_tools[server_name])} mcp tools for {server_name}")
        else:
            logger.warning(f"MCP client not started.")

    async def close_mcp_client(self):
        if self.mcp_client:
            await self.mcp_client.__aexit__(None, None, None)
