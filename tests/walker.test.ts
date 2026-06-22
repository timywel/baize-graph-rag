// tests/walker.test.ts
// P4 (2026-06-12): 图遍历 (无 mock, 用真实 fs + 临时目录)

import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, rmSync, existsSync, writeFileSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { walk } from "../src/walker.js";
import { saveEntities, saveRelations } from "../src/store.js";
import type { StoredEntity, StoredRelation } from "../src/types.js";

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

describe("walk", () => {
    it("未命中: 无 user 节点", () => {
        const r = walk("我喜欢什么颜色", { profileId: "test" });
        expect(r.matched).toBe(false);
    });

    it("命中: user-likes-color 子图", () => {
        // 直接写测试 fixtures (走 store 而非 LLM)
        const entities: Record<string, StoredEntity> = {
            "u1": {
                id: "u1", type: "User", canonical_name: "default",
                aliases: [], attributes: {}, first_seen: "2026", last_seen: "2026", mention_count: 1,
            },
            "c1": {
                id: "c1", type: "Color", canonical_name: "天蓝色",
                aliases: ["sky blue"], attributes: { hex: "#87CEEB" }, first_seen: "2026", last_seen: "2026", mention_count: 1,
            },
        };
        const relations: StoredRelation[] = [
            {
                id: "r1", from: "default", from_type: "User",
                relation: "likes", to: "天蓝色", to_type: "Color",
                confidence: 0.9, createdAt: "2026", updatedAt: "2026",
            },
        ];
        // 注: store 读 ~/.baize/memory/{pid}/, 临时 HOME 设置让它写 tmpDir
        saveEntities("test", entities);
        saveRelations("test", relations);

        const r = walk("我喜欢什么颜色", { profileId: "test" });
        expect(r.matched).toBe(true);
        expect(r.facts).toContain("用户likes:天蓝色");
    });

    it("跳过 soft delete (confidence=0)", () => {
        const entities: Record<string, StoredEntity> = {
            "u1": { id: "u1", type: "User", canonical_name: "default", aliases: [], attributes: {}, first_seen: "", last_seen: "", mention_count: 1 },
        };
        const relations: StoredRelation[] = [
            {
                id: "r1", from: "default", from_type: "User",
                relation: "likes", to: "天蓝色", to_type: "Color",
                confidence: 0,  // soft deleted
                createdAt: "", updatedAt: "",
            },
        ];
        saveEntities("test", entities);
        saveRelations("test", relations);

        const r = walk("我喜欢什么颜色", { profileId: "test" });
        expect(r.matched).toBe(false);
    });

    it("类型限定: Color 关键词匹配只走 Color 实体", () => {
        const entities: Record<string, StoredEntity> = {
            "u1": { id: "u1", type: "User", canonical_name: "default", aliases: [], attributes: {}, first_seen: "", last_seen: "", mention_count: 1 },
            "c1": { id: "c1", type: "Color", canonical_name: "天蓝色", aliases: [], attributes: {}, first_seen: "", last_seen: "", mention_count: 1 },
            "p1": { id: "p1", type: "Project", canonical_name: "白泽", aliases: [], attributes: {}, first_seen: "", last_seen: "", mention_count: 1 },
        };
        const relations: StoredRelation[] = [
            { id: "r1", from: "default", from_type: "User", relation: "likes", to: "天蓝色", to_type: "Color", confidence: 0.9, createdAt: "", updatedAt: "" },
            { id: "r2", from: "default", from_type: "User", relation: "project", to: "白泽", to_type: "Project", confidence: 0.9, createdAt: "", updatedAt: "" },
        ];
        saveEntities("test", entities);
        saveRelations("test", relations);

        const r = walk("我喜欢什么颜色", { profileId: "test", maxDepth: 3 });
        expect(r.matched).toBe(true);
        // 只匹配 Color, 不匹配 Project
        expect(r.relations.length).toBe(1);
        expect(r.relations[0].to).toBe("天蓝色");
    });
});
