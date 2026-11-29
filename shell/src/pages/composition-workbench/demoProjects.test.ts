import { describe, expect, it, vi } from 'vitest';
import { acceptsDataBlocks } from './dataBlock';
import './dataBlocks/types';
import { DEMO_PROJECTS } from './demoProjects';
import { isNoteItem } from './notesEdits';
import { evaluateScene } from './scene/evaluateScene';
import { syncSceneToAudioEngine } from './scene/useSceneAudioSync';

describe('demoProjects', () => {
  it('builds valid workbench project records accepted by the desk', () => {
    expect(DEMO_PROJECTS.length).toBeGreaterThan(0);
    for (const demo of DEMO_PROJECTS) {
      const record = demo.build(new Date('2026-11-28T12:00:00.000Z'));
      expect(record.desk).not.toBeNull();
      expect(acceptsDataBlocks(record.desk)).toBe(true);
      const noteBlocks = (record.desk ?? []).filter((b) => b.typeId === 'notes');
      expect(noteBlocks.length).toBeGreaterThan(0);
      for (const block of noteBlocks) {
        if (block.payload.kind === 'packet') {
          expect(block.payload.packet.items.length).toBeGreaterThan(0);
          expect(block.payload.packet.items.every(isNoteItem)).toBe(true);
        }
      }
    }
  });

  it('evaluates and syncs the DAW Mix & FX Stress Demo scene cleanly', () => {
    const mixDemo = DEMO_PROJECTS.find((d) => d.id === 'daw-mix-fx-stress');
    expect(mixDemo).toBeDefined();
    const record = mixDemo!.build(new Date('2026-11-28T12:00:00.000Z'));
    const desk = record.desk!;
    const evalResult = evaluateScene(desk, mixDemo!.defaultSceneSession!.activeSceneId);
    expect(evalResult.warnings).toEqual([]);
    expect(evalResult.plan.events.length).toBeGreaterThan(20);

    const mockEngine = {
      setMasterGainDb: vi.fn(),
      setMasterMute: vi.fn(),
      configureGroupBus: vi.fn(),
      removeGroupBus: vi.fn(),
      configureChannel: vi.fn(),
      removeChannel: vi.fn(),
      setChannelInserts: vi.fn(),
      setGroupInserts: vi.fn(),
      setChannelParam: vi.fn(),
    };
    syncSceneToAudioEngine(mockEngine, desk, mixDemo!.defaultSceneSession!.activeSceneId);
    expect(mockEngine.configureChannel).toHaveBeenCalledTimes(4);
    expect(mockEngine.setChannelInserts).toHaveBeenCalledTimes(4);
  });
});
