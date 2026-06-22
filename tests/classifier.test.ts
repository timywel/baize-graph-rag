// tests/classifier.test.ts
// P4 (2026-06-12): query 实体类型识别

import { describe, it, expect } from "vitest";
import { classifyQueryTypes } from "../src/classifier.js";

describe("classifyQueryTypes", () => {
    it("颜色类查询识别", () => {
        const r = classifyQueryTypes("我喜欢什么颜色");
        expect(r).toContain("Color");
    });

    it("项目类查询识别", () => {
        const r = classifyQueryTypes("我的项目叫什么");
        expect(r).toContain("Project");
    });

    it("技术栈类查询识别", () => {
        const r = classifyQueryTypes("我用什么技术栈");
        expect(r).toContain("Technology");
    });

    it("多类型命中", () => {
        const r = classifyQueryTypes("我的项目用什么技术");
        expect(r).toContain("Project");
        expect(r).toContain("Technology");
    });

    it("无命中返回空", () => {
        const r = classifyQueryTypes("今天天气怎么样");
        expect(r).toEqual([]);
    });

    it("英文关键词命中", () => {
        const r = classifyQueryTypes("what color do I like");
        expect(r).toContain("Color");
    });
});
