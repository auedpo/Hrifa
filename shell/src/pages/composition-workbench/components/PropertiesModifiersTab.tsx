import { AliasStrip } from './PropertiesDataRow';
import { ModifiersSection } from './PropertiesModifiersSection';
import { useObjectSelection } from './propertiesObjectData';
import { useTabActions } from './PropertiesShared';
import { PathLine } from './PropertiesTabs';
import type { PropertiesTarget } from './propertiesTarget';

/** The Modifiers tab: the selected object's modifier chain. Mounted only while it shows. */
export function PropertiesModifiersTab({ target }: { target: PropertiesTarget }) {
  const sel = useObjectSelection(target.sceneId, false);
  const { apply, deskReason } = useTabActions(target.selectedId);
  return (
    <>
      <PathLine
        steps={[
          { tab: 'object', name: sel.selected?.name ?? '' },
          { tab: 'modifiers', name: 'Modifiers' },
        ]}
      />
      <AliasStrip sel={sel} deskReason={deskReason} apply={apply} />
      {sel.effectiveObject && (
        <ModifiersSection
          objectId={sel.sharedTargetId}
          modifiers={sel.effectiveObject.modifiers}
          blocks={sel.blocks}
          deskReason={deskReason}
          apply={apply}
        />
      )}
    </>
  );
}
