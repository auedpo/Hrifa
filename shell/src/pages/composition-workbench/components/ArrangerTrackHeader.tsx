import type { CSSProperties } from 'react';
import { Menu, Popover } from '@mantine/core';
import { MuteButton, SoloButton } from '../../../ui';
import { isPacketBlock, type StoredDataBlock } from '../dataBlocks/registry';
import type { ArrangerBand, ArrangerLane } from '../scene/arrangerLanes';
import {
  addToLibrary,
  aliasesOfSource,
  fitToSource,
  makeUnique,
  setAliasSource,
} from '../scene/libraryOps';
import { setPrimaryDataWithFit } from '../scene/objectCreationOps';
import type { OpEnv, SceneOpResult } from '../scene/sceneOps';
import { libraryObjectsOf, objectDataOf, TRACK_COLORS, type TrackColor } from '../scene/sceneTypes';
import type { SharedData } from '../scene/sharedData';
import { VuGainPill } from './VuGainPill';
import classes from './ArrangerPanel.module.css';

export type HeaderDropPos = 'before' | 'after' | 'into';

function resolveHeaderDropPos(
  element: HTMLElement,
  clientY: number,
  isCollection: boolean
): HeaderDropPos {
  const rect = element.getBoundingClientRect();
  if (rect.height <= 0) {
    return isCollection ? 'into' : 'before';
  }
  const rel = (clientY - rect.top) / rect.height;
  if (isCollection) {
    return rel < 0.28 ? 'before' : rel > 0.72 ? 'after' : 'into';
  }
  return rel < 0.5 ? 'before' : 'after';
}

export interface ArrangerBandHeaderProps {
  band: ArrangerBand;
  folded: boolean;
  writable: boolean;
  canAcceptDrag: (sourceId: string) => boolean;
  dropPos?: HeaderDropPos;
  onSelect: () => void;
  onDragStart: () => void;
  onDragOverPos: (pos: HeaderDropPos) => void;
  onDropPos: (pos: HeaderDropPos) => void;
  onDragEnd: () => void;
  onToggleFold: () => void;
  soloInFront?: boolean;
  onToggleSolo: (modifiers: { additive: boolean; soloInFront: boolean }) => void;
  onToggleMute: (next: boolean) => void;
  gainDb?: number | null;
  onPreviewGainDb?: (gainDb: number | null) => void;
  onChangeGainDb: (gainDb: number | null) => void;
}

export function ArrangerBandHeader({
  band,
  folded,
  writable,
  canAcceptDrag,
  dropPos,
  onSelect,
  onDragStart,
  onDragOverPos,
  onDropPos,
  onDragEnd,
  onToggleFold,
  soloInFront,
  onToggleSolo,
  onToggleMute,
  gainDb,
  onPreviewGainDb,
  onChangeGainDb,
}: ArrangerBandHeaderProps) {
  return (
    <div
      className={classes.name}
      role="rowheader"
      data-drop-pos={dropPos}
      draggable={writable}
      style={{ paddingLeft: `${0.35 + band.depth * 0.9}rem` }}
      onClick={onSelect}
      onDragStart={(event) => {
        event.dataTransfer?.setData('text/plain', band.id);
        onDragStart();
      }}
      onDragOver={(event) => {
        if (!writable || !canAcceptDrag(band.id)) {
          return;
        }
        event.preventDefault();
        onDragOverPos(resolveHeaderDropPos(event.currentTarget, event.clientY, true));
      }}
      onDrop={(event) => {
        event.preventDefault();
        onDropPos(resolveHeaderDropPos(event.currentTarget, event.clientY, true));
      }}
      onDragEnd={onDragEnd}
    >
      <button
        type="button"
        className={classes.nameButton}
        aria-label={`${folded ? 'Unfold' : 'Fold'} ${band.name}`}
        data-info={folded ? 'Show its tracks' : 'Hide its tracks'}
        onClick={(event) => {
          event.stopPropagation();
          onToggleFold();
        }}
      >
        {folded ? '▸' : '▾'}
      </button>
      <span className={classes.nameText}>{band.name}</span>
      <SoloButton
        label={`${band.solo ? 'Unsolo' : 'Solo'} ${band.name}`}
        pressed={band.solo}
        inherited={band.inheritedSolo || band.passThroughSolo}
        soloInFront={soloInFront}
        info={
          band.inheritedSolo
            ? 'Soloed via enclosing collection'
            : band.passThroughSolo
              ? 'Passing through a soloed track'
              : band.solo
                ? 'Unsolo this collection (Ctrl/Cmd+click additive, Alt+click solo in front)'
                : 'Exclusive solo this collection (Ctrl/Cmd+click additive, Alt+click solo in front)'
        }
        disabled={!writable}
        onToggle={(_next, event) => {
          onToggleSolo({
            additive: event.ctrlKey || event.metaKey,
            soloInFront: event.altKey,
          });
        }}
      />
      <MuteButton
        label={`${band.mute ? 'Unmute' : 'Mute'} ${band.name}`}
        pressed={band.mute}
        inherited={band.inheritedMute}
        info={
          band.inheritedMute
            ? 'Muted via enclosing collection'
            : band.mute
              ? 'Unmute this collection'
              : 'Mute this collection'
        }
        disabled={!writable}
        onToggle={onToggleMute}
      />
      <VuGainPill
        busId={band.id}
        label={band.name}
        gainDb={gainDb !== undefined ? gainDb : band.gainDb}
        audible={!band.muted}
        compact
        disabled={!writable}
        onPreview={onPreviewGainDb}
        onChange={onChangeGainDb}
      />
    </div>
  );
}

export interface ArrangerLaneHeaderProps {
  lane: ArrangerLane;
  writable: boolean;
  canAcceptDrag: (sourceId: string) => boolean;
  dropPos?: HeaderDropPos;
  colorPopoverOpen: boolean;
  onColorPopoverChange: (opened: boolean) => void;
  onColorToggleClick: () => void;
  onSelectTrackColor: (color: TrackColor | null) => void;
  onSelect: () => void;
  onDoubleClick?: () => void;
  onDragStart: () => void;
  onDragOverPos: (pos: HeaderDropPos) => void;
  onDropPos: (pos: HeaderDropPos) => void;
  onDragEnd: () => void;
  soloInFront?: boolean;
  onToggleSolo: (modifiers: { additive: boolean; soloInFront: boolean }) => void;
  onToggleMute: (next: boolean) => void;
  gainDb?: number | null;
  onPreviewGainDb?: (gainDb: number | null) => void;
  onChangeGainDb: (gainDb: number | null) => void;
}

export function ArrangerLaneHeader({
  lane,
  writable,
  canAcceptDrag,
  dropPos,
  colorPopoverOpen,
  onColorPopoverChange,
  onColorToggleClick,
  onSelectTrackColor,
  onSelect,
  onDoubleClick,
  onDragStart,
  onDragOverPos,
  onDropPos,
  onDragEnd,
  soloInFront,
  onToggleSolo,
  onToggleMute,
  gainDb,
  onPreviewGainDb,
  onChangeGainDb,
}: ArrangerLaneHeaderProps) {
  return (
    <div
      className={classes.name}
      role="rowheader"
      data-drop-pos={dropPos}
      draggable={writable}
      style={{ paddingLeft: `${0.55 + lane.depth * 0.9}rem` }}
      onClick={onSelect}
      onDoubleClick={onDoubleClick}
      onDragStart={(event) => {
        event.dataTransfer?.setData('text/plain', lane.id);
        onDragStart();
      }}
      onDragOver={(event) => {
        if (!writable || !canAcceptDrag(lane.id)) {
          return;
        }
        event.preventDefault();
        onDragOverPos(resolveHeaderDropPos(event.currentTarget, event.clientY, false));
      }}
      onDrop={(event) => {
        event.preventDefault();
        onDropPos(resolveHeaderDropPos(event.currentTarget, event.clientY, false));
      }}
      onDragEnd={onDragEnd}
    >
      <Popover
        opened={colorPopoverOpen}
        onChange={onColorPopoverChange}
        position="right-start"
        withArrow={false}
        shadow="sm"
        withinPortal
        transitionProps={{ duration: 0 }}
      >
        <Popover.Target>
          <button
            type="button"
            className={classes.colorBar}
            aria-label={`Color for ${lane.name}`}
            data-testid={`track-color-${lane.id}`}
            data-color={lane.color ?? 'neutral'}
            data-info="Click to change track color"
            disabled={!writable}
            onClick={(event) => {
              event.stopPropagation();
              if (writable) {
                onColorToggleClick();
              }
            }}
          />
        </Popover.Target>
        <Popover.Dropdown p={6}>
          {colorPopoverOpen && (
            <div
              className={classes.colorGrid}
              role="group"
              aria-label={`Colors for ${lane.name}`}
              onClick={(event) => event.stopPropagation()}
            >
              {TRACK_COLORS.map((hue) => (
                <button
                  key={hue}
                  type="button"
                  className={`${classes.colorSwatch} ${
                    lane.color === hue ? classes.colorSwatchActive : ''
                  }`}
                  aria-label={hue}
                  aria-pressed={lane.color === hue}
                  style={{ '--swatch-color': `var(--mark-${hue})` } as CSSProperties}
                  onClick={() => onSelectTrackColor(hue)}
                />
              ))}
              <button
                type="button"
                className={`${classes.colorSwatch} ${classes.colorNeutral} ${
                  lane.color === null ? classes.colorSwatchActive : ''
                }`}
                aria-label="neutral"
                aria-pressed={lane.color === null}
                title="Neutral"
                onClick={() => onSelectTrackColor(null)}
              />
            </div>
          )}
        </Popover.Dropdown>
      </Popover>
      <span className={classes.nameText}>{lane.name}</span>
      <SoloButton
        label={`${lane.solo ? 'Unsolo' : 'Solo'} ${lane.name}`}
        pressed={lane.solo}
        inherited={lane.inheritedSolo}
        soloInFront={soloInFront}
        info={
          lane.inheritedSolo
            ? 'Soloed via enclosing collection'
            : lane.solo
              ? 'Unsolo this track (Ctrl/Cmd+click additive, Alt+click solo in front)'
              : 'Exclusive solo this track (Ctrl/Cmd+click additive, Alt+click solo in front)'
        }
        disabled={!writable}
        onToggle={(_next, event) => {
          onToggleSolo({
            additive: event.ctrlKey || event.metaKey,
            soloInFront: event.altKey,
          });
        }}
      />
      <MuteButton
        label={`${lane.mute ? 'Unmute' : 'Mute'} ${lane.name}`}
        pressed={lane.mute}
        inherited={lane.inheritedMute}
        info={
          lane.inheritedMute
            ? 'Muted via enclosing collection'
            : lane.mute
              ? 'Unmute this track'
              : 'Mute this track'
        }
        disabled={!writable}
        onToggle={onToggleMute}
      />
      <VuGainPill
        busId={lane.id}
        label={lane.name}
        gainDb={gainDb !== undefined ? gainDb : lane.gainDb}
        audible={!lane.muted}
        disabled={!writable}
        onPreview={onPreviewGainDb}
        onChange={onChangeGainDb}
      />
    </div>
  );
}

export function ArrangerBandRow({
  selected,
  bandRem,
  laneWidth,
  ...headerProps
}: ArrangerBandHeaderProps & {
  selected: boolean;
  bandRem: number;
  laneWidth: number;
}) {
  const { band, folded } = headerProps;
  return (
    <div
      className={`${classes.row} ${classes.band} ${band.muted ? classes.rowMuted : ''}`}
      role="row"
      aria-level={band.depth + 1}
      aria-selected={selected}
      aria-expanded={!folded}
      data-band={band.id}
      style={{ height: `${bandRem}rem` }}
    >
      <ArrangerBandHeader {...headerProps} />
      <div className={classes.lane} style={{ width: laneWidth }} role="gridcell" />
    </div>
  );
}

export function ArrangerToolbar({
  message,
  zoomPercent,
  onResetZoom,
}: {
  message: string;
  zoomPercent: number;
  onResetZoom: () => void;
}) {
  return (
    <div className={classes.bar}>
      <span className={classes.status} role="status" title={message}>
        {message}
      </span>
      <button
        type="button"
        className={classes.zoomReadout}
        data-testid="arranger-zoom"
        aria-label="Reset timeline zoom"
        data-info="Drag ruler vertically to zoom, horizontally to pan, or Ctrl+wheel. Click to reset to 100%."
        onClick={onResetZoom}
      >
        {zoomPercent}%
      </button>
    </div>
  );
}

export function ArrangerRelationLines({
  connectors,
  nameRem,
  width,
}: {
  connectors: readonly { key: string; d: string }[];
  nameRem: number;
  width: number;
}) {
  if (connectors.length === 0) {
    return null;
  }
  return (
    <svg
      className={classes.relations}
      data-testid="arranger-relations"
      aria-hidden
      style={{ left: `${nameRem}rem`, width }}
    >
      {connectors.map((connector) => (
        <path key={connector.key} d={connector.d} data-connector={connector.key} />
      ))}
    </svg>
  );
}

export function ShareLinkIcon() {
  return (
    <svg
      width="10"
      height="10"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      aria-hidden
    >
      <path d="M6.5 9.5 9.5 6.5M7 4.5 8 3.5a3 3 0 0 1 4.2 4.2L11 8.8M9 11.5 8 12.5a3 3 0 0 1-4.2-4.2L5 7.2" />
    </svg>
  );
}

/** Muted data-block dots icon for non-alias W-79 shared data-blocks (distinct from Alias chain-link). */
export function SharedDataIcon() {
  return (
    <svg
      width="10"
      height="10"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      style={{ opacity: 0.72 }}
      aria-hidden
    >
      <rect x="4" y="4" width="16" height="16" rx="2" />
      <circle cx="8.5" cy="14.5" r="1.5" fill="currentColor" stroke="none" />
      <circle cx="12" cy="9.5" r="1.5" fill="currentColor" stroke="none" />
      <circle cx="15.5" cy="12" r="1.5" fill="currentColor" stroke="none" />
    </svg>
  );
}

/**
 * Header badge for an Arranger block (W-121 & W-79):
 * - Linked Alias -> clean small chain-link icon (never shows a second shared-data badge).
 * - Non-alias shared data-block -> muted data-block dots icon alongside the W-79 sibling highlight.
 */
export function ArrangerBlockLinkBadge({
  objectId,
  blocks,
  byId,
  share,
  shareText,
}: {
  objectId: string;
  blocks: readonly StoredDataBlock[];
  byId: ReadonlyMap<string, StoredDataBlock>;
  share: SharedData | undefined;
  shareText: string | undefined;
}) {
  const data = objectDataOf(byId.get(objectId));
  const sourceId = data?.sourceObjectRef?.id;
  if (sourceId) {
    const sourceName = byId.get(sourceId)?.name ?? 'Library Object';
    const uses = aliasesOfSource(blocks, sourceId).length;
    const tip = `Alias of ${sourceName} (${uses} ${uses === 1 ? 'use' : 'uses'}). Shared data, modifiers, register and mapping.`;
    return (
      <span
        className={classes.shares}
        data-testid="arranger-alias-badge"
        data-info={tip}
        title={tip}
      >
        <ShareLinkIcon />
        <span>{uses}</span>
      </span>
    );
  }
  if (share !== undefined) {
    return (
      <span
        className={classes.shares}
        data-testid="arranger-shares"
        data-info={shareText}
        title={shareText}
      >
        <SharedDataIcon />
        <span>{share.count}</span>
      </span>
    );
  }
  return null;
}

export function ArrangerObjectContextMenu({
  opened,
  anchor,
  objectId,
  blocks,
  writable,
  muted,
  hasData = false,
  newEnv,
  onCommit,
  onReport,
  onClose,
  onDuplicate,
  onFitToData,
  onToggleMute,
  onDelete,
}: {
  opened: boolean;
  anchor: { x: number; y: number } | null;
  objectId: string | null;
  blocks: readonly StoredDataBlock[];
  writable: boolean;
  muted: boolean;
  hasData?: boolean;
  newEnv: () => OpEnv;
  onCommit: (run: (list: readonly StoredDataBlock[]) => SceneOpResult) => SceneOpResult;
  onReport: (result: SceneOpResult) => SceneOpResult;
  onClose: () => void;
  onDuplicate: (linked: boolean) => void;
  onFitToData?: () => void;
  onToggleMute: () => void;
  onDelete: () => void;
}) {
  const objData = objectId ? objectDataOf(blocks.find((b) => b.id === objectId)) : null;
  const sourceId = objData?.sourceObjectRef?.id ?? null;
  const isAlias = sourceId !== null;
  const libraryItems = libraryObjectsOf(blocks);
  const packetItems = blocks.filter(isPacketBlock);

  return (
    <Menu
      opened={opened}
      onClose={onClose}
      position="bottom-start"
      withinPortal
      transitionProps={{ duration: 0 }}
    >
      <Menu.Target>
        <span
          className={classes.menuAnchor}
          aria-hidden
          style={{ left: anchor?.x ?? 0, top: anchor?.y ?? 0 }}
        />
      </Menu.Target>
      <Menu.Dropdown>
        {isAlias ? (
          <>
            <Menu.Item disabled={!writable} onClick={() => onDuplicate(false)}>
              Duplicate Alias
            </Menu.Item>
            <Menu.Item
              disabled={!writable || !objectId}
              onClick={() =>
                objectId && onReport(onCommit((list) => makeUnique(list, newEnv(), objectId)))
              }
            >
              Make Unique
            </Menu.Item>
            <Menu.Item
              disabled={!writable || !objectId}
              onClick={() => objectId && onReport(onCommit((list) => fitToSource(list, objectId)))}
            >
              Fit to source
            </Menu.Item>
            {libraryItems.length > 1 && objectId && (
              <>
                <Menu.Divider />
                <Menu.Label>Swap source</Menu.Label>
                {libraryItems
                  .filter((lib) => lib.id !== sourceId)
                  .slice(0, 8)
                  .map((lib) => (
                    <Menu.Item
                      key={lib.id}
                      disabled={!writable}
                      onClick={() =>
                        onReport(onCommit((list) => setAliasSource(list, objectId, lib.id)))
                      }
                    >
                      {lib.name}
                    </Menu.Item>
                  ))}
              </>
            )}
          </>
        ) : (
          <>
            <Menu.Item disabled={!writable} onClick={() => onDuplicate(false)}>
              Duplicate Object
            </Menu.Item>
            <Menu.Item disabled={!writable} onClick={() => onDuplicate(true)}>
              Duplicate Linked
            </Menu.Item>
            <Menu.Item
              disabled={!writable || !objectId}
              onClick={() =>
                objectId && onReport(onCommit((list) => addToLibrary(list, newEnv(), objectId)))
              }
            >
              Add to Library
            </Menu.Item>
            {onFitToData && (
              <Menu.Item disabled={!writable || !hasData} onClick={onFitToData}>
                Fit to data
              </Menu.Item>
            )}
            {packetItems.length > 0 && objectId && (
              <>
                <Menu.Divider />
                <Menu.Label>Swap data-block</Menu.Label>
                {packetItems
                  .filter((pkt) => pkt.id !== objData?.primaryDataRef?.id)
                  .slice(0, 8)
                  .map((pkt) => (
                    <Menu.Item
                      key={pkt.id}
                      disabled={!writable}
                      onClick={() =>
                        onReport(
                          onCommit((list) =>
                            setPrimaryDataWithFit(list, objectId, pkt.id, { fitDuration: true })
                          )
                        )
                      }
                    >
                      {pkt.name}
                    </Menu.Item>
                  ))}
              </>
            )}
          </>
        )}
        <Menu.Divider />
        <Menu.Item disabled={!writable} onClick={onToggleMute}>
          {muted ? 'Unmute' : 'Mute'}
        </Menu.Item>
        <Menu.Item color="red" disabled={!writable} onClick={onDelete}>
          Delete
        </Menu.Item>
      </Menu.Dropdown>
    </Menu>
  );
}
