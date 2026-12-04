import type { ComponentType } from 'react';
// Importing an editor or properties component registers it (`registerDataBlockEditor` /
// `registerDataBlockProperties`), so every built-in panel is imported here.
import './components/NotesEditor';
import './components/NotesPropertiesPanel';
import './components/RhythmPropertiesPanel';
import './components/RhythmRollEditor';
import './components/SequenceEditor';
import type { PacketBlock } from './dataBlock';
import {
  dataBlockEditorOf,
  dataBlockPropertiesOf,
  type DataBlockEditorProps,
  type DataBlockPropertiesProps,
} from './dataBlockTypes';

export type { DataBlockEditorProps, DataBlockPropertiesProps };

/**
 * The editor for a data-block, or undefined when there is none yet. The lookup lives in the data-block-type
 * registry (`dataBlockTypes.ts`): a type names an `editorId`, and `registerDataBlockEditor` binds it.
 */
export function dataBlockEditorFor(
  dataBlock: PacketBlock
): ComponentType<DataBlockEditorProps> | undefined {
  return dataBlockEditorOf(dataBlock);
}

/**
 * The inspector properties panel for a data-block, or undefined when its type declares none.
 */
export function dataBlockPropertiesFor(
  dataBlock: PacketBlock
): ComponentType<DataBlockPropertiesProps> | undefined {
  return dataBlockPropertiesOf(dataBlock);
}
