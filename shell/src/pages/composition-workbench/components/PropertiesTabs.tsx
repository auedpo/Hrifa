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

/**
 * Solid / semi-filled hardware glyphs (Row #4, approved 2026-12-04): solid cores never dissolve into
 * fractional-DPI haze on 125%/150% displays. Collection uses clean Folder Closed / Folder Open paths.
 */
const COLLECTION_OPEN_16: ReactNode = (
  <>
    <path d="M1.5 13V3.5a1 1 0 0 1 1-1h3.2l1.3 2h5.5a1 1 0 0 1 1 1v1.5" />
    <path
      d="M1.5 13.5l1.6-5.2a.8.8 0 0 1 .78-.6h10.6a.6.6 0 0 1 .58.78l-1.35 4.35a.9.9 0 0 1-.86.67z"
      fill="currentColor"
      fillOpacity="0.24"
    />
  </>
);

const COLLECTION_OPEN_12: ReactNode = (
  <>
    <path d="M1.2 10.1V2.6a.8.8 0 0 1 .8-.8h2.3l1.1 1.5h4.1a.8.8 0 0 1 .8.8v1.2" />
    <path
      d="M1.2 10.2l1.2-3.9a.7.7 0 0 1 .68-.55h7.4a.55.55 0 0 1 .52.72l-1 3.25a.8.8 0 0 1-.76.48z"
      fill="currentColor"
      fillOpacity="0.24"
    />
  </>
);

const ICON_PATHS_16: Record<PropertiesTab, ReactNode> = {
  scene: (
    <>
      <rect x="1" y="2" width="14" height="3.5" rx="1" fill="currentColor" stroke="none" />
      <rect
        x="1"
        y="7"
        width="4.5"
        height="7"
        rx="0.8"
        fill="currentColor"
        fillOpacity="0.54"
        stroke="none"
      />
      <rect
        x="7"
        y="7"
        width="8"
        height="7"
        rx="0.8"
        fill="currentColor"
        fillOpacity="0.84"
        stroke="none"
      />
    </>
  ),
  collection: (
    <>
      <path
        d="M1.5 3.5a1 1 0 0 1 1-1h3.4l1.5 2h6.1a1 1 0 0 1 1 1v7a1 1 0 0 1-1 1h-11a1 1 0 0 1-1-1z"
        fill="currentColor"
        fillOpacity="0.2"
      />
      <path d="M1.5 3.5a1 1 0 0 1 1-1h3.4l1.5 2H1.5z" fill="currentColor" stroke="none" />
    </>
  ),
  track: (
    <>
      <rect x="1" y="2" width="1.6" height="12" rx="0.6" fill="currentColor" stroke="none" />
      <rect x="4.5" y="2.2" width="6.5" height="4.8" rx="1" fill="currentColor" stroke="none" />
      <rect
        x="4.5"
        y="9"
        width="10.5"
        height="4.8"
        rx="1"
        fill="currentColor"
        fillOpacity="0.7"
        stroke="none"
      />
    </>
  ),
  object: (
    <>
      <path d="M8 1L14.2 4.5L8 8L1.8 4.5Z" fill="currentColor" stroke="none" />
      <path
        d="M1.8 5.6L7.4 8.8V15L1.8 11.8Z"
        fill="currentColor"
        fillOpacity="0.72"
        stroke="none"
      />
      <path
        d="M14.2 5.6L8.6 8.8V15L14.2 11.8Z"
        fill="currentColor"
        fillOpacity="0.48"
        stroke="none"
      />
    </>
  ),
  modifiers: (
    <>
      <path d="M3.8 2H2v12h1.8M12.2 2H14v12h-1.8" />
      <path d="M4.8 8c1-2.4 2.2-2.4 3.2 0s2.2 2.4 3.2 0" />
    </>
  ),
  data: (
    <>
      <rect
        x="1"
        y="2"
        width="14"
        height="1.2"
        rx="0.6"
        fill="currentColor"
        fillOpacity="0.44"
        stroke="none"
      />
      <rect
        x="1"
        y="12.8"
        width="14"
        height="1.2"
        rx="0.6"
        fill="currentColor"
        fillOpacity="0.44"
        stroke="none"
      />
      <circle cx="3.2" cy="10.2" r="2.1" fill="currentColor" stroke="none" />
      <circle cx="8" cy="5.4" r="2.1" fill="currentColor" stroke="none" />
      <circle cx="12.8" cy="8" r="2.1" fill="currentColor" stroke="none" />
    </>
  ),
};

const ICON_PATHS_12: Record<PropertiesTab, ReactNode> = {
  scene: (
    <>
      <rect x="1" y="1.5" width="10" height="2.6" rx="0.6" fill="currentColor" stroke="none" />
      <rect
        x="1"
        y="5.2"
        width="3.2"
        height="5.3"
        rx="0.6"
        fill="currentColor"
        fillOpacity="0.54"
        stroke="none"
      />
      <rect
        x="5.2"
        y="5.2"
        width="5.8"
        height="5.3"
        rx="0.6"
        fill="currentColor"
        fillOpacity="0.84"
        stroke="none"
      />
    </>
  ),
  collection: (
    <>
      <path
        d="M1.2 2.6a.8.8 0 0 1 .8-.8h2.5l1.1 1.5h4.4a.8.8 0 0 1 .8.8v5.3a.8.8 0 0 1-.8.8H2a.8.8 0 0 1-.8-.8z"
        fill="currentColor"
        fillOpacity="0.2"
      />
      <path d="M1.2 2.6a.8.8 0 0 1 .8-.8h2.5l1.1 1.5H1.2z" fill="currentColor" stroke="none" />
    </>
  ),
  track: (
    <>
      <rect x="0.8" y="1.5" width="1.4" height="9" rx="0.5" fill="currentColor" stroke="none" />
      <rect x="3.5" y="1.6" width="4.8" height="3.6" rx="0.8" fill="currentColor" stroke="none" />
      <rect
        x="3.5"
        y="6.8"
        width="7.7"
        height="3.6"
        rx="0.8"
        fill="currentColor"
        fillOpacity="0.7"
        stroke="none"
      />
    </>
  ),
  object: (
    <>
      <path d="M6 0.8L10.8 3.5L6 6.2L1.2 3.5Z" fill="currentColor" stroke="none" />
      <path d="M1.2 4.5L5.5 7V11.3L1.2 8.8Z" fill="currentColor" fillOpacity="0.72" stroke="none" />
      <path
        d="M10.8 4.5L6.5 7V11.3L10.8 8.8Z"
        fill="currentColor"
        fillOpacity="0.48"
        stroke="none"
      />
    </>
  ),
  modifiers: (
    <>
      <path d="M3.2 1.6H1.7v8.8h1.5M8.8 1.6h1.5v8.8H8.8" />
      <path d="M3.8 6c.75-1.7 1.45-1.7 2.2 0s1.45 1.7 2.2 0" />
    </>
  ),
  data: (
    <>
      <rect
        x="0.8"
        y="1.2"
        width="10.4"
        height="1"
        rx="0.5"
        fill="currentColor"
        fillOpacity="0.44"
        stroke="none"
      />
      <rect
        x="0.8"
        y="9.8"
        width="10.4"
        height="1"
        rx="0.5"
        fill="currentColor"
        fillOpacity="0.44"
        stroke="none"
      />
      <circle cx="2.5" cy="7.8" r="1.6" fill="currentColor" stroke="none" />
      <circle cx="6" cy="3.9" r="1.6" fill="currentColor" stroke="none" />
      <circle cx="9.5" cy="6" r="1.6" fill="currentColor" stroke="none" />
    </>
  ),
};

/**
 * The Track icon: a vertical stem with two solid stacked clip bars beside it (reflecting multiple
 * objects on one track). Neutral `--icon-neutral` lets each track's own user color stripe lead.
 */
export const TRACK_COLOR = { '--tab': 'var(--icon-neutral)' } as CSSProperties;

/** What an icon can stand for: one of the tabs (the Track is one since M4). */
export type PathKind = PropertiesTab;

export function TrackIcon({ size = 16 }: { size?: 12 | 16 }) {
  return <TabIcon tab="track" size={size} />;
}

export function TabIcon({
  tab,
  size = 16,
  open = false,
}: {
  tab: PropertiesTab;
  size?: 12 | 16;
  open?: boolean;
}) {
  const paths =
    tab === 'collection' && open
      ? size === 12
        ? COLLECTION_OPEN_12
        : COLLECTION_OPEN_16
      : size === 12
        ? ICON_PATHS_12[tab]
        : ICON_PATHS_16[tab];
  return (
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${size} ${size}`}
      strokeWidth={size === 12 ? 1.2 : 1.35}
      aria-hidden="true"
      className={classes.icon}
    >
      {paths}
    </svg>
  );
}

const TABS: {
  tab: PropertiesTab;
  label: string;
  hue: string | null;
  needs: string;
}[] = [
  { tab: 'scene', label: 'Scene', hue: null, needs: '' },
  { tab: 'collection', label: 'Collection', hue: null, needs: 'a collection or a track' },
  { tab: 'track', label: 'Track', hue: null, needs: 'a track or a clip' },
  { tab: 'object', label: 'Object', hue: 'orange', needs: 'an object' },
  { tab: 'modifiers', label: 'Modifiers', hue: 'blue', needs: 'an object' },
  { tab: 'data', label: 'Data', hue: 'green', needs: 'an object' },
];

export const tabColor = (tab: PropertiesTab): CSSProperties => {
  const hue = TABS.find((entry) => entry.tab === tab)?.hue ?? null;
  return {
    '--tab': hue ? `var(--mark-${hue})` : 'var(--icon-neutral)',
  } as CSSProperties;
};

/** The color of a kind's icon: its tab's hue, or the Track's neutral `--icon-neutral`. */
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
