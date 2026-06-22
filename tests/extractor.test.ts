// tests/extractor.test.ts
// P4 (2026-06-12): 解析 LLM 输出

import { describe, it, expect } from "vitest";
import { parseExtractionResult } from "../src/extractor.js";

describe("parseExtractionResult", () => {
    it("裸 JSON 解析", () => {
        const raw = JSON.stringify({
            entities: [{ type: "Color", canonical_name: "天蓝色", confidence: 0.9 }],
            relations: [{ from: "default", from_type: "User", relation: "likes", to: "Color:天蓝色", to_type: "Color", confidence: 0.9 }],
            invalidates: [],
        });
        const r = parseExtractionResult(raw);
        expect(r.entities).toHaveLength(1);
        expect(r.entities[0].canonical_name).toBe("天蓝色");
        expect(r.relations).toHaveLength(1);
        expect(r.relations[0].to).toBe("Color:天蓝色");
    });

    it("markdown 包裹的 JSON", () => {
        const raw = "```json\n" + JSON.stringify({
            entities: [{ type: "Color", canonical_name: "天蓝色", confidence: 0.9 }],
            relations: [],
            invalidates: [],
        }) + "\n```";
        const r = parseExtractionResult(raw);
        expect(r.entities).toHaveLength(1);
    });

    it("多余文字 + 嵌入 JSON", () => {
        const raw = "好的, 我提取的事实如下: " + JSON.stringify({
            entities: [],
            relations: [],
            invalidates: [],
        }) + " 完毕。";
        const r = parseExtractionResult(raw);
        expect(r.entities).toHaveLength(0);
    });

    it("无 JSON 抛错", () => {
        expect(() => parseExtractionResult("我提取不到任何事实")).toThrow(/无 JSON/);
    });

    it("非法 JSON 抛错", () => {
        expect(() => parseExtractionResult("{entities: not json}")).toThrow(/JSON.parse 失败/);
    });

    it("过滤 L1.8 禁止内容", () => {
        const raw = JSON.stringify({
            entities: [{ type: "Color", canonical_name: "/Users/secret", confidence: 0.9 }],
            relations: [{ from: "default", from_type: "User", relation: "likes", to: "/etc/passwd", to_type: "Color", confidence: 0.9 }],
            invalidates: [],
        });
        const r = parseExtractionResult(raw);
        expect(r.entities).toHaveLength(0);  // canonical_name 是绝对路径, 被过滤
        expect(r.relations).toHaveLength(0);
    });

    it("过滤低 confidence 实体", () => {
        const raw = JSON.stringify({
            entities: [
                { type: "Color", canonical_name: "模糊色", confidence: 0.3 },
                { type: "Color", canonical_name: "明确色", confidence: 0.8 },
            ],
            relations: [],
            invalidates: [],
        });
        const r = parseExtractionResult(raw);
        // isValidEntity 不过滤 confidence, 但 upsertGraph 的 write 阶段会过滤 < 0.5
        // parseExtractionResult 只做 schema 校验, confidence 范围 [0,1]
        expect(r.entities).toHaveLength(2);
    });
});
