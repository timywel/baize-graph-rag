// src/mutex.ts
// P4 (2026-06-12): 进程内 mutex (per-profile 串行写, 防 JSON 并发覆盖)
// 包内不引 baize-memory-core (避免 rootDir 限制), 用本地实现
// 包级别独立, 跟 baize-memory-core 的 withMutex 行为一致

const mutexes = new Map<string, { promise: Promise<void> }>();

export async function withGraphMutex<T>(key: string, fn: () => Promise<T>): Promise<T> {
    const prev = mutexes.get(key);
    let resolveNext!: () => void;
    const nextPromise = new Promise<void>((r) => { resolveNext = r; });
    const current = { promise: nextPromise };
    mutexes.set(key, current);
    if (prev) {
        await prev.promise.catch(() => { /* 吞上一个错误 */ });
    }
    try {
        return await fn();
    } finally {
        if (mutexes.get(key) === current) {
            mutexes.delete(key);
        }
        resolveNext();
    }
}
