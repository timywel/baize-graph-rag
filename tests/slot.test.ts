// tests/slot.test.ts
// BaizeSlot 适配层测试 — load / init / handle / unload + 错误路径
// 注: slot.ts 走 ~/.baize/memory/<profileId>/graph, 测试时通过改 HOME 隔离

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, rmSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createSlot, type SlotManifest, type SlotContext } from '../src/slot.js';
import type { StoredEntity, StoredRelation } from '../src/types.js';

let tmpDir: string;
let originalHome: string;
let busListeners: Map<string, Array<(e: unknown) => void>>;
let metricsCounters: Array<{ name: string; value?: number; tags?: Record<string, string> }>;
let metricsHistograms: Array<{ name: string; value: number; tags?: Record<string, string> }>;
let logs: Array<{ level: string; msg: string; meta?: Record<string, unknown> }>;
let configStore: Map<string, unknown>;
let emittedEvents: Array<{ event: string; payload: unknown }>;

function makeContext(profileId = 'test-profile'): SlotContext {
  busListeners = new Map();
  metricsCounters = [];
  metricsHistograms = [];
  logs = [];
  configStore = new Map([['profileId', profileId]]);
  emittedEvents = [];
  return {
    slotId: 'baize-graph-rag',
    bus: {
      on: (event, listener) => {
        if (!busListeners.has(event)) busListeners.set(event, []);
        busListeners.get(event)!.push(listener as (e: unknown) => void);
        return () => {};
      },
      off: () => {},
      emit: (event, payload) => { emittedEvents.push({ event, payload }); },
    },
    config: {
      get: <T = unknown>(key: string, def?: T): T => (configStore.has(key) ? (configStore.get(key) as T) : (def as T)),
      set: async (key, val) => { configStore.set(key, val); },
    },
    logger: {
      debug: (msg, meta) => { logs.push({ level: 'debug', msg, meta }); },
      info: (msg, meta) => { logs.push({ level: 'info', msg, meta }); },
      warn: (msg, meta) => { logs.push({ level: 'warn', msg, meta }); },
      error: (msg, meta) => { logs.push({ level: 'error', msg, meta }); },
    },
    metrics: {
      counter: (name, value, tags) => { metricsCounters.push({ name, value, tags }); },
      histogram: (name, value, tags) => { metricsHistograms.push({ name, value, tags }); },
    },
  };
}

function makeManifest(): SlotManifest {
  return {
    id: 'baize-graph-rag',
    version: '0.2.0',
    type: 'process',
    entry: { process: './src/slot.ts' },
    capabilities: ['graph.entity.search', 'graph.relation.query', 'graph.entity.link'],
    subscribes: ['chat.message.created', 'memory.episode.committed'],
    healthDegradedMs: 30000,
    healthUnhealthyMs: 60000,
  };
}

/** 在 tmpDir/<profileId>/graph 下预置 user 节点 + 一条关系, 让 walk() 能命中 */
function seedGraph(profileId: string): void {
  const dir = join(tmpDir, '.baize', 'memory', profileId, 'graph');
  mkdirSync(dir, { recursive: true });
  const userId = 'user-1';
  const entityId = 'color-1';
  const entities: Record<string, StoredEntity> = {
    [userId]: {
      id: userId, type: 'User', canonical_name: 'test-profile', aliases: [], attributes: {},
      first_seen: new Date().toISOString(), last_seen: new Date().toISOString(), mention_count: 1,
    },
    [entityId]: {
      id: entityId, type: 'Color', canonical_name: '天蓝色', aliases: [], attributes: {},
      first_seen: new Date().toISOString(), last_seen: new Date().toISOString(), mention_count: 1,
    },
  };
  const relations: StoredRelation[] = [{
    id: 'rel-1',
    from: 'test-profile', from_type: 'User',
    relation: '喜欢', to: '天蓝色', to_type: 'Color',
    confidence: 0.9,
    createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
  }];
  writeFileSync(join(dir, 'entities.json'), JSON.stringify(entities, null, 2));
  writeFileSync(join(dir, 'relations.json'), JSON.stringify(relations, null, 2));
}

beforeEach(() => {
  originalHome = process.env.HOME || '';
  tmpDir = mkdtempSync(join(tmpdir(), 'baize-graph-slot-test-'));
  process.env.HOME = tmpDir;
});

afterEach(() => {
  if (existsSync(tmpDir)) rmSync(tmpDir, { recursive: true, force: true });
  process.env.HOME = originalHome;
});

describe('GraphRagSlot', () => {
  it('load: 校验 3 个 capability, 缺一抛错', async () => {
    const slot = createSlot({ ...makeManifest(), capabilities: ['graph.entity.search'] });
    await expect(slot.load(makeContext(), { ...makeManifest(), capabilities: ['graph.entity.search'] }))
      .rejects.toThrow(/缺少 capability/);
  });

  it('load: 完整 manifest 接受', async () => {
    const slot = createSlot(makeManifest());
    await expect(slot.load(makeContext(), makeManifest())).resolves.toBeUndefined();
  });

  it('init: 订阅 2 个事件 + 上报 metrics', async () => {
    const slot = createSlot(makeManifest());
    await slot.load(makeContext(), makeManifest());
    await slot.init();
    expect(busListeners.get('chat.message.created')?.length).toBe(1);
    expect(busListeners.get('memory.episode.committed')?.length).toBe(1);
    expect(metricsCounters.some(c => c.name === 'graph_rag.slot.initialized')).toBe(true);
  });

  it('handle: graph.entity.search 命中时返回 facts + entities', async () => {
    seedGraph('test-profile');
    const slot = createSlot(makeManifest());
    await slot.load(makeContext(), makeManifest());
    await slot.init();
    const res = await slot.handle!({
      route: 'graph.entity.search',
      requestId: 'r1',
      body: { query: '我喜欢什么颜色' },
    });
    expect(res.status).toBe(200);
    const body = res.body as { matched: boolean; facts: string[]; entities: Array<{ name: string }> };
    expect(body.matched).toBe(true);
    expect(body.facts.length).toBeGreaterThan(0);
    expect(body.entities.some(e => e.name === '天蓝色')).toBe(true);
  });

  it('handle: graph.relation.query 命中时返回 relations 列表', async () => {
    seedGraph('test-profile');
    const slot = createSlot(makeManifest());
    await slot.load(makeContext(), makeManifest());
    await slot.init();
    const res = await slot.handle!({
      route: 'graph.relation.query',
      requestId: 'r1',
      body: { query: '我喜欢什么颜色' },
    });
    expect(res.status).toBe(200);
    const body = res.body as { relations: Array<{ relation: string; to: string }> };
    expect(body.relations.some(r => r.relation === '喜欢' && r.to === '天蓝色')).toBe(true);
  });

  it('handle: graph.entity.link 成功 upsert + emit graph.entity.linked', async () => {
    const slot = createSlot(makeManifest());
    await slot.load(makeContext(), makeManifest());
    await slot.init();
    const res = await slot.handle!({
      route: 'graph.entity.link',
      requestId: 'r1',
      body: {
        extraction: {
          entities: [
            { type: 'Project', canonical_name: '白泽', confidence: 0.9 },
          ],
          relations: [
            { from: 'test-profile', from_type: 'User', relation: '开发', to: '白泽', to_type: 'Project', confidence: 0.9 },
          ],
          invalidates: [],
        },
      },
    });
    expect(res.status).toBe(200);
    expect(emittedEvents[0]?.event).toBe('graph.entity.linked');
  });

  it('handle: 未知 route 返回 400', async () => {
    const slot = createSlot(makeManifest());
    await slot.load(makeContext(), makeManifest());
    await slot.init();
    const res = await slot.handle!({ route: 'graph.bogus', requestId: 'r1', body: {} });
    expect(res.status).toBe(400);
    expect(res.error?.code).toBe('INVALID_REQUEST');
  });

  it('unload: 幂等, 健康降为 stopped', async () => {
    const slot = createSlot(makeManifest());
    await slot.load(makeContext(), makeManifest());
    await slot.init();
    await slot.unload();
    await slot.unload(); // 二次不抛错
    const h = await slot.health();
    expect(h.status).toBe('stopped');
  });
});