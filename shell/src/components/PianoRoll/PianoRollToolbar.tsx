import { Group, Text } from '@mantine/core';
import { ActionIcon, Button, Switch } from '../../ui';
import type { PianoRollViewState } from './model';
import classes from './PianoRoll.module.css';

export interface PianoRollToolbarProps {
  pickPitchHint?: string;
  showToolbar: boolean;
  playheadDefined: boolean;
  followPlayback: boolean;
  onFitNotes: () => void;
  onZoomTime: (factor: number) => void;
  onZoomPitch: (factor: number) => void;
  onCenterPlayhead: () => void;
  onChangeView: (patch: Partial<PianoRollViewState>) => void;
}

export function PianoRollToolbar({
  pickPitchHint,
  showToolbar,
  playheadDefined,
  followPlayback,
  onFitNotes,
  onZoomTime,
  onZoomPitch,
  onCenterPlayhead,
  onChangeView,
}: PianoRollToolbarProps) {
  return (
    <>
      {pickPitchHint !== undefined && (
        <div className={classes.pickBanner} role="status" data-testid="roll-pick-banner">
          {pickPitchHint}
        </div>
      )}
      {showToolbar && (
        <Group justify="space-between" gap="xs" className={classes.toolbar}>
          <Group gap={4} wrap="nowrap">
            <Button size="compact-xs" variant="default" onClick={onFitNotes}>
              Fit notes
            </Button>
            <ActionIcon
              size="xs"
              variant="default"
              aria-label="Zoom out in time"
              onClick={() => onZoomTime(0.8)}
            >
              −
            </ActionIcon>
            <Text size="xs" ff="monospace" className={classes.zoomReadout}>
              Time
            </Text>
            <ActionIcon
              size="xs"
              variant="default"
              aria-label="Zoom in in time"
              onClick={() => onZoomTime(1.25)}
            >
              +
            </ActionIcon>
            <ActionIcon
              size="xs"
              variant="default"
              aria-label="Zoom out in pitch"
              onClick={() => onZoomPitch(0.8)}
            >
              −
            </ActionIcon>
            <Text size="xs" ff="monospace" className={classes.zoomReadout}>
              Pitch
            </Text>
            <ActionIcon
              size="xs"
              variant="default"
              aria-label="Zoom in in pitch"
              onClick={() => onZoomPitch(1.25)}
            >
              +
            </ActionIcon>
          </Group>
          <Group gap="xs" wrap="nowrap">
            <Button
              size="compact-xs"
              variant="subtle"
              disabled={!playheadDefined}
              onClick={onCenterPlayhead}
            >
              Center playhead
            </Button>
            <Switch
              size="xs"
              label="Follow playback"
              checked={followPlayback}
              onChange={(event) => onChangeView({ followPlayback: event.currentTarget.checked })}
            />
          </Group>
        </Group>
      )}
    </>
  );
}
