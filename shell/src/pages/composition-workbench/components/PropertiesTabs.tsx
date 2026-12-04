import { createContext, useContext, type CSSProperties, type ReactNode } from 'react';
import { Anchor } from '@mantine/core';
import {
  liveTabs,
  type PropertiesKind,
  type PropertiesScope,
  type PropertiesTab,
} from '../scene/sceneSession';
import classes from './PropertiesTabs.module.css';

/**
 * The Properties rail and its two header lines (U6; the approved mock is `arcs/workbench/old/mock-properties-tabs.html`).
 * Presentational: which tab is open and what a tab holds is `PropertiesBody`'s.
 */

const ICON_PATHS_16: Record<PropertiesTab, ReactNode> = {
  scene: (
    <>
      <rect x="0.5" y="1.5" width="15" height="13" rx="1.5" />
      <path d="M0.5 5.5h15M5.5 1.5v13" />
    </>
  ),
  collection: <path d="M1.5 3.5h9M1.5 8.5h13M5.5 13.5h9" />,
  track: (
    <>
      <path d="M1.5 1.5v13" />
      <rect x="4.5" y="1.5" width="6" height="5" rx="1" />
      <rect x="4.5" y="9.5" width="10" height="5" rx="1" />
    </>
  ),
  object: (
    <>
      <path d="M14.5 4.8a1.4 1.4 0 0 0-.7-1.2L8.7 0.7a1.4 1.4 0 0 0-1.4 0L2.2 3.6a1.4 1.4 0 0 0-.7 1.2v6.4a1.4 1.4 0 0 0 .7 1.2l5.1 2.9a1.4 1.4 0 0 0 1.4 0l5.1-2.9a1.4 1.4 0 0 0 .7-1.2z" />
      <path d="M1.7 4.3L8 8l6.3-3.7M8 15.5V8" />
    </>
  ),
  modifiers: (
    <>
      <path d="M3.5 1.5h-2v13h2M12.5 1.5h2v13h-2" />
      <path d="M4.5 8c1.1-2.5 2.3-2.5 3.5 0s2.4 2.5 3.5 0" />
    </>
  ),
  data: (
    <>
      <path d="M0.5 1.5h15M0.5 14.5h15" strokeOpacity="0.55" />
      <circle cx="3" cy="11" r="2" fill="currentColor" stroke="none" />
      <circle cx="8" cy="5" r="2" fill="currentColor" stroke="none" />
      <circle cx="13" cy="8" r="2" fill="currentColor" stroke="none" />
    </>
  ),
};

const ICON_PATHS_12: Record<PropertiesTab, ReactNode> = {
  scene: (
    <>
      <rect x="0.5" y="1.5" width="11" height="9" rx="1" />
      <path d="M0.5 4.5h11M4.5 1.5v9" />
    </>
  ),
  collection: <path d="M1.5 2.5h7M1.5 6.5h9M3.5 10.5h7" />,
  track: (
    <>
      <path d="M1.5 1.5v9" />
      <rect x="4.5" y="1.5" width="4" height="3" rx="0.75" />
      <rect x="4.5" y="7.5" width="7" height="3" rx="0.75" />
    </>
  ),
  object: (
    <>
      <path d="M11 3.7a1 1 0 0 0-.5-.9L6.5 0.6a1 1 0 0 0-1 0L1.5 2.8a1 1 0 0 0-.5.9v4.6a1 1 0 0 0 .5.9l4 2.2a1 1 0 0 0 1 0l4-2.2a1 1 0 0 0 .5-.9z" />
      <path d="M1.2 3.3L6 6l4.8-2.7M6 11.5V6" />
    </>
  ),
  modifiers: (
    <>
      <path d="M3.5 1.5h-2v9h2M8.5 1.5h2v9h-2" />
      <path d="M4 6c.7-1.6 1.3-1.6 2 0s1.3 1.6 2 0" />
    </>
  ),
  data: (
    <>
      <path d="M0.5 0.5h11M0.5 11.5h11" strokeOpacity="0.55" />
      <circle cx="2.5" cy="8.4" r="1.55" fill="currentColor" stroke="none" />
      <circle cx="6" cy="3.6" r="1.55" fill="currentColor" stroke="none" />
      <circle cx="9.5" cy="6" r="1.55" fill="currentColor" stroke="none" />
    </>
  ),
};

/**
 * The Track icon (old/mock-icons.html, variant B, human-approved 2026-11-26): a beam with two hollow bars of
 * different lengths beside it. A Track is not a Properties tab, so it has its own component and color
 * (the theme's teal mark) and shares the tab icons' 1:1 pixel-exact size and stroke.
 */
export const TRACK_COLOR = { '--tab': 'var(--mark-teal)' } as CSSProperties;

/** What an icon can stand for: one of the tabs (the Track is one since M4). */
export type PathKind = PropertiesTab;

export function TrackIcon({ size = 16 }: { size?: 12 | 16 }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${size} ${size}`}
      aria-hidden="true"
      className={classes.icon}
    >
      {size === 12 ? (
        <>
          <path d="M1.5 1.5v9" />
          <rect x="4.5" y="1.5" width="4" height="3" rx="0.75" />
          <rect x="4.5" y="7.5" width="7" height="3" rx="0.75" />
        </>
      ) : (
        <>
          <path d="M1.5 1.5v13" />
          <rect x="4.5" y="1.5" width="6" height="5" rx="1" />
          <rect x="4.5" y="9.5" width="10" height="5" rx="1" />
        </>
      )}
    </svg>
  );
}

export function TabIcon({ tab, size = 16 }: { tab: PropertiesTab; size?: 12 | 16 }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${size} ${size}`}
      aria-hidden="true"
      className={classes.icon}
    >
      {size === 12 ? ICON_PATHS_12[tab] : ICON_PATHS_16[tab]}
    </svg>
  );
}

const TABS: {
  tab: PropertiesTab;
  label: string;
  hue: string;
  needs: string;
}[] = [
  { tab: 'scene', label: 'Scene', hue: 'violet', needs: '' },
  { tab: 'collection', label: 'Collection', hue: 'yellow', needs: 'a collection or a track' },
  { tab: 'track', label: 'Track', hue: 'teal', needs: 'a track or a clip' },
  { tab: 'object', label: 'Object', hue: 'orange', needs: 'an object' },
  { tab: 'modifiers', label: 'Modifiers', hue: 'blue', needs: 'an object' },
  { tab: 'data', label: 'Data', hue: 'green', needs: 'an object' },
];

export const tabColor = (tab: PropertiesTab): CSSProperties =>
  ({
    '--tab': `var(--mark-${TABS.find((entry) => entry.tab === tab)?.hue ?? 'violet'})`,
  }) as CSSProperties;

/** The color of a kind's icon: its tab's hue, or the Track's teal. */
export const kindColor = (kind: PathKind): CSSProperties =>
  kind === 'track' ? TRACK_COLOR : tabColor(kind);

/** The icon of a kind: its tab icon, or the Track icon. */
export function KindIcon({ kind, size = 16 }: { kind: PathKind; size?: 12 | 16 }) {
  return kind === 'track' ? <TrackIcon size={size} /> : <TabIcon tab={kind} size={size} />;
}

/** The vertical icon rail: six tabs in a fixed order; those that do not apply are dimmed with the reason on hover. */
export function PropertiesRail({
  kind,
  scope,
  active,
  onSelect,
}: {
  kind: PropertiesKind;
  scope: PropertiesScope;
  active: PropertiesTab;
  onSelect(tab: PropertiesTab): void;
}) {
  const live = liveTabs(kind, scope);
  return (
    <div
      className={classes.rail}
      role="tablist"
      aria-orientation="vertical"
      aria-label="Properties tabs"
    >
      {TABS.map(({ tab, label: tabLabel, needs }) => {
        const enabled = live.includes(tab);
        const label = tabLabel;
        const reason = `${label}: select ${needs} in the Outliner`;
        return (
          <button
            key={tab}
            type="button"
            role="tab"
            className={classes.tab}
            style={tabColor(tab)}
            aria-selected={tab === active}
            aria-disabled={enabled ? undefined : true}
            aria-label={label}
            title={enabled ? label : reason}
            data-info={enabled ? label : reason}
            onClick={() => enabled && onSelect(tab)}
          >
            <TabIcon tab={tab} />
          </button>
        );
      })}
    </div>
  );
}

/**
 * What a path segment needs to jump to its tab (M4): the tabs that apply, the collection and track the Collection
 * and Track tabs show, the open tab and the switch. Provided by the Properties shell; absent, segments are plain.
 */
export interface PathNav {
  live: readonly PropertiesTab[];
  collectionId: string | undefined;
  trackId: string | undefined;
  active: PropertiesTab;
  go(tab: PropertiesTab): void;
}
export const PathNavContext = createContext<PathNav | null>(null);

/** The plain path line: colored icons and names with a chevron between; a segment opens its tab when it can. */
export function PathLine({ steps }: { steps: { tab: PathKind; name: string; id?: string }[] }) {
  const nav = useContext(PathNavContext);
  const canGo = (step: { tab: PathKind; id?: string }) =>
    nav !== null &&
    step.tab !== nav.active &&
    nav.live.includes(step.tab) &&
    (step.tab === 'collection'
      ? step.id === nav.collectionId
      : step.tab === 'track'
        ? step.id === nav.trackId
        : true);
  return (
    <div className={classes.path} aria-label="Path">
      {steps.map((step, index) => (
        <span key={`${index}:${step.name}`} className={classes.step}>
          {index > 0 && (
            <span className={classes.chevron} aria-hidden>
              ›
            </span>
          )}
          <span className={classes.stepIcon} style={kindColor(step.tab)}>
            <KindIcon kind={step.tab} size={12} />
          </span>
          {nav !== null && canGo(step) ? (
            <Anchor
              component="button"
              type="button"
              c="inherit"
              fz="inherit"
              underline="hover"
              className={classes.stepName}
              aria-label={`Open the ${step.tab} tab: ${step.name}`}
              onClick={() => nav.go(step.tab)}
            >
              {step.name}
            </Anchor>
          ) : (
            <span className={classes.stepName}>{step.name}</span>
          )}
        </span>
      ))}
    </div>
  );
}

/** The id row: a type icon, then the editable name and any extra slots (the Data tab's user count, New, Unlink). */
export function IdRow({
  tab,
  picker,
  children,
}: {
  tab: PathKind;
  picker?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className={classes.idrow} style={kindColor(tab)}>
      {picker ?? (
        <span className={classes.idpick} data-plain>
          <KindIcon kind={tab} />
        </span>
      )}
      {children}
    </div>
  );
}
