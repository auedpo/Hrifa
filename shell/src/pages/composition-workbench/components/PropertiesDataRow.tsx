import { Menu } from '@mantine/core';
import { Button, DuplicateCopyIcon, UnlinkIcon } from '../../../ui';
import { useCompositionSettingsSelector } from '../compositionSettings';
import { useDataBlockOpsActions } from '../dataBlockOps';
import { dataBlockTypes } from '../dataBlocks/registry';
import { NOTES_TYPE_ID } from '../dataBlocks/types/notes';
import { RHYTHM_TYPE_ID } from '../dataBlocks/types/rhythm';
import { barQuarters } from '../meterTime';
import { makeUnique } from '../scene/libraryOps';
import {
  createAndLinkDataBlock,
  setPrimaryDataWithFit,
  type QuickDataBlockTypeId,
} from '../scene/objectCreationOps';
import { setPrimaryData } from '../scene/sceneOps';
import { DataBlockMenu } from './DataBlockMenu';
import { useOpenDataBlock } from './OpenDataBlockContext';
import type { ObjectSelection } from './propertiesObjectData';
import { SharedAliasStrip } from './PropertiesObjectExtras';
import { RenameField, type PropertiesApply } from './PropertiesShared';
import { IdRow, TabIcon } from './PropertiesTabs';
import { newSceneEnv, useSceneActions } from './SceneEditorContext';
import tabsClasses from './PropertiesTabs.module.css';

const PACKET_TYPE_IDS = () =>
  dataBlockTypes()
    .filter((type) => type.payload === 'packet')
    .map((type) => type.id);

/** The shared-Object banner of an alias, or nothing. */
export function AliasStrip({
  sel,
  deskReason,
  apply,
}: {
  sel: ObjectSelection;
  deskReason: string | null;
  apply: PropertiesApply;
}) {
  if (!sel.isAlias || !sel.sourceBlock) {
    return null;
  }
  return (
    <SharedAliasStrip
      uses={sel.aliasUses.length}
      disabled={deskReason !== null}
      onMakeUnique={() => apply((list) => makeUnique(list, newSceneEnv(), sel.id))}
    />
  );
}

/** Why a field of the selected object cannot be edited (the desk, or no object selected), or null. */
export function objectLock(sel: ObjectSelection, deskReason: string | null, what: string) {
  return deskReason ?? (sel.object ? null : `Nothing selected has a ${what}.`);
}

/** The data-block row of an object: the picker, its name, the user count, New or duplicate, and Unlink. */
export function PrimaryDataIdRow({
  sel,
  indented,
  deskReason,
  apply,
  setMessage,
}: {
  sel: ObjectSelection;
  indented: boolean;
  deskReason: string | null;
  apply: PropertiesApply;
  setMessage: (text: string) => void;
}) {
  const { primary, mine, users, effectiveObject, sharedTargetId } = sel;
  const editor = useSceneActions();
  const ops = useDataBlockOpsActions();
  const openDataBlock = useOpenDataBlock();
  const meter = useCompositionSettingsSelector((settings) => settings.transport.meter);
  const subdivision = useCompositionSettingsSelector(
    (settings) => settings.transport.subdivision ?? null
  );
  const lock = (what: string) => objectLock(sel, deskReason, what);
  const unlinkReason =
    lock('data') ?? (effectiveObject?.primaryDataRef ? null : 'Already an Empty.');
  const row = (
    <IdRow
      tab="data"
      picker={
        <DataBlockMenu
          spec={{ accepts: PACKET_TYPE_IDS() }}
          label={
            <span className={tabsClasses.tabTint}>
              <TabIcon tab="data" />
            </span>
          }
          ariaLabel="Data"
          info="Browse data to be linked. Fits duration to data (Alt-click to keep current duration). None is an Empty: silent."
          selectedId={primary?.id ?? null}
          disabledReason={lock('data')}
          onPick={(pickRow, pickOpts) =>
            apply((list) =>
              setPrimaryDataWithFit(list, sharedTargetId, pickRow.block.id, {
                fitDuration: !pickOpts?.altKey,
              })
            )
          }
        />
      }
    >
      <div className={tabsClasses.idname}>
        <RenameField
          targetId={primary?.id}
          name={primary?.name ?? ''}
          disabled={deskReason !== null}
          ariaLabel={indented ? 'Data-block name' : 'Name'}
          apply={apply}
        />
      </div>
      <Button
        variant="default"
        aria-label="Make single user"
        disabled={!primary || !mine || deskReason !== null || users.length < 2}
        data-info={
          users.length < 2
            ? 'Only one place uses this data-block, so it is already single user.'
            : 'Make single user: give this object its own copy, named as a variation. The other places keep the original.'
        }
        onClick={() => {
          if (primary && mine) {
            const result = ops.makeSingleUser(primary.id, mine);
            setMessage(result.ok ? '' : result.error);
          }
        }}
      >
        {primary ? users.length : 0}
      </Button>
      {primary ? (
        <Button
          variant="default"
          aria-label="New"
          disabled={!mine || deskReason !== null}
          data-info="Duplicate this data-block and use the copy here. The other places keep the original."
          onClick={() => {
            if (mine) {
              const result = ops.makeSingleUser(primary.id, mine);
              setMessage(result.ok ? '' : result.error);
            }
          }}
        >
          <DuplicateCopyIcon />
        </Button>
      ) : (
        <Menu position="bottom-end" withinPortal transitionProps={{ duration: 0 }}>
          <Menu.Target>
            <Button
              variant="default"
              aria-label="New data-block"
              disabled={lock('data') !== null}
              data-info={
                lock('data') ?? 'Create a fresh data-block and link it to this Empty object.'
              }
            >
              New ▾
            </Button>
          </Menu.Target>
          <Menu.Dropdown>
            {(
              [
                [NOTES_TYPE_ID, 'New Notes'],
                [RHYTHM_TYPE_ID, 'New Rhythm'],
              ] as [QuickDataBlockTypeId, string][]
            ).map(([typeId, label]) => (
              <Menu.Item
                key={typeId}
                onClick={() => {
                  const result = editor.commit((list) =>
                    createAndLinkDataBlock(list, newSceneEnv(), sharedTargetId, typeId, {
                      duration: barQuarters(meter),
                      timeSignature: meter,
                      subdivision,
                    })
                  );
                  setMessage(result.ok ? '' : result.error);
                  if (result.ok && result.created[0]) {
                    openDataBlock?.(result.created[0]);
                  }
                }}
              >
                {label}
              </Menu.Item>
            ))}
          </Menu.Dropdown>
        </Menu>
      )}
      <Button
        variant="default"
        aria-label="Unlink"
        disabled={unlinkReason !== null}
        data-info={unlinkReason ?? 'Unlink: the object becomes an Empty.'}
        onClick={() => apply((list) => setPrimaryData(list, sharedTargetId, null))}
      >
        <UnlinkIcon />
      </Button>
    </IdRow>
  );
  return indented ? <div style={{ paddingLeft: '1.1rem' }}>{row}</div> : row;
}
