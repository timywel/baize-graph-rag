// src/safety.ts
// P4 (2026-06-12): L1.8 合规 - 实体字段过滤
// 绝对路径/凭据/用户名检测, 防止 LLM 抽取时把内部路径或敏感信息写入实体

const FORBIDDEN_PATTERNS = [
    /^\//,                  // 绝对路径 /home/...
    /^~/,                   // 主目录 ~/...
    /^\.\//,                // 相对 ./
    /^\.\.\//,              // 相对 ../
    /[\\/]\.baize[\\/]/,    // 内部 .baize 路径
    /password|secret|token|api[_-]?key/i,
];

/**
 * 字段是否含禁止内容 (L1.8 IRON_LAWS 1.8)
 * 适用: canonical_name / aliases / to / from / target
 */
export function containsForbiddenContent(s: string): boolean {
    if (!s || typeof s !== "string") return true;
    for (const p of FORBIDDEN_PATTERNS) {
        if (p.test(s)) return true;
    }
    return false;
}
