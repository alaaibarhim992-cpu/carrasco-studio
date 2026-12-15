import { EFFECT_CATALOG } from './presets';
import {
  EffectCatalogEntry,
  EffectCategory,
  EffectInstance,
  EffectType,
  UserPresetRecord,
} from './types';

export function reorderEffectChain(
  effects: EffectInstance[],
  fromIdx: number,
  toIdx: number
): EffectInstance[] {
  if (
    fromIdx < 0 ||
    toIdx < 0 ||
    fromIdx >= effects.length ||
    toIdx >= effects.length ||
    fromIdx === toIdx
  ) {
    return effects.slice();
  }
  const copy = effects.slice();
  const [moved] = copy.splice(fromIdx, 1);
  copy.splice(toIdx, 0, moved);
  return copy;
}

export function isChainAllBypassed(effects: EffectInstance[]): boolean {
  return effects.length > 0 && effects.every((fx) => !fx.enabled);
}

export function toggleBypassAllEffects(
  effects: EffectInstance[],
  rememberedDisabledIds: Set<string> | null
): { nextEffects: EffectInstance[]; nextRememberedIds: Set<string> } {
  const currentlyAllBypassed = isChainAllBypassed(effects);
  if (!currentlyAllBypassed) {
    const nextRememberedIds = new Set<string>(
      effects.filter((fx) => !fx.enabled).map((fx) => fx.id)
    );
    return {
      nextEffects: effects.map((fx) => ({ ...fx, enabled: false })),
      nextRememberedIds,
    };
  }
  return {
    nextEffects: effects.map((fx) => ({
      ...fx,
      enabled: !(rememberedDisabledIds?.has(fx.id) ?? false),
    })),
    nextRememberedIds: new Set<string>(),
  };
}

export function swapEffectABSlot(
  effect: EffectInstance,
  targetSlot: 'A' | 'B'
): EffectInstance {
  const currentSlot = effect.activeSlot ?? 'A';
  if (currentSlot === targetSlot) return effect;
  const savedCurrent = { ...effect.params };
  const nextSlotA = currentSlot === 'A' ? savedCurrent : effect.slotA ?? savedCurrent;
  const nextSlotB = currentSlot === 'B' ? savedCurrent : effect.slotB ?? savedCurrent;
  const loadedParams = targetSlot === 'A' ? { ...nextSlotA } : { ...nextSlotB };
  return {
    ...effect,
    activeSlot: targetSlot,
    slotA: nextSlotA,
    slotB: nextSlotB,
    params: loadedParams,
  };
}

export function copyEffectAToB(effect: EffectInstance): EffectInstance {
  const activeSlot = effect.activeSlot ?? 'A';
  const aParams = activeSlot === 'A' ? { ...effect.params } : { ...(effect.slotA ?? effect.params) };
  return {
    ...effect,
    slotA: aParams,
    slotB: { ...aParams },
  };
}

export function materializeAndPatchEq8Params(
  currentParams: Record<string, number>,
  patch: Record<string, number>
): Record<string, number> {
  const defaultFreqs = [35, 80, 250, 1000, 2800, 5500, 12000, 16000];
  const defaultTypes = [0, 1, 2, 2, 2, 2, 3, 4]; // HPF, LS, Bell, Bell, Bell, Bell, HS, LPF
  const defaultQs = [0.71, 0.71, 1.2, 1.2, 1.2, 1.2, 0.71, 0.71];
  const base: Record<string, number> = {};

  for (let i = 1; i <= 8; i++) {
    base[`b${i}Freq`] = currentParams[`b${i}Freq`] ?? defaultFreqs[i - 1];
    base[`b${i}Gain`] = currentParams[`b${i}Gain`] ?? 0;
    base[`b${i}Q`] = currentParams[`b${i}Q`] ?? defaultQs[i - 1];
    base[`b${i}Type`] = currentParams[`b${i}Type`] ?? defaultTypes[i - 1];
    base[`b${i}On`] = currentParams[`b${i}On`] ?? (i === 1 || i === 8 ? 0 : 1);
  }

  // Migrate legacy 3-band params if no b{i}Gain was set
  if (currentParams.b2Gain === undefined && currentParams.lowGain !== undefined) {
    base.b2Gain = currentParams.lowGain;
  }
  if (currentParams.b4Freq === undefined && currentParams.midFreq !== undefined) {
    base.b4Freq = currentParams.midFreq;
  }
  if (currentParams.b4Gain === undefined && currentParams.midGain !== undefined) {
    base.b4Gain = currentParams.midGain;
  }
  if (currentParams.b7Gain === undefined && currentParams.highGain !== undefined) {
    base.b7Gain = currentParams.highGain;
  }

  return { ...base, ...patch };
}

export function applyPresetParamsToEffect(
  effect: EffectInstance,
  presetParams: Record<string, number>
): EffectInstance {
  const nextParams =
    effect.type === 'parametric-eq'
      ? materializeAndPatchEq8Params({}, presetParams)
      : { ...effect.params, ...presetParams };
  return {
    ...effect,
    params: nextParams,
  };
}

export function filterUserPresetsForEffect(
  effectType: EffectType,
  userPresets: UserPresetRecord[]
): UserPresetRecord[] {
  return userPresets.filter(
    (up) => up.effects.length > 0 && up.effects[0].type === effectType
  );
}

const VALID_EFFECT_TYPE_SET = new Set<string>(EFFECT_CATALOG.map((e) => e.type));

function sanitizeNumericParams(raw: unknown): Record<string, number> {
  if (!raw || typeof raw !== 'object') return {};
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof v === 'number' && Number.isFinite(v)) {
      out[k] = v;
    }
  }
  return out;
}

function normalizeSingleEffect(rawItem: unknown, fallbackIndex: number): EffectInstance | null {
  if (!rawItem || typeof rawItem !== 'object') return null;
  const candidate = rawItem as Partial<EffectInstance> & { bypassed?: boolean };
  if (typeof candidate.type !== 'string' || !VALID_EFFECT_TYPE_SET.has(candidate.type)) {
    return null;
  }
  const spec = EFFECT_CATALOG.find((e) => e.type === candidate.type);
  const defaultParams: Record<string, number> = {};
  if (spec) {
    for (const p of spec.params) {
      defaultParams[p.key] = p.defaultValue;
    }
  }
  const enabled =
    typeof candidate.enabled === 'boolean'
      ? candidate.enabled
      : typeof candidate.bypassed === 'boolean'
      ? !candidate.bypassed
      : true;

  const params = {
    ...defaultParams,
    ...sanitizeNumericParams(candidate.params),
  };

  const normalized: EffectInstance = {
    id:
      typeof candidate.id === 'string' && candidate.id.trim().length > 0
        ? candidate.id
        : `fx-${candidate.type}-migrated-${fallbackIndex}`,
    type: candidate.type as EffectType,
    name:
      typeof candidate.name === 'string' && candidate.name.trim().length > 0
        ? candidate.name
        : spec?.name ?? candidate.type,
    enabled,
    params,
  };

  if (candidate.activeSlot === 'A' || candidate.activeSlot === 'B') {
    normalized.activeSlot = candidate.activeSlot;
  }
  if (candidate.slotA && typeof candidate.slotA === 'object') {
    normalized.slotA = sanitizeNumericParams(candidate.slotA);
  }
  if (candidate.slotB && typeof candidate.slotB === 'object') {
    normalized.slotB = sanitizeNumericParams(candidate.slotB);
  }
  return normalized;
}

/**
 * Losslessly normalizes arbitrary-length EffectInstance[] chains AND legacy fixed 3-slot structures:
 * - Sparse/null-padded arrays: [fx1, null, fx2] -> [fx1, fx2]
 * - Object wrappers: { slots: [...] } | { ins1, ins2, ins3 } | { slot1, slot2, slot3 }
 * - Arbitrary length (0, 1, 3, 8, 16+) preserved in exact order with all parameters & bypass states intact.
 */
export function normalizeInsertChain(rawEffects: unknown): EffectInstance[] {
  if (!rawEffects) return [];

  let items: unknown[] = [];
  if (Array.isArray(rawEffects)) {
    items = rawEffects;
  } else if (typeof rawEffects === 'object') {
    const obj = rawEffects as Record<string, unknown>;
    if (Array.isArray(obj.slots)) {
      items = obj.slots;
    } else if (Array.isArray(obj.effects)) {
      items = obj.effects;
    } else {
      items = [
        obj.ins1 ?? obj.slot1,
        obj.ins2 ?? obj.slot2,
        obj.ins3 ?? obj.slot3,
        obj.ins4 ?? obj.slot4,
      ];
    }
  }

  const result: EffectInstance[] = [];
  const seenIds = new Set<string>();
  items.forEach((rawItem, idx) => {
    const fx = normalizeSingleEffect(rawItem, idx);
    if (!fx) return;
    let uniqueId = fx.id;
    let suffix = 1;
    while (seenIds.has(uniqueId)) {
      uniqueId = `${fx.id}-${suffix++}`;
    }
    seenIds.add(uniqueId);
    result.push(uniqueId === fx.id ? fx : { ...fx, id: uniqueId });
  });
  return result;
}

export function getEnabledInsertCount(effects: EffectInstance[]): number {
  let count = 0;
  for (const fx of effects) {
    if (fx.enabled) count++;
  }
  return count;
}

export const INSERT_CPU_HINT_THRESHOLD = 10;

export function shouldShowInsertCpuHint(effects: EffectInstance[]): boolean {
  return effects.length > INSERT_CPU_HINT_THRESHOLD;
}

export function filterCatalogEffects(
  catalog: readonly EffectCatalogEntry[],
  query: string,
  category: 'all' | EffectCategory
): EffectCatalogEntry[] {
  const q = query.trim().toLowerCase();
  return catalog.filter((spec) => {
    if (category !== 'all' && spec.category !== category) return false;
    if (!q) return true;
    return (
      spec.name.toLowerCase().includes(q) ||
      spec.nameAr.toLowerCase().includes(q) ||
      spec.category.toLowerCase().includes(q) ||
      spec.type.toLowerCase().includes(q)
    );
  });
}

export function moveInsertStep(
  effects: EffectInstance[],
  index: number,
  direction: -1 | 1
): EffectInstance[] {
  const target = index + direction;
  if (target < 0 || target >= effects.length) return effects.slice();
  return reorderEffectChain(effects, index, target);
}

export interface AudioNodePoolDiff {
  desiredKeys: string[];
  reusedKeys: string[];
  createdKeys: string[];
  disposedKeys: string[];
}

export function getEffectPoolKey(fx: Pick<EffectInstance, 'id' | 'type'>): string {
  return `${fx.id}:${fx.type}`;
}

export function computeAudioNodePoolDiff(
  existingKeys: Iterable<string>,
  desiredEffects: Pick<EffectInstance, 'id' | 'type'>[]
): AudioNodePoolDiff {
  const existingSet = new Set(existingKeys);
  const desiredKeys = desiredEffects.map((fx) => getEffectPoolKey(fx));
  const desiredSet = new Set(desiredKeys);

  const reusedKeys: string[] = [];
  const createdKeys: string[] = [];
  const disposedKeys: string[] = [];

  for (const key of desiredKeys) {
    if (existingSet.has(key)) reusedKeys.push(key);
    else createdKeys.push(key);
  }
  for (const key of existingSet) {
    if (!desiredSet.has(key)) disposedKeys.push(key);
  }

  return { desiredKeys, reusedKeys, createdKeys, disposedKeys };
}
