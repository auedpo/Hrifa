import { describe, expect, it } from 'vitest';
import { acceptsDataBlocks } from './dataBlock';
import './dataBlocks/types';
import { DEMO_PROJECTS } from './demoProjects';
import { isNoteItem } from './notesEdits';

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
});
