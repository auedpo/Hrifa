import type { CSSProperties } from 'react';
import { Popover } from '@mantine/core';
import { MuteButton, SoloButton } from '../../../ui';
import type { ArrangerBand, ArrangerLane } from '../scene/arrangerLanes';
import { TRACK_COLORS, type TrackColor } from '../scene/sceneTypes';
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
  onToggleSolo: (exclusive: boolean) => void;
  onToggleMute: (next: boolean) => void;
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
  onToggleSolo,
  onToggleMute,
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
        info={
          band.inheritedSolo
            ? 'Soloed via enclosing collection'
            : band.passThroughSolo
              ? 'Passing through a soloed track'
              : band.solo
                ? 'Unsolo this collection (Ctrl/Cmd+click for exclusive)'
                : 'Solo this collection (Ctrl/Cmd+click for exclusive)'
        }
        disabled={!writable}
        onToggle={(_next, event) => {
          const exclusive = event.ctrlKey || event.metaKey;
          onToggleSolo(exclusive);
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
        gainDb={band.gainDb}
        audible={!band.muted}
        compact
        disabled={!writable}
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
  onDragStart: () => void;
  onDragOverPos: (pos: HeaderDropPos) => void;
  onDropPos: (pos: HeaderDropPos) => void;
  onDragEnd: () => void;
  onToggleSolo: (exclusive: boolean) => void;
  onToggleMute: (next: boolean) => void;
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
  onDragStart,
  onDragOverPos,
  onDropPos,
  onDragEnd,
  onToggleSolo,
  onToggleMute,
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
        info={
          lane.inheritedSolo
            ? 'Soloed via enclosing collection'
            : lane.solo
              ? 'Unsolo this track (Ctrl/Cmd+click for exclusive)'
              : 'Solo this track (Ctrl/Cmd+click for exclusive)'
        }
        disabled={!writable}
        onToggle={(_next, event) => {
          const exclusive = event.ctrlKey || event.metaKey;
          onToggleSolo(exclusive);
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
        gainDb={lane.gainDb}
        audible={!lane.muted}
        disabled={!writable}
        onChange={onChangeGainDb}
      />
    </div>
  );
}
