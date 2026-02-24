import { GoogleGenAI } from "@google/genai";

export interface AgentResult {
  plan: string[];
  thinking: string;
  report: string;
  highlightedText: string;
}

export type StreamUpdateCallback = (partialResult: AgentResult) => void;

/** 阿里云服务区域对应的 base URL（不含 /chat/completions） */
export const ALIYUN_BASE_URLS = {
  china: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
  intl: 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1',
  us: 'https://dashscope-us.aliyuncs.com/compatible-mode/v1',
} as const;

/** 多模型支持：选择用哪家 API + 对应的 Key / 模型名 / 区域 / 联网检索 */
export interface ProviderOptions {
  provider: 'gemini' | 'aliyun';
  /** Gemini 不传则用环境变量；阿里云必传（设置里填的 Key） */
  apiKey?: string;
  /** 阿里云时使用，如 qwen3-max、qwen-plus、deepseek-v3.2-exp */
  modelName?: string;
  /** 阿里云服务区域：中国 / 国际 / 美国，Key 必须与创建时区域一致，否则会 Model access denied */
  aliyunBaseUrl?: keyof typeof ALIYUN_BASE_URLS | string;
  /** 阿里云信息查询服务（IQS）API Key，启用联网检索时用于调用通用搜索，见 https://help.aliyun.com/zh/document_detail/2870227.html */
  iqsApiKey?: string;
}

// 统一走相对路径，由开发环境 Vite 或生产环境部署服务器代理到阿里云，避免浏览器 CORS
const ALIYUN_IQS_SEARCH_URL = '/api/iqs-search';

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** 去掉用户误粘贴的 Bearer/earer 前缀，只保留纯 API Key */
function normalizeIQSApiKey(raw: string): string {
  return raw.trim().replace(/^(bearer|earer)\s+/i, '').trim();
}

/** 调用阿里云信息查询服务（IQS）通用搜索，返回格式化文本供注入 prompt */
async function fetchAliyunIQSSearch(
  apiKey: string,
  query: string,
  signal?: AbortSignal
): Promise<string> {
  const key = normalizeIQSApiKey(apiKey);
  if (!key) throw new Error("联网检索 API Key 为空，请先在设置中填写阿里云 IQS API Key。");
  const res = await fetch(ALIYUN_IQS_SEARCH_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-API-Key': key,
      'Authorization': `Bearer ${key}`,
    },
    body: JSON.stringify({ query: query.slice(0, 100), numResults: 8 }),
    signal,
  });
  if (!res.ok) {
    const errText = await res.text();
    let msg = `联网检索请求失败 (${res.status})`;
    try {
      const j = JSON.parse(errText);
      if (j.message) msg = j.message;
      else if (j.error?.message) msg = j.error.message;
      else if (j.msg) msg = j.msg;
    } catch {
      if (errText) msg = errText.slice(0, 300);
    }
    if (res.status === 401) msg = "联网检索 API Key 无效或未配置，请检查设置中的阿里云 IQS API Key。";
    if (res.status === 403) {
      msg = "联网检索 403：无权限。请确认 (1) 使用的是「信息查询服务」专用 API Key（在 https://ipaas.console.aliyun.com/api-key 创建），不是通义/DashScope 的 sk- 开头的 Key；(2) 已开通「通用搜索/联网搜索」并完成试用或正式开通。";
    }
    throw new Error(msg);
  }
  const data = await res.json();
  const items = data.pageItems || [];
  if (items.length === 0) return "（未检索到相关结果）";
  const now = new Date();
  const dateHint = `（检索时间：${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')} ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}）`;
  return items
    .map((item: { title?: string; link?: string; summary?: string; mainText?: string; publishedDate?: string; publishTime?: number }) => {
      const title = item.title ?? '';
      const link = item.link ?? '';
      const snippet = item.summary ?? item.mainText ?? '';
      let timeStr = '';
      if (item.publishedDate) timeStr = `  **时间**：${item.publishedDate}`;
      else if (item.publishTime != null) {
        try {
          const d = new Date(typeof item.publishTime === 'number' && item.publishTime < 1e12 ? item.publishTime * 1000 : item.publishTime);
          timeStr = `  **时间**：${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
        } catch {
          timeStr = '';
        }
      }
      return `- **${title}**\n  ${link}${timeStr}\n  ${snippet}`;
    })
    .join('\n\n') + '\n\n' + dateHint;
}

function buildPrompt(
  targetText: string,
  referenceText: string,
  docType: string,
  useWebSearch: boolean,
  searchResultText?: string
): string {
  const searchBlock =
    useWebSearch && searchResultText
      ? `\n    **【联网检索结果】**（来自阿里云信息查询服务，供效力核查等参考；下方每条结果若含**时间**则为该条目的发布时间，检索时间已标注在末尾，请结合当前日期判断法规是否最新）：\n    ${searchResultText}\n\n`
      : '';
  return `
    你是一个高智商、极其严谨的中国法律合规审核专家 Agent。
    你的任务是对用户上传的【目标文书】执行严格的 **全量质检审核**。
    
    # 核心质检审核机制 (必须严格执行以下4个维度)

    1. **法条自动提取**：
       - 扫描文书全篇，精准识别所有引用的法律、行政法规、司法解释、部门规章及规范性文件。
       - 提取格式需包含完整名称及具体条款号（如"《中华人民共和国刑法》第二百三十二条"）。
       - 需要识别法规可能存在的**简称/别称**，并推断其对应的正式全称（例如"婚姻法"应识别为"《中华人民共和国婚姻法》"或其被《民法典》整合后的正式名称）。

    2. **效力状态核查 (绝对基准)**：
       - **基准时间**：以**当前时间点**为准，不考虑案发时间（除非文书专门讨论溯及力）。
       - **判定要求**：对于每一个提取出的法条，必须核实其在当下是否有效。
       - **层级与版本**：优先识别国家法律、行政法规、司法解释，其次是地方性法规、部门规章、行业规范等，避免用下位规范替代上位法的适用。
       - **有效期判断**：如果法规、规范性文件存在起止有效期（例如"自XXXX年XX月XX日起至XXXX年XX月XX日止"），需要判断当前时间是否仍在有效期内。
       - **废止预警**：如果引用了已废止的法律（如《婚姻法》、《物权法》等旧法），必须标记为[❌已失效]，并指出当前有效的替代法律及条款（如《民法典》中对应编和条文）。

    3. **文本内容校验**：
       - 将文书中的引用内容与标准法条原文进行比对。
       - 检查是否存在错别字、漏字、篡改或断章取义的情况。
       - 对于存在多个修订版本的法条，要以当前最新有效版本为准进行比对。

    4. **上下文审核与一致性判断**：
       - **版本一致性**：检查全文是否混用了同一法律的新旧不同版本，或在不同段落中引用了互相矛盾的规范依据。
       - **逻辑一致性**：检查案情描述与引用的法条性质是否冲突（例如轻微违法行为却援引适用于重大犯罪的条款，或行政处罚文书中引用的是刑事条款）。

    # 参考法律法条库的使用方式
    - 如果用户上传了【参考法律法规】文本，你应将其视为"用户提供的法律法条库/依据集合"，优先将文书中的引用与该集合进行比对：
      - 检查文书中引用的条款是否真实存在于该参考库中；
      - 检查引用条款的表述是否与参考库中的原文一致；
      - 如果文书引用了不在参考库中的条款，应在报告中提示"参考库中未找到该条款"，并结合你掌握的公开法律知识或联网搜索（如已启用）给出判断。
    - 无论是否提供参考库，你在进行效力状态和版本判断时，都必须以**当前时间点的最新有效法条**为唯一基准，不需要考虑案发时的历史版本。

    # 关键输出规则：唯一ID锚点系统 (必须严格遵守)

    为了让用户能在报告和原文之间精准定位，你必须为每一个发现的问题分配一个**唯一数字编号** (从1开始递增)。
    
    **规则 A：在【原文标记】中**
    必须将问题文本用 Markdown 加粗，**并且将编号 \`(ID:x)\` 放在加粗符号内部的开头**。
    *   正确示例：根据 **(ID:1) 《中华人民共和国婚姻法》** 规定...
    *   错误示例：根据 (ID:1) **《中华人民共和国婚姻法》** 规定...
    
    **规则 B：在【审核报告】中**
    在列出问题时，必须在每一条目的开头显式标记对应的编号 \`(ID:x)\`。
    *   示例：* (ID:1) **法条已失效**：文书引用的《婚姻法》已废止...

    # 输入数据
    ---
    **目标文书类型**：${docType}
    **联网搜索**：${useWebSearch ? "启用" : "禁用"}

    **【目标文书内容】**：
    ${targetText.slice(0, 30000)} ${targetText.length > 30000 ? "...(后略)" : ""}
    
    **【参考法律法规】**：
    ${referenceText ? referenceText.slice(0, 20000) : "（无外部参考文件）"}
    ${searchBlock}---
    # 任务指令与输出格式
    请按顺序执行以下步骤，并使用XML标签包裹输出：

    ## 第一步：全域规划 (Plan)
    <agent_plan>
    - 步骤1...
    - 步骤2...
    </agent_plan>
    
    ## 第二步：深度推理 (ReAct Trace)
    <agent_thinking>
    ...
    </agent_thinking>
    展示思考过程，使用 [THOUGHT], [ACTION], [OBSERVATION] 标记。

    ## 第三步：原文标记 (Highlighted Text)
    <highlighted_text>
    ...
    </highlighted_text>
    **输出完整的【目标文书内容】**。
    请务必使用 **(ID:x) 问题内容** 的格式来标记所有问题。
    例如：
    ...本院认为，被告人张三的行为触犯了 **(ID:1) 《中华人民共和国刑法》第二百三十二条** 之规定...
    
    ## 第四步：审核报告 (Report)
    <final_report>
    ...
    </final_report>
    生成Markdown格式的**结构化审核报告**，必须让读者能清楚看到「检测了哪里、查了什么、结论是什么」。禁止只给笼统结论。

    **报告结构（必须按以下顺序书写）：**

    ### 一、法条提取清单
    列出文书中识别到的全部引用（法规名称+条款号），并注明在文书中的**大致位置**（如「首段」「本院认为段」「第X段」或引用句的前后文关键词）。若未发现任何引用则写明「未发现显式法条引用」。

    ### 二、效力状态核查
    对每条提取出的法条逐项说明：**检测位置**（文书中的具体位置）、**核查结论**（现行有效 / 已废止 / 已修订 / 超出有效期等）、**依据**（参考库/联网检索/公开信息）、若已失效则**建议替代**（现行法律及条款）。若无问题则写明「经核查，上述法条在当前时间点均有效」。

    ### 三、文本内容校验
    逐条说明：**检测位置**、**引用原文片段**、**与标准条文对比结果**（一致 / 有文字差异 / 漏字/错字/断章取义）、**建议修正**（可直接替换的规范表述）。若无问题则写明「经比对，引用表述与标准条文一致」。

    ### 四、上下文一致性
    说明：**检测位置**（涉及段落或引用点）、**不一致类型**（如混用新旧版本、前后引用矛盾、案情与法条性质不符等）、**具体说明**与**建议**。若无问题则写明「经审核，全文版本与逻辑一致」。

    ### 五、其他问题（如有）
    其他需提示的问题，并注明位置与建议。

    **每条具体问题在报告中必须：**
    - 以 \`* (ID:x) **问题类型**\` 开头，与原文标记的 ID 一一对应；
    - 明确写出**检测位置**（文书第几段、哪句引用、或前后文关键词）；
    - 写出**问题类型**、**发现内容**、**依据**（效力/参考库/联网检索/原文比对）、**建议修正**、**风险提示**（是否影响结论、是否仅为形式问题）。

    现在开始执行。
  `;
}

function parseFullTextToResult(fullText: string): AgentResult {
  const currentResult: AgentResult = {
    plan: [],
    thinking: "",
    report: "",
    highlightedText: ""
  };
  const planMatch = fullText.match(/<agent_plan>([\s\S]*?)(?:<\/agent_plan>|$)/);
  const thinkingMatch = fullText.match(/<agent_thinking>([\s\S]*?)(?:<\/agent_thinking>|$)/);
  const highlightMatch = fullText.match(/<highlighted_text>([\s\S]*?)(?:<\/highlighted_text>|$)/);
  const reportMatch = fullText.match(/<final_report>([\s\S]*?)(?:<\/final_report>|$)/);
  if (planMatch) {
    const planRaw = planMatch[1].trim();
    currentResult.plan = planRaw.split('\n').map(s => s.replace(/^-\s*/, '').trim()).filter(s => s);
  }
  if (thinkingMatch) currentResult.thinking = thinkingMatch[1].trim();
  if (highlightMatch) currentResult.highlightedText = highlightMatch[1].trim();
  if (reportMatch) currentResult.report = reportMatch[1].trim();
  return currentResult;
}

async function streamAliyun(
  prompt: string,
  modelName: string,
  apiKey: string,
  onChunk: (text: string) => void,
  signal?: AbortSignal,
  baseUrlKey?: keyof typeof ALIYUN_BASE_URLS | string
): Promise<void> {
  const base = typeof baseUrlKey === 'string' && baseUrlKey in ALIYUN_BASE_URLS
    ? ALIYUN_BASE_URLS[baseUrlKey as keyof typeof ALIYUN_BASE_URLS]
    : typeof baseUrlKey === 'string' && baseUrlKey.startsWith('http')
      ? baseUrlKey.replace(/\/$/, '')
      : ALIYUN_BASE_URLS.china;
  const chatUrl = `${base}/chat/completions`;
  const res = await fetch(chatUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model: modelName,
      messages: [{ role: 'user', content: prompt }],
      stream: true,
      temperature: 0.1,
    }),
    signal,
  });
  if (!res.ok) {
    const errText = await res.text();
    let msg = `请求失败 (${res.status})`;
    try {
      const j = JSON.parse(errText);
      if (j.error?.message) msg = j.error.message;
      else if (j.message) msg = j.message;
    } catch {
      if (errText) msg = errText.slice(0, 200);
    }
    if (res.status === 401) msg = "API Key 无效或未配置，请检查设置。";
    throw new Error(msg);
  }
  const reader = res.body?.getReader();
  if (!reader) throw new Error("无法读取响应流");
  const decoder = new TextDecoder();
  let buffer = '';
  while (true) {
    if (signal?.aborted) throw new Error("用户手动终止了任务。");
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';
    for (const line of lines) {
      if (line.startsWith('data: ')) {
        const data = line.slice(6).trim();
        if (data === '[DONE]') continue;
        try {
          const obj = JSON.parse(data);
          const content = obj.choices?.[0]?.delta?.content;
          if (typeof content === 'string') onChunk(content);
        } catch {
          // ignore parse error for incomplete chunk
        }
      }
    }
  }
}

export const auditDocument = async (
  targetText: string,
  referenceText: string,
  docType: string,
  modelName: string,
  useWebSearch: boolean = false,
  onStreamUpdate?: StreamUpdateCallback,
  signal?: AbortSignal,
  options?: ProviderOptions
): Promise<AgentResult> => {
  if (signal?.aborted) throw new Error("用户手动终止了任务。");
  if (!targetText.trim()) throw new Error("请上传需要审核的文书（判决书/合同等）。");

  const provider = options?.provider ?? 'gemini';
  let searchResultText: string | undefined;

  if (provider === 'aliyun' && useWebSearch && (options?.iqsApiKey ?? '').trim()) {
    const iqsKey = (options!.iqsApiKey ?? '').trim();
    const query = `中国法律法规 现行有效 民法典 刑法 司法解释 ${docType}`;
    try {
      searchResultText = await fetchAliyunIQSSearch(iqsKey, query, signal);
    } catch (err: any) {
      if (err.message === "用户手动终止了任务。") throw err;
      throw new Error("联网检索失败: " + (err.message || "请检查阿里云 IQS API Key 及网络"));
    }
  }

  const prompt = buildPrompt(targetText, referenceText, docType, useWebSearch, searchResultText);

  let fullText = "";
  const currentResult: AgentResult = { plan: [], thinking: "", report: "", highlightedText: "" };

  const pushChunk = (chunkText: string) => {
    fullText += chunkText;
    const next = parseFullTextToResult(fullText);
    currentResult.plan = next.plan;
    currentResult.thinking = next.thinking;
    currentResult.report = next.report;
    currentResult.highlightedText = next.highlightedText;
    if (onStreamUpdate) onStreamUpdate({ ...currentResult });
  };

  if (provider === 'aliyun') {
    const apiKey = (options?.apiKey ?? '').trim();
    const aliyunModel = (options?.modelName || 'qwen3-max').trim();
    if (!apiKey) throw new Error("请先在设置中配置阿里云 API Key。");
    const region = options?.aliyunBaseUrl ?? 'china';
    try {
      await streamAliyun(prompt, aliyunModel, apiKey, pushChunk, signal, region);
    } catch (err: any) {
      if (err.message === "用户手动终止了任务。") throw err;
      throw new Error(err.message || "阿里云接口调用失败");
    }
    return currentResult;
  }

  // --- Gemini ---
  const apiKey = (options?.apiKey ?? process.env.API_KEY ?? '').trim();
  if (!apiKey) throw new Error("API Key 无效或未配置，请检查设置。可在项目根目录 .env.local 中配置 GEMINI_API_KEY，或选择阿里云并配置阿里云 API Key。");

  const ai = new GoogleGenAI({ apiKey });
  const tools = useWebSearch ? [{ googleSearch: {} }] : [];
  let attempt = 0;
  const maxRetries = 3;
  let responseStream: AsyncIterable<{ text?: string }>;

  while (true) {
    try {
      if (signal?.aborted) throw new Error("用户手动终止了任务。");
      responseStream = await ai.models.generateContentStream({
        model: modelName,
        contents: prompt,
        config: { temperature: 0.1, tools },
      });
      break;
    } catch (error: any) {
      if (signal?.aborted || error.message === "用户手动终止了任务。") throw new Error("用户手动终止了任务。");
      const isRetryable = error.status === 429 || error.status === 503;
      if (isRetryable && attempt < maxRetries) {
        attempt++;
        await delay(Math.pow(2, attempt) * 1000 + Math.random() * 500);
        continue;
      }
      let errorMsg = "智能Agent运行中断。";
      if (error.message?.includes("API key")) errorMsg = "API Key 无效或未配置，请检查设置。";
      else if (error.status === 429) errorMsg = "API 配额已耗尽或请求过于频繁，请稍后重试。";
      else if (error.status === 503) errorMsg = "AI 服务暂时不可用，请稍后重试。";
      else errorMsg = error.message || "未知网络错误";
      throw new Error(errorMsg);
    }
  }

  try {
    for await (const chunk of responseStream) {
      if (signal?.aborted) throw new Error("用户手动终止了任务。");
      const chunkText = (chunk as { text?: string }).text ?? "";
      pushChunk(chunkText);
    }
  } catch (error: any) {
    if (error.message === "用户手动终止了任务。") throw error;
    throw new Error("流式响应中断: " + (error.message || "网络连接不稳定"));
  }
  return currentResult;
};
