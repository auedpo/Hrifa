import { MuteButton } from '../../../ui';
import type { OutlinerMasterRow } from '../scene/outlinerRows';
import { TRACK_COLOR, TrackIcon } from './PropertiesTabs';
import classes from './ScenePanels.module.css';

/**
 * The Outliner's last row: the scene's master, drawn like a Track row (same classes, icon and Mute). It is
 * selectable only: no drag, no rename, no delete, no solo, and nothing nests under it.
 */
export function OutlinerMasterRowView({
  row,
  selected,
  writable,
  onSelect,
  onMute,
}: {
  row: OutlinerMasterRow;
  selected: boolean;
  writable: boolean;
  onSelect(): void;
  onMute(): void;
}) {
  return (
    <div
      className={`${classes.row} ${row.mute ? classes.rowMuted : ''}`}
      role="treeitem"
      aria-level={1}
      aria-selected={selected}
      style={{ paddingLeft: '0.25rem' }}
      tabIndex={-1}
      draggable={false}
      data-master-row
      onClick={onSelect}
    >
      <span className={classes.toggle} aria-hidden />
      <span className={classes.glyphIcon} style={TRACK_COLOR} aria-hidden>
        <TrackIcon size={12} />
      </span>
      <span className={classes.rowName}>{row.name}</span>
      <span className={classes.rowData} />
      <MuteButton
        tabIndex={-1}
        disabled={!writable}
        pressed={row.mute}
        label="Mute Master"
        info={row.mute ? 'Unmute the master' : 'Mute the master'}
        onToggle={onMute}
      />
    </div>
  );
}
