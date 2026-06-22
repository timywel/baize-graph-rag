// tests/upsert.test.ts
// P4 (2026-06-12): 写盘 + 实体合并 + soft delete

import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, rmSync, existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { upsertGraph } from "../src/upsert.js";
import { loadEntities, loadRelations, saveEntities } from "../src/store.js";
import type { GraphExtractionResult } from "../src/types.js";

let tmpDir: string;
let originalHome: string;

beforeEach(() => {
    originalHome = process.env.HOME || "";
    tmpDir = mkdtempSync(join(tmpdir(), "graph-rag-test-"));
    process.env.HOME = tmpDir;
});

afterEach(() => {
    if (existsSync(tmpDir)) rmSync(tmpDir, { recursive: true, force: true });
    process.env.HOME = originalHome;
});

describe("upsertGraph", () => {
    it("首次写入: 创建 entity + relation", async () => {
        const extraction: GraphExtractionResult = {
            entities: [{ type: "Color", canonical_name: "天蓝色", confidence: 0.9 }],
            relations: [{
                from: "default", from_type: "User",
                relation: "likes", to: "天蓝色", to_type: "Color",
                confidence: 0.9,
            }],
            invalidates: [],
        };
        const r = await upsertGraph(extraction, { profileId: "test" });
        expect(r.ok).toBe(true);
        expect(r.entitiesCount).toBe(1);
        expect(r.relationsCount).toBe(1);

        const entities = loadEntities("test");
        const relations = loadRelations("test");
        expect(Object.keys(entities)).toHaveLength(1);
        expect(entities[Object.keys(entities)[0]].canonical_name).toBe("天蓝色");
        expect(relations).toHaveLength(1);
        expect(relations[0].confidence).toBe(0.9);
    });

    it("二次写入同 canonical_name: 完美匹配 + 累加 mention_count", async () => {
        // 第一次写 "天蓝色"
        await upsertGraph({
            entities: [{ type: "Color", canonical_name: "天蓝色", confidence: 0.9 }],
            relations: [],
            invalidates: [],
        }, { profileId: "test" });

        // 第二次写 "天蓝色" (完全一样, jaro = 1.0, 完美匹配)
        const before = loadEntities("test");
        const first = Object.values(before)[0];
        const r = await upsertGraph({
            entities: [{ type: "Color", canonical_name: "天蓝色", confidence: 0.9 }],
            relations: [],
            invalidates: [],
        }, { profileId: "test" });

        expect(r.mergedCount).toBe(1);
        const after = loadEntities("test");
        expect(Object.keys(after)).toHaveLength(1);
        const second = Object.values(after)[0];
        expect(second.id).toBe(first.id);
        expect(second.mention_count).toBe(2);
    });

    it("二次写入 typo: 跨字差异不合并, 新建独立 entity (j=0.80 < 阈值)", async () => {
        // 中文双字 typo "天兰色" vs "天蓝色" 距离 ~0.80, 不达 0.88 阈值
        // 实际场景: 中文 typo 应走 LLM 抽取端辅助合并, 不纯靠 jaro
        await upsertGraph({
            entities: [{ type: "Color", canonical_name: "天蓝色", confidence: 0.9 }],
            relations: [],
            invalidates: [],
        }, { profileId: "typo-test" });

        await upsertGraph({
            entities: [{ type: "Color", canonical_name: "天兰色", confidence: 0.9 }],
            relations: [],
            invalidates: [],
        }, { profileId: "typo-test" });

        const after = loadEntities("typo-test");
        // 中文双字 typo 不达 0.88 阈值, 视为 2 个独立 entity
        expect(Object.keys(after)).toHaveLength(2);
    });

    it("二次写入带前缀命中: '天蓝' vs '天蓝色' 0.91 合并", async () => {
        // 共享 2 字前缀触发 jaro-winkler 加成, 跨 0.88 阈值
        await upsertGraph({
            entities: [{ type: "Color", canonical_name: "天蓝色", confidence: 0.9, aliases: [] }],
            relations: [],
            invalidates: [],
        }, { profileId: "prefix-test" });

        const r = await upsertGraph({
            entities: [{ type: "Color", canonical_name: "天蓝", confidence: 0.9, aliases: [] }],
            relations: [],
            invalidates: [],
        }, { profileId: "prefix-test" });

        expect(r.mergedCount).toBe(1);
        const after = loadEntities("prefix-test");
        expect(Object.keys(after)).toHaveLength(1);
    });

    it("L1.9 归一化: 写 '天兰色' + aliases 命中已有 canonical_name 合并", async () => {
        // 模拟 LLM 归一化后: canonical_name="天蓝色" aliases=["天兰色"]
        // 第一次: 写 "天蓝色" 规范名
        await upsertGraph({
            entities: [{ type: "Color", canonical_name: "天蓝色", confidence: 0.9, aliases: [] }],
            relations: [],
            invalidates: [],
        }, { profileId: "l19-test" });

        // 第二次: 用户打错字, LLM 归一化后抽到 canonical_name="天蓝色" aliases=["天兰色"]
        // alias-aware merge: 已有 alias 含 "天兰色" → 命中
        const r = await upsertGraph({
            entities: [{ type: "Color", canonical_name: "天蓝色", confidence: 0.9, aliases: ["天兰色"] }],
            relations: [],
            invalidates: [],
        }, { profileId: "l19-test" });

        expect(r.mergedCount).toBe(1);
        const after = loadEntities("l19-test");
        expect(Object.keys(after)).toHaveLength(1);
        const ent = Object.values(after)[0];
        expect(ent.aliases).toContain("天兰色");
        expect(ent.mention_count).toBe(2);
    });

    it("L1.9 归一化: 英文别名 'sky blue' 命中已有 canonical_name 合并", async () => {
        await upsertGraph({
            entities: [{ type: "Color", canonical_name: "天蓝色", confidence: 0.9, aliases: ["sky blue"] }],
            relations: [],
            invalidates: [],
        }, { profileId: "alias-en-test" });

        // 第二次: incoming aliases 含 "sky blue" 跟已有 alias 等值
        const r = await upsertGraph({
            entities: [{ type: "Color", canonical_name: "天蓝色", confidence: 0.9, aliases: ["Sky Blue"] }],
            relations: [],
            invalidates: [],
        }, { profileId: "alias-en-test" });

        expect(r.mergedCount).toBe(1);
        const after = loadEntities("alias-en-test");
        expect(Object.keys(after)).toHaveLength(1);
        const ent = Object.values(after)[0];
        expect(ent.aliases).toContain("sky blue");
        expect(ent.aliases).toContain("Sky Blue");
    });

    it("soft delete: invalidates 命中时 confidence=0", async () => {
        // 第一次写 likes 天蓝色
        await upsertGraph({
            entities: [{ type: "Color", canonical_name: "天蓝色", confidence: 0.9 }],
            relations: [{
                from: "default", from_type: "User",
                relation: "likes", to: "天蓝色", to_type: "Color", confidence: 0.9,
            }],
            invalidates: [],
        }, { profileId: "test" });

        // 用户说 "改主意不喜欢天蓝色了", 触发 invalidates
        const r = await upsertGraph({
            entities: [],
            relations: [],
            invalidates: [{ target: "天蓝色" }],  // 旧 to 字段格式
        }, { profileId: "test" });

        expect(r.ok).toBe(true);
        const relations = loadRelations("test");
        const likes = relations.find((x) => x.relation === "likes");
        expect(likes).toBeDefined();
        expect(likes!.confidence).toBe(0);  // soft delete
    });

    it("过滤低 confidence (阈值 0.5)", async () => {
        const r = await upsertGraph({
            entities: [
                { type: "Color", canonical_name: "模糊", confidence: 0.3 },
                { type: "Color", canonical_name: "明确", confidence: 0.8 },
            ],
            relations: [
                { from: "default", from_type: "User", relation: "likes", to: "模糊", to_type: "Color", confidence: 0.3 },
                { from: "default", from_type: "User", relation: "likes", to: "明确", to_type: "Color", confidence: 0.8 },
            ],
            invalidates: [],
        }, { profileId: "test" });

        const entities = loadEntities("test");
        const relations = loadRelations("test");
        expect(Object.keys(entities).length).toBe(1);  // 只 0.8 那条写入
        expect(entities[Object.keys(entities)[0]].canonical_name).toBe("明确");
        expect(relations.length).toBe(1);  // 只 0.8 那条 relation 写入
    });

    it("别名累加: 同一实体不同写法", async () => {
        await upsertGraph({
            entities: [{
                type: "Color", canonical_name: "天蓝色",
                aliases: ["sky blue", "天蓝"], confidence: 0.9,
            }],
            relations: [],
            invalidates: [],
        }, { profileId: "test" });

        await upsertGraph({
            entities: [{
                type: "Color", canonical_name: "天蓝色",
                aliases: ["sky-300", "sky-600"], confidence: 0.9,
            }],
            relations: [],
            invalidates: [],
        }, { profileId: "test" });

        const entities = loadEntities("test");
        const ent = Object.values(entities)[0];
        expect(ent.aliases).toContain("sky blue");
        expect(ent.aliases).toContain("sky-300");
        expect(ent.aliases).toContain("天蓝");
        // canonical_name 仍是 "天蓝色"
        expect(ent.canonical_name).toBe("天蓝色");
    });

    it("v0.4.7 fix: 新写时 LLM 把 canonical_name 算进 aliases, 存盘前净化", async () => {
        // 模拟 LLM 抽 "天蓝色" + aliases 把自身也写进去 (常见 LLM 行为)
        await upsertGraph({
            entities: [{
                type: "Color", canonical_name: "天蓝色",
                aliases: ["天蓝色", "sky blue", "天兰色"], // "天蓝色" 是 canonical_name 自身
                confidence: 0.9,
            }],
            relations: [],
            invalidates: [],
        }, { profileId: "test" });

        const entities = loadEntities("test");
        const ent = Object.values(entities)[0];
        expect(ent.canonical_name).toBe("天蓝色");
        // 净化后: aliases 不含 canonical_name
        expect(ent.aliases).not.toContain("天蓝色");
        expect(ent.aliases).toEqual(["sky blue", "天兰色"]);
    });

    it("v0.4.7 fix: 合并分支第二次 push 时, 已存在的 alias 不重复", async () => {
        // 第一次写
        await upsertGraph({
            entities: [{
                type: "Color", canonical_name: "天蓝色",
                aliases: ["天蓝色", "sky blue"], confidence: 0.9,
            }],
            relations: [],
            invalidates: [],
        }, { profileId: "test" });

        // 第二次写, aliases 含已存在的 "天蓝色" 和 "sky blue"
        await upsertGraph({
            entities: [{
                type: "Color", canonical_name: "天蓝色",
                aliases: ["天蓝色", "sky blue", "薄荷绿"], confidence: 0.9,
            }],
            relations: [],
            invalidates: [],
        }, { profileId: "test" });

        const entities = loadEntities("test");
        const ent = Object.values(entities)[0];
        // 合并后: aliases 应只含 ["sky blue", "薄荷绿"], 不重复
        expect(ent.aliases).toEqual(["sky blue", "薄荷绿"]);
        expect(ent.mention_count).toBe(2);
    });
});
