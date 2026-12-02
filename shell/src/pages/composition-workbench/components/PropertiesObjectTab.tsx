import { useCallback } from 'react';
import { Text } from '@mantine/core';
import {
  Button,
  MuteButton,
  Row,
  ScrubNumber,
  Section,
  SectionGroup,
  SegmentedControl,
  Select,
} from '../../../ui';
import { useCompositionSettingsSelector } from '../compositionSettings';
import { useDeskSelector } from '../desk';
import { rational } from '../musicalTime';
import { formatMidicents } from '../pitch';
import { fitToSource } from '../scene/libraryOps';
import { fitObjectToData } from '../scene/objectCreationOps';
import type { SceneEvaluationResult } from '../scene/SceneEvaluationContext';
import {
  setMapping,
  setMute,
  setParent,
  setRegisterMapping,
  setRegisterSpan,
  setTimeSpan,
} from '../scene/sceneOps';
import type { ObjectMapping, RegisterMapping } from '../scene/sceneTypes';
import { deepEqualData } from '../scene/sceneViews';
import { useSceneEvaluationSlice } from '../scene/useScenePlayback';
import { PositionScrub } from './PositionScrub';
import { AliasStrip, objectLock, PrimaryDataIdRow } from './PropertiesDataRow';
import { useObjectSelection } from './propertiesObjectData';
import { DuplicateSection } from './PropertiesObjectExtras';
import { RenameField, useTabActions } from './PropertiesShared';
import { IdRow, PathLine } from './PropertiesTabs';
import { propertiesPathSteps, type PropertiesTarget } from './propertiesTarget';
import classes from './ScenePanels.module.css';

const MAPPING_OPTIONS: { value: ObjectMapping; label: string }[] = [
  { value: 'loop', label: 'Loop' },
  { value: 'stretch', label: 'Stretch' },
  { value: 'one-shot', label: 'One-shot' },
];

/** The top of the stored register span (midicents), the Object default. */
const REGISTER_MAX_MC = 12700;

const REGISTER_OPTIONS: { value: RegisterMapping; label: string }[] = [
  { value: 'show', label: 'Show' },
  { value: 'filter', label: 'Filter' },
  { value: 'fold', label: 'Fold' },
];

const NONE = '__none__';

/**
 * The Object tab: placement, register, playback and duplicate of the selected object. It reads the object
 * view, the meter, the notation and the object's realization, and never the audio mix (Master Gain, a track's
 * Insert FX). Mounted only while it shows.
 */
export function PropertiesObjectTab({ target }: { target: PropertiesTarget }) {
  const { sceneId, selectedId } = target;
  const sel = useObjectSelection(sceneId, false);
  const { blocks, rows, selected, object, id, isLibrary, isAlias, effectiveObject } = sel;
  const { sourceBlock, sharedTargetId, primary, libraryAliases } = sel;
  const { apply, setMessage, deskReason } = useTabActions(selectedId);
  const meter = useCompositionSettingsSelector((settings) => settings.transport.meter);
  const notation = useCompositionSettingsSelector((settings) => settings.notation);
  const notationRoot = useCompositionSettingsSelector((settings) => settings.notationRoot);
  const steps = useDeskSelector(
    (snapshot) => propertiesPathSteps(snapshot.allDataBlocks, sceneId, selectedId ?? null),
    deepEqualData
  );
  // Only the selected object's realization (register counts, range) is drawn: a tempo change builds a new
  // evaluation with the same realization and redraws nothing.
  const selectRealization = useCallback(
    (evaluation: SceneEvaluationResult | null) => evaluation?.objects[selectedId ?? ''],
    [selectedId]
  );
  const realization = useSceneEvaluationSlice(blocks, sceneId, selectRealization, deepEqualData);
  const lock = (what: string) => objectLock(sel, deskReason, what);

  const parentOptions = [
    { value: NONE, label: 'None' },
    ...rows
      .filter((row) => row.kind === 'object' && row.id !== id)
      .map((row) => ({ value: row.id, label: row.name })),
  ];

  const range = realization?.range ?? null;
  const rangeSummary = range
    ? `${formatMidicents(range.lowMc, notation, notationRoot)}–${formatMidicents(range.highMc, notation, notationRoot)}`
    : undefined;
  /**
   * Midicents on a ScrubNumber (UI-RULES: numeric fields are scrub boxes). Each end is clamped by the
   * other, so Low can never pass High and no edit is refused.
   */
  const registerField = (label: string, key: 'lowMc' | 'highMc', info: string) => {
    const span = effectiveObject?.registerSpan ?? { lowMc: 0, highMc: REGISTER_MAX_MC };
    return (
      <div className={classes.grow} data-info={lock('register') ?? info}>
        <ScrubNumber
          aria-label={label}
          value={span[key]}
          step={100}
          clamp={key === 'lowMc' ? [0, span.highMc] : [span.lowMc, REGISTER_MAX_MC]}
          defaultValue={key === 'lowMc' ? 0 : REGISTER_MAX_MC}
          disabled={lock('register') !== null}
          onChange={(value) => {
            const next = { ...span, [key]: Math.round(value) };
            apply(
              (list) => setRegisterSpan(list, sharedTargetId, next.lowMc, next.highMc),
              `${sharedTargetId}:register:${key}`
            );
          }}
        />
      </div>
    );
  };

  return (
    <>
      <PathLine steps={steps} />
      <AliasStrip sel={sel} deskReason={deskReason} apply={apply} />
      <IdRow tab="object">
        <RenameField
          targetId={selected?.id}
          name={selected?.name ?? ''}
          disabled={deskReason !== null}
          apply={apply}
        />
      </IdRow>
      <PrimaryDataIdRow
        sel={sel}
        indented
        deskReason={deskReason}
        apply={apply}
        setMessage={setMessage}
      />
      <SectionGroup>
        <Section heading={isLibrary ? 'Library Defaults' : 'Placement'} collapsible defaultOpen>
          {!isLibrary && (
            <>
              <Row name="Track">
                <Text
                  className={classes.grow}
                  data-info="The track this object sits on. Drag it onto another track to move it."
                >
                  {(object?.trackRef && blocks.find((b) => b.id === object.trackRef?.id)?.name) ||
                    'None'}
                </Text>
              </Row>
              <Row name="Parent">
                <Select
                  className={classes.grow}
                  aria-label="Parent"
                  allowDeselect={false}
                  disabled={lock('parent') !== null}
                  data-info={
                    lock('parent') ??
                    'Place this object relative to another object. Its start is then counted from the parent start.'
                  }
                  data={parentOptions}
                  value={
                    object?.parentRef && parentOptions.some((o) => o.value === object.parentRef?.id)
                      ? object.parentRef.id
                      : NONE
                  }
                  onChange={(value) =>
                    apply((list) =>
                      setParent(list, id, value === null || value === NONE ? null : value)
                    )
                  }
                  comboboxProps={{ transitionProps: { duration: 0 } }}
                />
              </Row>
              <Row name="Start">
                <PositionScrub
                  aria-label="Start"
                  className={classes.grow}
                  kind="position"
                  meter={meter}
                  value={object?.timeSpan.start ?? rational(0)}
                  defaultValue={rational(0)}
                  disabled={lock('start') !== null}
                  info={
                    lock('start') ??
                    `Start as bar.beat.tick.% in ${meter}, counted from the parent start (or the scene start). Drag a part, or type 2, 1.3.5 or 1/4n.`
                  }
                  onError={setMessage}
                  onCommit={(start) =>
                    apply((list) => setTimeSpan(list, id, { start }), `${id}:start`)
                  }
                />
              </Row>
            </>
          )}
          <Row name="Duration">
            <PositionScrub
              aria-label="Duration"
              className={classes.grow}
              kind="length"
              meter={meter}
              value={object?.timeSpan.duration ?? rational(4)}
              defaultValue={rational(4)}
              disabled={lock('duration') !== null}
              info={
                lock('duration') ??
                `Length as bars.beats.ticks.% in ${meter}. Drag a part, or type 2, 0.1.2 or 1/4b.`
              }
              onError={setMessage}
              onCommit={(duration) =>
                apply((list) => setTimeSpan(list, id, { duration }), `${id}:duration`)
              }
            />
            {isAlias ? (
              <Button
                variant="default"
                aria-label="Fit to source"
                disabled={lock('duration') !== null || !sourceBlock}
                data-info={
                  lock('duration') ??
                  'Reset this alias duration to match its Library Object default length.'
                }
                onClick={() => apply((list) => fitToSource(list, id))}
              >
                Fit to source
              </Button>
            ) : (
              <Button
                variant="default"
                aria-label="Fit to data"
                disabled={lock('duration') !== null || !primary}
                data-info={
                  lock('duration') ??
                  (!primary
                    ? 'Link a data-block first to fit duration.'
                    : 'Resize this object to match its linked data-block length.')
                }
                onClick={() => apply((list) => fitObjectToData(list, id))}
              >
                Fit
              </Button>
            )}
          </Row>
          <Row name="Mapping">
            <Select
              className={classes.grow}
              aria-label="Mapping"
              allowDeselect={false}
              data={MAPPING_OPTIONS}
              value={effectiveObject?.mapping ?? 'loop'}
              disabled={lock('mapping') !== null}
              data-info={
                lock('mapping') ??
                'Loop repeats the data across the span. Stretch fits one cycle to it. One-shot plays it once.'
              }
              onChange={(value) =>
                value && apply((list) => setMapping(list, sharedTargetId, value as ObjectMapping))
              }
              comboboxProps={{ transitionProps: { duration: 0 } }}
            />
          </Row>
        </Section>
        <Section
          heading="Register"
          collapsible
          defaultOpen
          aside={
            rangeSummary ? <span className={classes.asideSummary}>{rangeSummary}</span> : undefined
          }
        >
          <Row name="Low">
            {registerField(
              'Low',
              'lowMc',
              'The lowest pitch of the span, in midicents (6000 is middle C).'
            )}
          </Row>
          <Row name="High">
            {registerField(
              'High',
              'highMc',
              'The highest pitch of the span, in midicents (6000 is middle C).'
            )}
          </Row>
          <Row name="Mapping">
            <SegmentedControl
              className={classes.grow}
              aria-label="Register mapping"
              data={REGISTER_OPTIONS}
              value={effectiveObject?.registerMapping ?? 'show'}
              disabled={lock('register') !== null}
              data-info={
                lock('register') ??
                'Show leaves the notes alone. Filter drops notes outside the span. Fold moves them in by octaves; a note with no octave inside the span is dropped.'
              }
              onChange={(value) =>
                apply((list) => setRegisterMapping(list, sharedTargetId, value as RegisterMapping))
              }
            />
          </Row>
          <Row name="Data range">
            <div className={classes.grow}>
              <Text size="sm">
                {range
                  ? `${formatMidicents(range.lowMc, notation, notationRoot)} to ${formatMidicents(range.highMc, notation, notationRoot)}`
                  : 'none'}
              </Text>
              <Text size="sm" c="dimmed">
                {effectiveObject?.registerMapping === 'filter'
                  ? `${realization?.dropped ?? 0} dropped`
                  : effectiveObject?.registerMapping === 'fold'
                    ? `${realization?.moved ?? 0} moved, ${realization?.dropped ?? 0} dropped`
                    : ' '}
              </Text>
            </div>
          </Row>
        </Section>
        {isLibrary ? (
          <Section heading="Aliases" collapsible defaultOpen>
            <Row name="Used by">
              <Text className={classes.grow}>
                {libraryAliases.length === 1
                  ? '1 alias on the timeline'
                  : `${libraryAliases.length} aliases on the timeline`}
              </Text>
            </Row>
          </Section>
        ) : (
          <>
            <Section heading="Playback" collapsible defaultOpen>
              <Row name="Mute">
                <MuteButton
                  label="Mute"
                  pressed={object?.mute ?? false}
                  disabled={deskReason !== null}
                  onToggle={(next) => apply((list) => setMute(list, id, next))}
                />
              </Row>
            </Section>
            <DuplicateSection objectId={id} deskReason={deskReason} />
          </>
        )}
      </SectionGroup>
    </>
  );
}
