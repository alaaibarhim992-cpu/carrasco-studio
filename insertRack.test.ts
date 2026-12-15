import assert from 'node:assert/strict';
import test from 'node:test';
import { normalizeProjectState } from './dsp';
import {
  computeAudioNodePoolDiff,
  filterCatalogEffects,
  getEffectPoolKey,
  getEnabledInsertCount,
  INSERT_CPU_HINT_THRESHOLD,
  moveInsertStep,
  normalizeInsertChain,
  reorderEffectChain,
  shouldShowInsertCpuHint,
  toggleBypassAllEffects,
} from './effectChainLogic';
import { createEffectInstance, EFFECT_CATALOG, EFFECT_CATEGORIES } from './presets';
import type { EffectInstance } from './types';

test('normalizeInsertChain compacts sparse/null-padded arrays losslessly', () => {
  const eq = createEffectInstance('parametric-eq');
  eq.params.b4Gain = 4.5;
  eq.activeSlot = 'B';
  eq.slotA = { ...eq.params, b4Gain: 0 };
  eq.slotB = { ...eq.params };
  const comp = createEffectInstance('compressor');
  comp.enabled = false;
  comp.params.threshold = -18;

  const normalized = normalizeInsertChain([eq, null, undefined, comp]);
  assert.equal(normalized.length, 2);
  assert.equal(normalized[0].id, eq.id);
  assert.equal(normalized[0].params.b4Gain, 4.5);
  assert.equal(normalized[0].activeSlot, 'B');
  assert.equal(normalized[0].slotA?.b4Gain, 0);
  assert.equal(normalized[1].id, comp.id);
  assert.equal(normalized[1].enabled, false);
  assert.equal(normalized[1].params.threshold, -18);
});

test('normalizeInsertChain migrates legacy ins1/ins2/ins3, slot1/slot2/slot3, and slots wrappers + deduplicates IDs', () => {
  const fx1 = createEffectInstance('parametric-eq');
  fx1.id = 'dup-id';
  const fx2 = createEffectInstance('reverb');
  fx2.id = 'dup-id';
  const fx3 = { ...createEffectInstance('delay'), bypassed: true, enabled: undefined };

  const fromIns = normalizeInsertChain({ ins1: fx1, ins2: fx2, ins3: fx3 });
  assert.equal(fromIns.length, 3);
  assert.equal(fromIns[0].id, 'dup-id');
  assert.equal(fromIns[1].id, 'dup-id-1');
  assert.equal(fromIns[2].enabled, false);

  const fromSlotsObj = normalizeInsertChain({ slot1: fx1, slot2: null, slot3: fx2 });
  assert.equal(fromSlotsObj.length, 2);
  assert.equal(fromSlotsObj[0].type, 'parametric-eq');
  assert.equal(fromSlotsObj[1].type, 'reverb');

  const fromWrapper = normalizeInsertChain({ slots: [fx1, undefined, fx2] });
  assert.equal(fromWrapper.length, 2);
});

test('normalizeInsertChain preserves arbitrary 16+ insert chains in exact order', () => {
  const types = EFFECT_CATALOG.slice(0, 18).map((c, idx) => {
    const inst = createEffectInstance(c.type);
    inst.id = `fx-18-${idx}`;
    inst.enabled = idx % 3 !== 0;
    return inst;
  });
  const result = normalizeInsertChain(types);
  assert.equal(result.length, 18);
  for (let i = 0; i < 18; i++) {
    assert.equal(result[i].id, `fx-18-${i}`);
    assert.equal(result[i].type, types[i].type);
    assert.equal(result[i].enabled, types[i].enabled);
  }
});

test('normalizeProjectState migrates legacy 3-slot structures on tracks, buses, and master', () => {
  const trackEq = createEffectInstance('parametric-eq');
  trackEq.params.b2Gain = -3;
  const busComp = createEffectInstance('compressor');
  const masterLim = createEffectInstance('limiter');

  const migrated = normalizeProjectState({
    tracks: [
      {
        id: 't-legacy',
        name: 'Legacy Vocal',
        color: '#8b5cf6',
        type: 'audio',
        instrument: 'piano',
        volume: 0.9,
        pan: 0,
        mute: false,
        solo: false,
        armed: false,
        inputGain: 1,
        directMonitor: false,
        sendReverb: 0.1,
        sendDelay: 0,
        effects: undefined as unknown as EffectInstance[],
        ins1: trackEq,
        ins2: null,
        ins3: busComp,
      } as never,
    ],
    busEffects: {
      drums: { slots: [busComp] } as unknown as EffectInstance[],
      vocals: { slot1: trackEq, slot2: null, slot3: null } as unknown as EffectInstance[],
      guitars: [],
      fx: [],
      music: [],
    },
    masterEffects: undefined,
    masterSlots: [masterLim, null],
  } as never);

  assert.equal(migrated.tracks[0].effects.length, 2);
  assert.equal(migrated.tracks[0].effects[0].params.b2Gain, -3);
  assert.ok(migrated.busEffects);
  assert.equal(migrated.busEffects.drums.length, 1);
  assert.equal(migrated.busEffects.vocals.length, 1);
  assert.equal(migrated.masterEffects.length, 1);
  assert.equal(migrated.masterEffects[0].type, 'limiter');
});

test('getEnabledInsertCount and shouldShowInsertCpuHint respect threshold (> 10)', () => {
  assert.equal(INSERT_CPU_HINT_THRESHOLD, 10);
  const ten = Array.from({ length: 10 }, (_, i) => {
    const fx = createEffectInstance('parametric-eq');
    fx.id = `fx-${i}`;
    fx.enabled = i % 2 === 0;
    return fx;
  });
  assert.equal(getEnabledInsertCount(ten), 5);
  assert.equal(shouldShowInsertCpuHint(ten), false);

  const eleven = [...ten, createEffectInstance('limiter')];
  assert.equal(shouldShowInsertCpuHint(eleven), true);
});

test('moveInsertStep and reorderEffectChain work cleanly on 16-item chains', () => {
  const sixteen = Array.from({ length: 16 }, (_, i) => {
    const fx = createEffectInstance(EFFECT_CATALOG[i % EFFECT_CATALOG.length].type);
    fx.id = `slot-${i}`;
    return fx;
  });

  const movedUpBoundary = moveInsertStep(sixteen, 0, -1);
  assert.deepEqual(
    movedUpBoundary.map((x) => x.id),
    sixteen.map((x) => x.id)
  );

  const movedDown = moveInsertStep(sixteen, 2, 1);
  assert.equal(movedDown[2].id, 'slot-3');
  assert.equal(movedDown[3].id, 'slot-2');

  const dragged = reorderEffectChain(sixteen, 15, 0);
  assert.equal(dragged[0].id, 'slot-15');
  assert.equal(dragged[1].id, 'slot-0');
  assert.equal(dragged.length, 16);
});

test('toggleBypassAllEffects remembers prior disabled inserts across toggle cycle', () => {
  const a = { ...createEffectInstance('parametric-eq'), id: 'a', enabled: true };
  const b = { ...createEffectInstance('compressor'), id: 'b', enabled: false };
  const c = { ...createEffectInstance('reverb'), id: 'c', enabled: true };

  const bypassed = toggleBypassAllEffects([a, b, c], null);
  assert.deepEqual(
    bypassed.nextEffects.map((x) => x.enabled),
    [false, false, false]
  );
  assert.equal(bypassed.nextRememberedIds.has('b'), true);
  assert.equal(bypassed.nextRememberedIds.has('a'), false);

  const restored = toggleBypassAllEffects(bypassed.nextEffects, bypassed.nextRememberedIds);
  assert.deepEqual(
    restored.nextEffects.map((x) => x.enabled),
    [true, false, true]
  );
});

test('filterCatalogEffects covers all 26 effects and 6 categories', () => {
  assert.equal(EFFECT_CATALOG.length, 26);
  assert.equal(EFFECT_CATEGORIES.length, 6);
  assert.equal(filterCatalogEffects(EFFECT_CATALOG, '', 'all').length, 26);

  const categoryTotal = EFFECT_CATEGORIES.reduce(
    (sum, cat) => sum + filterCatalogEffects(EFFECT_CATALOG, '', cat.id).length,
    0
  );
  assert.equal(categoryTotal, 26);

  const arabicMatch = filterCatalogEffects(EFFECT_CATALOG, 'ديلي', 'all');
  assert.equal(arabicMatch.length > 0, true);
  assert.equal(
    filterCatalogEffects(EFFECT_CATALOG, 'limiter', 'dynamics').some((e) => e.type === 'limiter'),
    true
  );
});

test('computeAudioNodePoolDiff reuses nodes on reorder and disposes removed nodes cleanly', () => {
  const eq = { ...createEffectInstance('parametric-eq'), id: 'eq1' };
  const comp = { ...createEffectInstance('compressor'), id: 'cmp1' };
  const rev = { ...createEffectInstance('reverb'), id: 'rev1' };

  const initialKeys = [getEffectPoolKey(eq), getEffectPoolKey(comp)];
  // Reorder eq + comp, and add rev
  const onReorderAndAdd = computeAudioNodePoolDiff(initialKeys, [comp, eq, rev]);
  assert.deepEqual(onReorderAndAdd.reusedKeys, ['cmp1:compressor', 'eq1:parametric-eq']);
  assert.deepEqual(onReorderAndAdd.createdKeys, ['rev1:reverb']);
  assert.deepEqual(onReorderAndAdd.disposedKeys, []);

  // Remove comp
  const onRemove = computeAudioNodePoolDiff(onReorderAndAdd.desiredKeys, [eq, rev]);
  assert.deepEqual(onRemove.reusedKeys, ['eq1:parametric-eq', 'rev1:reverb']);
  assert.deepEqual(onRemove.createdKeys, []);
  assert.deepEqual(onRemove.disposedKeys, ['cmp1:compressor']);
});
