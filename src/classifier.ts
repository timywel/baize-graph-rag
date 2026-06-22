// src/classifier.ts
// P4 (2026-06-12): query 实体类型识别
// 双轨主路径: 关键词 regex (0 延迟) + LLM 兜底 (包外)

import type { EntityType } from "./types.js";

const ENTITY_TYPE_RULES: Record<EntityType, string[]> = {
    User:       ["我", "用户", "user", "名字", "叫"],
    Color:      ["颜色", "色彩", "color", "天蓝", "红色", "蓝色", "绿色", "黑色", "白色", "黄色", "紫色", "粉色", "灰色", "橙色", "sky blue"],
    Project:    ["项目", "在做", "project", "正在做"],
    Technology: ["用", "语言", "技术栈", "框架", "typescript", "python", "rust", "go", "java", "react", "vue", "javascript"],
    Skill:      ["技能", "skill", "会"],
    Food:       ["吃", "菜", "饭", "面", "food"],
    Hobby:      ["运动", "跑步", "晨跑", "游泳", "hobby", "爱好"],
    City:       ["住", "在", "city", "北京", "上海", "深圳", "杭州"],
    String:     [],
    Other:      [],
};

/**
 * 关键词 regex 主路径, 0 延迟
 * 返回 query 命中的 EntityType 列表, 0 命中 → 返回 [] (调 LLM 兜底)
 */
export function classifyQueryTypes(query: string): EntityType[] {
    const types = new Set<EntityType>();
    const q = query.toLowerCase();
    for (const [type, keywords] of Object.entries(ENTITY_TYPE_RULES) as [EntityType, string[]][]) {
        for (const kw of keywords) {
            if (q.includes(kw.toLowerCase())) {
                types.add(type);
                break;
            }
        }
    }
    return [...types];
}
