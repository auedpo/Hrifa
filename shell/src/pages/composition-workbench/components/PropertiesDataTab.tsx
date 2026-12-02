import { Collapse, Text, UnstyledButton } from '@mantine/core';
import { Button, Row, Section, SectionGroup } from '../../../ui';
import { useCompositionSettingsSelector } from '../compositionSettings';
import { writeSceneSession as updateSceneSession } from '../scene/sceneSession';
import { useOpenDataBlock } from './OpenDataBlockContext';
import { AliasStrip, PrimaryDataIdRow } from './PropertiesDataRow';
import { useObjectSelection } from './propertiesObjectData';
import { useTabActions } from './PropertiesShared';
import { PathLine } from './PropertiesTabs';
import type { PropertiesTarget } from './propertiesTarget';
import { UsersTable } from './UsersTable';
import classes from './ScenePanels.module.css';

/**
 * The Data tab: the object's data-block row, Edit data and the users table. It reads the object view and
 * who uses the data-block. Mounted only while it shows.
 */
export function PropertiesDataTab({ target }: { target: PropertiesTarget }) {
  const sel = useObjectSelection(target.sceneId, true);
  const { primary, users, userRows, usersOpen, selected, id } = sel;
  const { apply, setMessage, deskReason } = useTabActions(target.selectedId);
  const meter = useCompositionSettingsSelector((settings) => settings.transport.meter);
  const openDataBlock = useOpenDataBlock();
  const editDataReason =
    deskReason ??
    (!primary
      ? 'There is no data to edit: this object is an Empty.'
      : !openDataBlock
        ? 'The Data-block editor is not available here.'
        : null);
  return (
    <>
      <PathLine
        steps={[
          { tab: 'object', name: selected?.name ?? '' },
          { tab: 'data', name: primary?.name ?? 'None' },
        ]}
      />
      <AliasStrip sel={sel} deskReason={deskReason} apply={apply} />
      <PrimaryDataIdRow
        sel={sel}
        indented={false}
        deskReason={deskReason}
        apply={apply}
        setMessage={setMessage}
      />
      <Button
        variant="default"
        aria-label="Edit data"
        disabled={editDataReason !== null}
        data-info={editDataReason ?? 'Edit data: open this data-block in the Data-block editor.'}
        onClick={() => {
          if (primary && openDataBlock) {
            openDataBlock(primary.id);
          }
        }}
      >
        Edit data
      </Button>
      <SectionGroup>
        <Section heading="Users" collapsible defaultOpen>
          <Row name="Used by">
            {primary ? (
              <UnstyledButton
                className={`${classes.grow} ${classes.usersToggle}`}
                aria-expanded={usersOpen}
                aria-controls="users-table"
                data-info={
                  usersOpen
                    ? 'Hide the list of what uses this data-block.'
                    : 'Show the list of what uses this data-block.'
                }
                onClick={() => updateSceneSession({ usersOpen: !usersOpen })}
              >
                <span className={classes.usersCaret} aria-hidden>
                  {usersOpen ? '▾' : '▸'}
                </span>
                {`Used by ${users.length}`}
              </UnstyledButton>
            ) : (
              <Text c="dimmed" className={classes.grow}>
                No data
              </Text>
            )}
          </Row>
          {primary && (
            <Collapse expanded={usersOpen} transitionDuration={0}>
              <UsersTable
                id="users-table"
                rows={userRows}
                meter={meter}
                currentId={id}
                onSelect={(rowId) => updateSceneSession({ selectedId: rowId })}
              />
            </Collapse>
          )}
        </Section>
      </SectionGroup>
    </>
  );
}
