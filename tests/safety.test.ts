// tests/safety.test.ts
// P4 (2026-06-12): L1.8 合规 — forbidden content 检测

import { describe, it, expect } from "vitest";
import { containsForbiddenContent } from "../src/safety.js";

describe("containsForbiddenContent", () => {
    it("允许合法实体名", () => {
        expect(containsForbiddenContent("天蓝色")).toBe(false);
        expect(containsForbiddenContent("白泽")).toBe(false);
        expect(containsForbiddenContent("TypeScript")).toBe(false);
        expect(containsForbiddenContent("玫瑰红色")).toBe(false);
    });

    it("拦截绝对路径", () => {
        expect(containsForbiddenContent("/Users/foo/bar")).toBe(true);
        expect(containsForbiddenContent("/home/timywel/.baize/memory")).toBe(true);
        expect(containsForbiddenContent("~/projects/x")).toBe(true);
        expect(containsForbiddenContent("./relative/path")).toBe(true);
        expect(containsForbiddenContent("../parent/path")).toBe(true);
    });

    it("拦截 .baize 内部路径片段", () => {
        expect(containsForbiddenContent("foo\\.baize\\memory")).toBe(true);
        expect(containsForbiddenContent("bar/.baize/profiles")).toBe(true);
    });

    it("拦截凭据/敏感词", () => {
        expect(containsForbiddenContent("api_key=secret")).toBe(true);
        expect(containsForbiddenContent("myPassword123")).toBe(true);
        expect(containsForbiddenContent("auth_token")).toBe(true);
    });

    it("边界: 空 / 非字符串", () => {
        expect(containsForbiddenContent("")).toBe(true);
        expect(containsForbiddenContent(null as any)).toBe(true);
        expect(containsForbiddenContent(undefined as any)).toBe(true);
    });
});
