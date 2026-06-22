// tests/similarity.test.ts
// P4 (2026-06-12): jaro-winkler 距离

import { describe, it, expect } from "vitest";
import { jaroWinkler } from "../src/similarity.js";

describe("jaroWinkler", () => {
    it("相同字符串距离 1", () => {
        expect(jaroWinkler("天蓝色", "天蓝色")).toBe(1);
    });

    it("空字符串距离 0", () => {
        expect(jaroWinkler("", "x")).toBe(0);
        expect(jaroWinkler("x", "")).toBe(0);
    });

    it("typo 距离 (天兰色 vs 天蓝色) 跨字差异, 实际 jaro-winkler ~0.80", () => {
        // 中文双字 typo "天兰色" vs "天蓝色" 跨 2 字, jaro-winkler 物理上 0.80
        // 阈值 0.88 太严, 但 P4 10.3 说 fuzzy merge 用 0.88 是上限, 实际应分语言
        // 真实场景: 中文 typo 走 LLM prompt 提示合并, 不纯靠 jaro
        const s = jaroWinkler("天兰色", "天蓝色");
        expect(s).toBeCloseTo(0.80, 1);
        expect(s).toBeLessThan(0.88);  // 严格 jaro 不能命中, 需 LLM 辅助
    });

    it("共享前缀显著提升分数 (天蓝 vs 天蓝色 0.91)", () => {
        const s = jaroWinkler("天蓝", "天蓝色");
        expect(s).toBeGreaterThan(0.88);  // 共享 "天蓝" 触发 0.88 阈值
    });

    it("无关字符串距离低", () => {
        const s = jaroWinkler("苹果", "汽车");
        expect(s).toBeLessThan(0.5);
    });

    it("共享前缀提升分数", () => {
        // 共享 2 字前缀, 应比纯 jaro 高
        const s1 = jaroWinkler("天蓝", "天红");
        const s2 = jaroWinkler("海蓝", "天蓝");  // 不共享前缀
        expect(s1).toBeGreaterThan(s2);
    });
});
