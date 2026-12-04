import { MuteButton } from '../../../ui';
import { useAudioEngine } from '../audio/AudioEngineProvider';
import { useDeskSelector } from '../desk';
import { setMasterGainDb, setMasterMute } from '../scene/sceneOps';
import { MASTER_SELECTION_ID } from '../scene/sceneSession';
import { sceneDataOf } from '../scene/sceneTypes';
import { useSceneActions, useSceneWritable } from './ScenePanels';
import { VuGainPill } from './VuGainPill';
import classes from './ArrangerPanel.module.css';

export const MASTER_ROW_ID = MASTER_SELECTION_ID;

/** The last Arranger row: the scene's master (name, Mute, Gain). It holds no clips and takes no drops. */
export function ArrangerMasterRow({
  sceneId,
  selected,
  laneWidth,
  onSelect,
  onDoubleClick,
}: {
  sceneId: string;
  selected: boolean;
  laneWidth: number;
  onSelect: () => void;
  /** Selects the master and opens its device chain, like a track header. */
  onDoubleClick?: () => void;
}) {
  const writable = useSceneWritable();
  const editor = useSceneActions();
  const engine = useAudioEngine();
  const master = useDeskSelector((snapshot) =>
    sceneDataOf(snapshot.allDataBlocks.find((block) => block.id === sceneId))
  );
  const mute = master?.masterMute ?? false;
  const gainDb = master?.masterGainDb === undefined ? 0 : master.masterGainDb;
  return (
    <div
      className={`${classes.row} ${mute ? classes.rowMuted : ''}`}
      role="row"
      aria-selected={selected}
      data-master-row
    >
      <div
        className={classes.name}
        role="rowheader"
        onClick={onSelect}
        onDoubleClick={onDoubleClick}
      >
        <span className={classes.nameText}>Master</span>
        <MuteButton
          label={`${mute ? 'Unmute' : 'Mute'} Master`}
          pressed={mute}
          info={mute ? 'Unmute the master' : 'Mute the master'}
          disabled={!writable}
          onToggle={(next) => editor.commit((list) => setMasterMute(list, sceneId, next))}
        />
        {/* The same gain pill (and meter) as every track row (ArrangerTrackHeader.tsx). */}
        <VuGainPill
          busId={MASTER_ROW_ID}
          label="Master"
          gainDb={gainDb}
          audible={!mute}
          disabled={!writable}
          onPreview={(next) => engine?.setMasterGainDb?.(next)}
          onChange={(next) =>
            editor.commit((list) => setMasterGainDb(list, sceneId, next), 'master:gain')
          }
        />
      </div>
      <div
        className={classes.lane}
        style={{ width: laneWidth }}
        role="gridcell"
        onDragOver={(event) => event.preventDefault()}
        onDrop={(event) => {
          event.preventDefault();
          event.stopPropagation();
        }}
      />
    </div>
  );
}
