// src/extractor.ts
// P4 (2026-06-12): 实体/关系抽取
// 严格 JSON 输出, 容忍 markdown 包裹, 解析失败抛错
// 不调 LLM (业务层通过 MemoryExtractionProvider 注入)

import type {
    ExtractedEntity,
    ExtractedRelation,
    ExtractedInvalidate,
    GraphExtractionResult,
    MemoryExtractionProvider,
    EntityType,
} from "./types.js";
import { containsForbiddenContent } from "./safety.js";

const VALID_RELATIONS = new Set([
    "likes", "dislikes", "name", "uses", "project", "habit", "active_at",
]);

const VALID_ENTITY_TYPES = new Set<EntityType>([
    "User", "Color", "Project", "Technology", "Skill",
    "Food", "Hobby", "City", "String", "Other",
]);

export const EXTRACT_SYSTEM_PROMPT = `你是白泽记忆系统的实体关系抽取器。从对话中识别用户层面事实。

**严格 JSON 输出格式** (无任何多余文字):
{
  "entities": [
    { "type": "User|Color|Project|Technology|Skill|Food|Hobby|City|String", "canonical_name": "天蓝色", "aliases": [], "attributes": {}, "confidence": 0.0~1.0 }
  ],
  "relations": [
    { "from": "default", "from_type": "User", "relation": "likes|dislikes|name|uses|project|habit|active_at", "to": "Color:天蓝色", "to_type": "Color", "confidence": 0.0~1.0 }
  ],
  "invalidates": [
    { "target": "Color:天蓝色", "reason": "改主意" }
  ]
}

**规则**:
1. 只抽取"用户层面事实", 跳过寒暄/代码讨论/工具调用
2. 出现"改主意"/"更正"/"以前说错了"/"现在不喜欢 X 了" → 输出 invalidates
3. confidence 0.0~1.0, 模糊时降到 0.5 以下
4. canonical_name 用中文, 简洁, 不超过 8 字
5. **L1.9 归一化 (重要)**: 写入前先把实体名归一化到最常见形式。
   - 中文双字 typo: "天兰色" → canonical_name="天蓝色", aliases=["天兰色"]
   - 英文别名: "sky blue" → canonical_name="天蓝色", aliases=["sky blue","Sky Blue"]
   - 项目缩写: "baize" → canonical_name="白泽", aliases=["baize","白泽"]
   - 拼音错误: "bai ze" → canonical_name="白泽", aliases=["bai ze"]
   - canonical_name 是**规范名**, aliases 是**所有变体**(含 typo / 同义词 / 缩写)
6. aliases 必含**所有**写法变体 (typo, 拼音, 英文), 数组可空但 canonical_name 必填
7. attributes 只允许 hex / category / version / lang / framework / 数值, **禁止存绝对路径/用户名/凭据**
8. relation type 白名单: likes / dislikes / name / uses / project / habit / active_at, 不在表内的不输出
9. 没有可抽取的事实时, 返回: { "entities": [], "relations": [], "invalidates": [] }
10. **重要**: 只输出 JSON, 不输出 markdown 代码块, 不输出解释`;

/**
 * 解析 LLM 输出为结构化数据, 失败抛错
 * 防御性: 容忍 LLM 输出包含 markdown 代码块, 多余文字等
 */
export function parseExtractionResult(raw: string): GraphExtractionResult {
    let text = raw.trim();
    if (text.startsWith("```")) {
        text = text.replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/i, "").trim();
    }
    const first = text.indexOf("{");
    const last = text.lastIndexOf("}");
    if (first < 0 || last < 0 || last <= first) {
        throw new Error("LLM 输出无 JSON 对象");
    }
    text = text.slice(first, last + 1);

    let parsed: any;
    try { parsed = JSON.parse(text); }
    catch (e: any) {
        throw new Error(`JSON.parse 失败: ${e.message} | text: ${text.slice(0, 200)}`);
    }

    return {
        entities: Array.isArray(parsed.entities) ? parsed.entities.filter(isValidEntity) : [],
        relations: Array.isArray(parsed.relations) ? parsed.relations.filter(isValidRelation) : [],
        invalidates: Array.isArray(parsed.invalidates) ? parsed.invalidates.filter(isValidInvalidate) : [],
    };
}

function isValidEntity(e: any): e is ExtractedEntity {
    return !!e
        && typeof e.type === "string"
        && VALID_ENTITY_TYPES.has(e.type as EntityType)
        && typeof e.canonical_name === "string"
        && e.canonical_name.length > 0
        && e.canonical_name.length <= 8
        && typeof e.confidence === "number"
        && e.confidence >= 0
        && e.confidence <= 1
        && !containsForbiddenContent(e.canonical_name);
}

function isValidRelation(r: any): r is ExtractedRelation {
    return !!r
        && VALID_RELATIONS.has(r.relation)
        && typeof r.from === "string" && typeof r.to === "string"
        && typeof r.confidence === "number"
        && r.confidence >= 0 && r.confidence <= 1
        && !containsForbiddenContent(r.to);
}

function isValidInvalidate(i: any): i is ExtractedInvalidate {
    return !!i && typeof i.target === "string" && !containsForbiddenContent(i.target);
}

/**
 * 调 provider 抽取, 失败 throw
 * 包内不调 LLM, 完全交给业务层注入
 */
export async function extract(
    userMsg: string,
    assistantMsg: string,
    provider: MemoryExtractionProvider,
): Promise<GraphExtractionResult> {
    const text = await provider.extract(userMsg, assistantMsg);
    return parseExtractionResult(text);
}
