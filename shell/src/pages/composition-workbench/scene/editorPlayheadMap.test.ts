import { describe, expect, it } from "vitest";
import { rationalFromNumber } from "../musicalTime";
import {
  localToWorldQuarters,
  placementsForDataBlock,
  resolveEditorPlayhead,
  resolveEditorSeek,
  worldToLocalQuarters,
  type PlacedObjectContext,
} from "./editorPlayheadMap";
import {
  claveBlock,
  collectionBlock,
  objectBlock,
  sceneBlock,
  trackBlock,
} from "./sceneTestHelpers";

describe("editorPlayheadMap", () => {
  it("maps a 4-bar (16q) data-block placed at mm 32 (startQ = 124) without showing at mm 1-4", () => {
    const placement: PlacedObjectContext = {
      objectId: "obj-mm32",
      startQ: 124,
      durationQ: 16,
      contentOffsetQ: 0,
      mapping: "loop",
      cycleLengthQ: 16,
    };

    expect(worldToLocalQuarters(4, placement)).toBeUndefined();
    expect(worldToLocalQuarters(123.9, placement)).toBeUndefined();
    expect(worldToLocalQuarters(124, placement)).toBe(0);
    expect(worldToLocalQuarters(128, placement)).toBe(4);
    expect(worldToLocalQuarters(139.5, placement)).toBe(15.5);
    expect(worldToLocalQuarters(140, placement)).toBeUndefined();

    expect(localToWorldQuarters(0, placement)).toBe(124);
    expect(localToWorldQuarters(4, placement)).toBe(128);
  });

  it("handles loop wrapping, contentOffset, and seeks within the active loop tile", () => {
    const placement: PlacedObjectContext = {
      objectId: "obj-loop",
      startQ: 124,
      durationQ: 32,
      contentOffsetQ: 4,
      mapping: "loop",
      cycleLengthQ: 16,
    };

    // rel = 0 -> (0 + 4) % 16 = 4
    expect(worldToLocalQuarters(124, placement)).toBe(4);
    // rel = 12 -> (12 + 4) % 16 = 0
    expect(worldToLocalQuarters(136, placement)).toBe(0);
    // rel = 20 -> (20 + 4) % 16 = 8
    expect(worldToLocalQuarters(144, placement)).toBe(8);

    // Paused outside -> first occurrence inside [124, 156): local 6 at 126, local 2 at 138
    expect(localToWorldQuarters(6, placement)).toBe(126);
    expect(localToWorldQuarters(2, placement)).toBe(138);
    // Currently playing in tile 1 (around worldQ = 140, where anchor = 120 and tile 1 spans [136, 152)):
    expect(localToWorldQuarters(6, placement, 140)).toBe(142);
  });

  it("handles stretch mapping in both directions", () => {
    const placement: PlacedObjectContext = {
      objectId: "obj-stretch",
      startQ: 32,
      durationQ: 32,
      contentOffsetQ: 0,
      mapping: "stretch",
      cycleLengthQ: 16,
    };

    expect(worldToLocalQuarters(40, placement)).toBe(4);
    expect(localToWorldQuarters(4, placement)).toBe(40);
  });

  it("handles one-shot mapping with positive and negative contentOffset", () => {
    const trimmed: PlacedObjectContext = {
      objectId: "obj-oneshot-trim",
      startQ: 16,
      durationQ: 8,
      contentOffsetQ: 4,
      mapping: "one-shot",
      cycleLengthQ: 16,
    };
    expect(worldToLocalQuarters(16, trimmed)).toBe(4);
    expect(worldToLocalQuarters(20, trimmed)).toBe(8);
    expect(localToWorldQuarters(6, trimmed)).toBe(18);

    const delayed: PlacedObjectContext = {
      objectId: "obj-oneshot-delay",
      startQ: 16,
      durationQ: 12,
      contentOffsetQ: -4,
      mapping: "one-shot",
      cycleLengthQ: 16,
    };
    expect(worldToLocalQuarters(18, delayed)).toBeUndefined();
    expect(worldToLocalQuarters(20, delayed)).toBe(0);
    expect(worldToLocalQuarters(24, delayed)).toBe(4);
    expect(localToWorldQuarters(4, delayed)).toBe(24);
  });

  it("anchors strictly to selectedId (including Aliases) and falls back to active placement from Desk", () => {
    const data = claveBlock("blk-1");
    const lib = objectBlock("lib-1", {
      primaryDataRef: { id: "blk-1" },
      trackRef: null,
      parentRef: null,
      duration: 16,
      mapping: "loop",
    });
    const track = trackBlock("trk-1");
    const objMm8 = objectBlock("obj-mm8", {
      trackRef: { id: "trk-1" },
      primaryDataRef: { id: "blk-1" },
      start: 28,
      duration: 16,
      mapping: "loop",
    });
    const objMm32 = objectBlock("obj-mm32", {
      trackRef: { id: "trk-1" },
      sourceObjectRef: { id: "lib-1" },
      start: 124,
      duration: 16,
    });
    const root = collectionBlock("col-root", ["trk-1"]);
    const scene = sceneBlock("scene-1", "col-root");
    const blocks = [data, lib, track, objMm8, objMm32, root, scene];

    const placements = placementsForDataBlock(
      blocks,
      "scene-1",
      "blk-1",
      {
        "obj-mm8": { cycleLengthQ: 16 },
        "obj-mm32": { cycleLengthQ: 16 },
      },
      4,
    );
    expect(placements.map((p) => p.objectId)).toEqual(["obj-mm8", "obj-mm32"]);

    // Selected at mm 32: silent during mm 8 (worldQ = 30), active during mm 32 (worldQ = 128)
    expect(resolveEditorPlayhead(30, placements, "obj-mm32")).toBeUndefined();
    expect(resolveEditorPlayhead(128, placements, "obj-mm32")).toBe(4);
    expect(resolveEditorSeek(4, placements, "obj-mm32")).toBe(128);

    // Desk-opened (selectedId = null): follows whichever placement is passing under worldQ
    expect(resolveEditorPlayhead(30, placements, null)).toBe(2);
    expect(resolveEditorPlayhead(128, placements, null)).toBe(4);
    expect(resolveEditorSeek(4, placements, null, 128)).toBe(128);
    expect(resolveEditorSeek(4, placements, null)).toBe(32);
  });

  it("accumulates parented Object starts through objectChain", () => {
    const data = claveBlock("blk-1");
    const track = trackBlock("trk-1");
    const parent = objectBlock("obj-parent", {
      trackRef: { id: "trk-1" },
      start: 8,
      duration: 4,
    });
    const child = objectBlock("obj-child", {
      trackRef: { id: "trk-1" },
      parentRef: { id: "obj-parent" },
      primaryDataRef: { id: "blk-1" },
      start: 4,
      duration: 8,
      contentOffset: rationalFromNumber(1),
    });
    const root = collectionBlock("col-root", ["trk-1"]);
    const scene = sceneBlock("scene-1", "col-root");

    const placements = placementsForDataBlock(
      [data, track, parent, child, root, scene],
      "scene-1",
      "blk-1",
      undefined,
      8,
    );
    expect(placements).toHaveLength(1);
    expect(placements[0].startQ).toBe(12);
    expect(worldToLocalQuarters(13, placements[0])).toBe(2);
  });
});
