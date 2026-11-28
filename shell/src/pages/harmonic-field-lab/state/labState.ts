/**
 * The lab's one state: tabs (each a pitch collection with its subset), saved subsets, what is pointed at or sounding,
 * the UI settings and the pinned-panel layout. A pure reducer, no React: every rule is testable without rendering.
 *
 * Nothing here is derived analysis (see derive.ts) and nothing here touches storage (see persist.ts). The field of a tab
 * is part of the state (built by `generateField`) so selection can be carried across a regeneration inside the reducer.
 */
import {
  MONZO_PRIMES,
  addLibraryEntries,
  addRelativeNote,
  clampExp,
  mod,
  removeRelativePitch,
  resolveSubset,
  subsetFromSelection,
  zeroMonzo,
} from '../../../lib/harmonic-field';
import { CHORD_PAGE, clampShift } from '../audio/keymap';
import { shelfReduce, stashChord } from './chordShelf';
import { compositesReduce } from './composites';
import {
  createFolder,
  deleteFolder,
  deleteFolderTree,
  describeFolder,
  renameFolder,
  type FolderResult,
} from './folderRecords';
import { capOddLimit, generateField, presetByName, type GenSpec } from './generate';
import {
  addSubset,
  builtinKey,
  cloneGen,
  copySubsetsTo,
  deletePreset,
  deleteSubset,
  describePreset,
  ensureUntitled,
  isModified,
  movePreset,
  ownerGen,
  ownerLabel,
  ownerOfTab,
  parseOwner,
  promoteUntitled,
  pushRecent,
  renamePreset,
  renameSubset,
  saveUserPreset,
  undoUpdate,
  updateBlocker,
  updateOwner,
  userKey,
  type OwnerKey,
} from './generatorLibrary';
import {
  activeTab,
  applyNearest,
  applyProduct,
  carriedText,
  checkAddedPitch,
  cleanName,
  clearPointers,
  custText,
  editTab,
  fixMode,
  fixSel,
  makeTab,
  openComposite,
  openOwner,
  presetGen,
  regenTab,
  reloadChord,
  setLink,
  tabName,
  uniqSorted,
  withLink,
  withTab,
} from './labTabHelpers';
import {
  CMP_REFS,
  MAX_TABS,
  MAX_TEMPLATES,
  type Action,
  type LabState,
  type Notice,
  type Tab,
} from './labTypes';
import {
  MAX_LIB_OPEN,
  addChecked,
  sameLibFilters,
  sanitizeKeyList,
  sanitizeLibFilters,
  setOpen,
} from './libraryState';
import { patternsReduce } from './patterns';
import { retunerReduce } from './retuner';

export * from './labTypes';
export * from './labTabHelpers';

/** A generator edit (or any switch of what the tab is) ends the Update notice. */
const endsNotice = (type: Action['type']) =>
  (type.startsWith('gen/') && type !== 'gen/keepNew') ||
  type === 'relative/add' ||
  type === 'relative/remove' ||
  type === 'product/tab' ||
  type === 'product/replace' ||
  type === 'preset/open' ||
  type === 'lib/sync' ||
  (type.startsWith('tab/') && type !== 'tab/link') ||
  type === 'subset/add' ||
  type === 'subset/delete' ||
  type === 'subset/rename' ||
  type === 'preset/save' ||
  type === 'preset/delete' ||
  type === 'preset/rename' ||
  type === 'preset/move';

const isLibraryAction = (type: Action['type']) =>
  type.startsWith('subset/') ||
  type.startsWith('preset/') ||
  type.startsWith('folder/') ||
  type === 'lib/sync';

const refuse = (s: LabState, reason: string): LabState => ({ ...s, refusal: { reason } });

/** A folder action's outcome: refused gives the reason in `refusal`; no change gives the same state; else the new library. */
const folderResult = (s: LabState, r: FolderResult): LabState =>
  r.refused !== undefined
    ? refuse(s, r.refused)
    : r.lib === s.library
      ? s
      : { ...s, library: r.lib };

export function labReducer(s: LabState, a: Action): LabState {
  let next = reduce(s, a);
  // a notice made by this very action (copy) stays; any other library or generator change ends the old one
  if (next.notice && next.notice === s.notice && next !== s && endsNotice(a.type)) {
    next = { ...next, notice: null };
  }
  if (next.forkNote && next.forkNote === s.forkNote && next !== s && endsNotice(a.type)) {
    next = { ...next, forkNote: null };
  }
  if (next.refusal && next.refusal === s.refusal && isLibraryAction(a.type)) {
    next = { ...next, refusal: null };
  }
  // an armed chord's shape belongs to the field it came from: another tab or a changed field disarms it (template stays)
  const sk = next.shelf.sketch;
  if (next !== s && (sk.armed || sk.shape)) {
    const before = activeTab(s);
    const after = activeTab(next);
    if (after.id !== before.id || after.field !== before.field) {
      next = { ...next, shelf: { ...next.shelf, sketch: { ...sk, armed: false, shape: null } } };
    }
  }
  return next;
}

function reduce(s: LabState, a: Action): LabState {
  switch (a.type) {
    case 'restore':
      return {
        ...s,
        ...a.state,
        hover: null,
        pin: null,
        chordHover: null,
        chordHoverPitches: null,
        chordPick: null,
        preview: null,
        sounding: new Set(),
        soundingMarks: new Set(),
        soundingGhosts: [],
        soundingPitches: [],
        soundingChords: [],
      };
    case 'tab/add': {
      if (s.tabs.length >= MAX_TABS) {
        return s;
      }
      const tab = makeTab(`t${s.nextTab}`, a.gen ?? presetGen());
      return clearPointers({
        ...s,
        tabs: [...s.tabs, tab],
        active: s.tabs.length,
        nextTab: s.nextTab + 1,
      });
    }
    case 'tab/duplicate': {
      const at = a.index ?? s.active;
      const src = s.tabs[at];
      if (!src || s.tabs.length >= MAX_TABS) {
        return s;
      }
      // a fresh build of the same inputs, then the selection, mode and settings of the original
      const gen: GenSpec = {
        ...src.gen,
        axes: src.gen.axes.map((x) => ({ ...x })),
        mask: src.gen.mask.slice(),
      };
      const copy: Tab = {
        ...makeTab(`t${s.nextTab}`, gen, cleanName(`${tabName(src)} copy`)),
        sel: src.sel.slice(),
        mode: src.mode,
        cmp: { ...src.cmp },
        pick: { ...src.pick },
        ...(src.link ? { link: src.link } : {}),
        ...(src.fromChord ? { fromChord: src.fromChord } : {}),
        ...(src.pending
          ? { pending: { cents: src.pending.cents.slice(), mode: src.pending.mode } }
          : {}),
      };
      const tabs = [...s.tabs.slice(0, at + 1), copy, ...s.tabs.slice(at + 1)];
      return clearPointers({ ...s, tabs, active: at + 1, nextTab: s.nextTab + 1 });
    }
    case 'tab/close': {
      if (s.tabs.length < 2 || a.index < 0 || a.index >= s.tabs.length) {
        return s;
      }
      const tabs = s.tabs.filter((_, i) => i !== a.index);
      const active = a.index < s.active ? s.active - 1 : Math.min(s.active, tabs.length - 1);
      return clearPointers({ ...s, tabs, active });
    }
    case 'tab/switch':
      return a.index === s.active || a.index < 0 || a.index >= s.tabs.length
        ? s
        : clearPointers({ ...s, active: a.index });
    case 'tab/rename': {
      const name = cleanName(a.name);
      if (a.index < 0 || a.index >= s.tabs.length) {
        return s;
      }
      return {
        ...s,
        tabs: s.tabs.map((t, i) => (i === a.index ? { ...t, name: name || null } : t)),
      };
    }
    case 'gen/patch':
      // a hand edit: no longer exactly the preset
      return editTab(s, (t) => regenTab(t, { ...t.gen, ...a.patch, preset: a.patch.preset ?? '' }));
    case 'gen/axis':
      return editTab(s, (t) =>
        regenTab(t, {
          ...t.gen,
          preset: '',
          axes: t.gen.axes.map((x, i) => (i === a.index ? { ...x, ...a.patch } : x)),
        })
      );
    case 'gen/keepNew':
      return withTab(s, (t) => ({ ...t, gen: { ...t.gen, keepNew: a.on } }));
    case 'gen/prime':
      return editTab(s, (t) => {
        const mask = t.gen.mask.slice();
        if (a.slot >= 0 && a.slot < mask.length) {
          mask[a.slot] = !mask[a.slot];
        }
        return regenTab(t, { ...t.gen, preset: '', mask });
      });
    case 'gen/primes':
      return editTab(s, (t) =>
        // None keeps 2, so the octave-reduced 1/1 survives
        regenTab(t, { ...t.gen, preset: '', mask: t.gen.mask.map((_, i) => a.on || i === 0) })
      );
    case 'gen/oddLimit':
      return editTab(s, (t) => {
        const limit = capOddLimit(a.limit);
        const { oddLimit: _was, ...rest } = t.gen;
        return regenTab(t, { ...rest, preset: '', ...(limit === null ? {} : { oddLimit: limit }) });
      });
    case 'gen/preset': {
      const p = presetByName(a.name);
      return p ? openOwner(s, builtinKey(p.name)) : s;
    }
    case 'preset/open':
      return openOwner(s, a.owner);
    case 'gen/method':
      return editTab(s, (t) =>
        t.gen.method === a.method || (a.method === 'composite' && !t.gen.snap)
          ? t
          : regenTab(
              { ...t, mode: 0 },
              { ...t.gen, method: a.method, preset: '', ...carriedText(t, a.method) },
              true
            )
      );
    case 'gen/custom':
      return editTab(s, (t) =>
        regenTab(t, {
          ...t.gen,
          preset: '',
          method: 'custom',
          custom: a.custom,
          rep: a.rep ?? t.gen.rep,
        })
      );
    case 'gen/makeCust':
      // Make cust: the current field becomes the Cust text and the tab switches to Cust (replacing any Cust text)
      return editTab(s, (t) =>
        t.gen.method === 'custom' || !t.field.length
          ? t
          : regenTab(
              { ...t, mode: 0 },
              { ...t.gen, method: 'custom', preset: '', ...custText(t) },
              true
            )
      );
    case 'gen/clear':
      // a fresh start for a hand-made scale: Cust loses its text, Rel keeps only 1/1; other methods are untouched
      return editTab(s, (t) =>
        t.gen.method === 'custom'
          ? regenTab(t, { ...t.gen, preset: '', custom: '' })
          : t.gen.method === 'relative'
            ? regenTab(t, { ...t.gen, preset: '', notes: ['1/1'] })
            : t
      );
    case 'relative/add':
    case 'relative/remove': {
      const t = activeTab(s);
      if (t.gen.method !== 'relative') {
        return s;
      }
      const notes = t.gen.notes ?? ['1/1'];
      let edit;
      if (a.type === 'relative/add') {
        edit = addRelativeNote(notes, a.text, t.rep);
      } else {
        const note = t.field[a.index];
        if (!note) {
          return s;
        }
        edit = removeRelativePitch(notes, note.c, t.rep);
      }
      if (edit.notes === notes) {
        return s.relative.message === edit.message
          ? s
          : { ...s, relative: { ...s.relative, message: edit.message } };
      }
      const out = editTab(s, (x) => regenTab(x, { ...x.gen, preset: '', notes: edit.notes }));
      return { ...out, relative: { ...out.relative, message: null } };
    }
    case 'relative/monzoSet': {
      // M8p: the picker hands back its painted monzo once, when it closes
      const next = zeroMonzo();
      for (const p of MONZO_PRIMES) {
        next[p] = clampExp(a.monzo[p]);
      }
      return MONZO_PRIMES.every((p) => s.relative.monzo[p] === next[p])
        ? s
        : { ...s, relative: { ...s.relative, monzo: next } };
    }
    case 'relative/dismiss':
      return s.relative.message === null ? s : { ...s, relative: { ...s.relative, message: null } };
    case 'relative/open':
      return {
        ...s,
        relative: { ...s.relative, open: { view: a.view, n: (s.relative.open?.n ?? 0) + 1 } },
      };
    case 'product/preview': {
      const cur = s.relative.productGhosts ?? null;
      const same =
        cur === a.cents ||
        (cur !== null &&
          a.cents !== null &&
          cur.length === a.cents.length &&
          cur.every((c, i) => c === a.cents![i]));
      return same ? s : { ...s, relative: { ...s.relative, productGhosts: a.cents } };
    }
    case 'product/tab':
      return applyProduct(s, a.pitches, 'new');
    case 'product/replace':
      return applyProduct(s, a.pitches, 'replace');
    case 'sel/toggle':
      return withTab(s, (t) => {
        if (a.i < 0 || a.i >= t.field.length) {
          return t;
        }
        const sel = t.sel.includes(a.i)
          ? t.sel.filter((x) => x !== a.i)
          : uniqSorted([...t.sel, a.i]);
        // keep the same note as the mode root when it survives (its position shifts when a note is added or removed below it)
        const root = t.sel[t.mode];
        const kept = a.keepRoot && root !== undefined ? sel.indexOf(root) : -1;
        return { ...t, sel, mode: kept >= 0 ? kept : fixMode(t.mode, sel.length) };
      });
    case 'sel/all':
      return withTab(s, (t) => ({ ...t, sel: t.field.map((_, i) => i), mode: 0 }));
    case 'sel/none':
      return withTab(s, (t) => ({ ...t, sel: [], mode: 0 }));
    case 'sel/invert':
      return withTab(s, (t) => {
        const on = new Set(t.sel);
        return { ...t, sel: t.field.map((_, i) => i).filter((i) => !on.has(i)), mode: 0 };
      });
    case 'sel/set':
      return withTab(s, (t) => {
        const sel = fixSel(a.idx, t.field.length);
        return { ...t, sel, mode: fixMode(a.mode ?? 0, sel.length) };
      });
    case 'sel/join':
      // Add key: the notes join the subset, the mode root stays the same note
      return withTab(s, (t) => {
        const root = t.sel.length ? t.sel[t.mode % t.sel.length] : null;
        const sel = fixSel([...t.sel, ...a.idx], t.field.length);
        return { ...t, sel, mode: root === null ? 0 : fixMode(sel.indexOf(root), sel.length) };
      });
    case 'mode/set':
      return withTab(s, (t) => ({ ...t, mode: fixMode(a.mode, t.sel.length) }));
    case 'mode/step':
      return withTab(s, (t) => ({
        ...t,
        mode: t.sel.length ? mod(t.mode + a.by, t.sel.length) : 0,
      }));
    case 'pick/set':
      return withTab(s, (t) => ({ ...t, pick: { ...t.pick, ...a.patch } }));
    case 'pick/apply':
      return withTab(s, applyNearest);
    case 'cmp/set':
      return withTab(s, (t) => {
        const cmp = { ...t.cmp, ...a.patch };
        cmp.odd = Math.min(255, Math.max(1, Math.trunc(Number.isFinite(cmp.odd) ? cmp.odd : 15)));
        cmp.m = Math.min(1000, Math.max(1, Math.trunc(Number.isFinite(cmp.m) ? cmp.m : 12)));
        if (!CMP_REFS.includes(cmp.ref) || (cmp.ref === 'picked' && !t.pick.ref)) {
          cmp.ref = 'edo12';
        }
        return { ...t, cmp };
      });
    case 'subset/add': {
      const t = activeTab(s);
      if (t.sel.length === 0 || t.field.length === 0) {
        return s;
      }
      const set = subsetFromSelection(t.field, t.sel, t.mode);
      let lib = s.library;
      let key = ownerOfTab(lib, t);
      let forked: 'unsaved' | 'edited' | null = null;
      // an unsaved or edited generator forks into an Untitled generator, so the subset is never orphaned
      if (key === null || isModified(lib, t)) {
        const reason = key === null ? 'unsaved' : 'edited';
        const u = ensureUntitled(lib, t.gen);
        if (u.key === null) {
          return refuse(s, u.refused ?? 'Too many Auto-saved generators.');
        }
        lib = u.lib;
        key = u.key;
        forked = reason;
      }
      const r = addSubset(lib, key, set, a.name);
      if (r.refused) {
        return refuse(s, r.refused);
      }
      return {
        ...setLink(s, key),
        library: pushRecent(r.lib, key),
        lastAdded: { id: r.id, duplicate: r.duplicate },
        forkNote: forked ? { owner: key, reason: forked } : null,
      };
    }
    case 'subset/delete':
      return { ...s, library: deleteSubset(s.library, a.id), preview: null };
    case 'subset/rename': {
      const library = renameSubset(s.library, a.id, a.name);
      return library === s.library ? s : { ...s, library };
    }
    case 'subset/load': {
      const sv = s.library.subsets.find((x) => x.id === a.id);
      if (!sv) {
        return s;
      }
      const same = ownerOfTab(s.library, activeTab(s)) === sv.owner;
      const g = same ? null : ownerGen(s.library, sv.owner);
      // an orphan (its owner is gone) is applied to the current tab from its own pitches, and the tab is not relinked
      const orphan = !same && !g;
      let load = { id: sv.id, found: 0, missing: 0 };
      const out = editTab(s, (t) => {
        const base = g ? regenTab({ ...t, mode: 0 }, g, true) : t;
        const r = resolveSubset(base.field, sv);
        load = { id: sv.id, found: r.found.length, missing: r.missing.length };
        const linked = orphan ? base : { ...base, link: sv.owner };
        return { ...linked, sel: r.sel, mode: fixMode(r.mode, r.sel.length) };
      });
      return {
        ...out,
        preview: null,
        lastLoad: load,
        library: orphan ? out.library : pushRecent(out.library, sv.owner),
      };
    }
    case 'lib/sync':
      return { ...s, library: a.library, preview: null, lastAdded: null };
    case 'tab/link':
      return setLink(s, a.owner);
    case 'recent/push':
      return { ...s, library: pushRecent(s.library, a.owner) };
    case 'preset/save': {
      const t = activeTab(s);
      const cur = ownerOfTab(s.library, t);
      const o = cur ? parseOwner(cur) : null;
      let key: OwnerKey;
      let lib = s.library;
      let notice: Notice | null = s.notice;
      // copied subsets re-resolve against what the edited inputs build now (the tab's field can be stale after a failed edit)
      const built = a.copySubsets ? generateField(t.gen) : null;
      if (built && !built.ok) {
        return refuse(
          s,
          `The generator does not build, so the subsets cannot be copied: ${built.err}`
        );
      }
      if (o && o.kind === 'untitled' && !isModified(lib, t)) {
        // naming an Untitled generator: it becomes the preset, its subsets move with it
        const r = promoteUntitled(lib, o.ref, {
          name: a.name,
          folder: a.folder,
          description: a.description,
        });
        if (!r) {
          return refuse(s, 'Too many presets: delete one before saving another.');
        }
        lib = r.lib;
        key = r.key;
      } else {
        const r = saveUserPreset(lib, {
          name: a.name,
          folder: a.folder,
          gen: t.gen,
          description: a.description,
        });
        if (r.key === null) {
          return refuse(s, r.refused ?? 'Too many presets.');
        }
        lib = r.lib;
        key = r.key;
        if (built && built.ok && cur && built.field.length > 0) {
          const c = copySubsetsTo(lib, cur, key, built.field);
          if (c.refused) {
            return refuse(s, c.refused);
          }
          lib = c.lib;
          notice = {
            kind: 'copy',
            owner: key,
            name: ownerLabel(lib, key),
            report: c.report,
            undo: null,
          };
        }
      }
      return { ...setLink(s, key), library: pushRecent(lib, key), notice };
    }
    case 'preset/rename': {
      const cur = s.library.presets.find((p) => p.id === a.id);
      const nm = cleanName(a.name);
      if (cur && !nm) {
        return refuse(s, 'Give the preset a name.');
      }
      // a name another preset of the same folder already has is refused (the same preset keeping its name is no change)
      if (
        cur &&
        nm.toLowerCase() !== cur.name.toLowerCase() &&
        s.library.presets.some(
          (p) =>
            p.id !== cur.id && p.folder === cur.folder && p.name.toLowerCase() === nm.toLowerCase()
        )
      ) {
        return refuse(
          s,
          `A preset named ${nm} already exists in ${cur.folder === '' ? 'My presets' : cur.folder}.`
        );
      }
      const library = renamePreset(s.library, a.id, a.name);
      return library === s.library ? s : { ...s, library };
    }
    case 'preset/describe': {
      const library = describePreset(s.library, a.id, a.description);
      return library === s.library ? s : { ...s, library };
    }
    case 'folder/create':
      return folderResult(s, createFolder(s.library, a.path));
    case 'folder/describe':
      return folderResult(s, describeFolder(s.library, a.path, a.description));
    case 'folder/delete':
      return folderResult(s, deleteFolder(s.library, a.path));
    case 'folder/delete-tree': {
      // the folder with everything inside: each preset goes as `preset/delete` does (subsets stay under Auto-saved)
      const r = deleteFolderTree(s.library, a.path);
      if (r.refused !== undefined) {
        return refuse(s, r.refused);
      }
      if (r.lib === s.library) {
        return s;
      }
      const to = new Map(r.moved.map((m) => [m.from, m.to]));
      return {
        ...s,
        library: r.lib,
        tabs: s.tabs.map((t) =>
          t.link !== undefined && to.has(t.link) ? withLink(t, to.get(t.link) ?? null) : t
        ),
        notice: s.notice && to.has(s.notice.owner) ? null : s.notice,
        preview: r.moved.length > 0 ? null : s.preview,
      };
    }
    case 'folder/rename':
      return folderResult(s, renameFolder(s.library, a.from, a.to));
    case 'preset/move': {
      const library = movePreset(s.library, a.id, a.folder);
      return library === s.library ? s : { ...s, library };
    }
    case 'preset/delete': {
      const r = deletePreset(s.library, a.id);
      if (r.refused) {
        return refuse(s, r.refused);
      }
      if (r.lib === s.library) {
        return s;
      }
      const from = userKey(a.id);
      return {
        ...s,
        library: r.lib,
        tabs: s.tabs.map((t) => (t.link === from ? withLink(t, r.moved) : t)),
        notice: s.notice && s.notice.owner === from ? null : s.notice,
        preview: null,
      };
    }
    case 'preset/update': {
      const t = activeTab(s);
      const key = ownerOfTab(s.library, t);
      const built = generateField(t.gen);
      if (key === null || !built.ok || updateBlocker(s.library, t) !== null) {
        return s;
      }
      const r = updateOwner(s.library, key, t.gen, built.field);
      if (!r) {
        return s;
      }
      return {
        ...setLink(s, key),
        library: pushRecent(r.lib, key),
        notice: {
          kind: 'update',
          owner: key,
          name: ownerLabel(r.lib, key),
          report: r.report,
          undo: r.undo,
        },
        preview: null,
      };
    }
    case 'notice/undo': {
      const n = s.notice;
      if (!n || !n.undo) {
        return s;
      }
      return { ...s, library: undoUpdate(s.library, n.undo), notice: null, preview: null };
    }
    case 'notice/dismiss':
      return s.notice ? { ...s, notice: null } : s;
    case 'hover':
      return s.hover === a.i ? s : { ...s, hover: a.i };
    case 'pin':
      return s.pin === a.i ? s : { ...s, pin: a.i };
    case 'pin/toggle':
      return { ...s, pin: s.pin === a.i ? null : a.i };
    case 'chord/hover':
      return { ...s, chordHover: a.set, chordHoverPitches: a.pitches ?? null };
    case 'chord/pick':
      return { ...s, chordPick: a.set };
    case 'preview':
      return { ...s, preview: a.idx };
    case 'sounding': {
      const next = new Set(a.idx);
      const marks = new Set(a.marks ?? []);
      const same = (x: ReadonlySet<number>, y: ReadonlySet<number>) =>
        x.size === y.size && [...x].every((i) => y.has(i));
      const ghosts = a.ghosts ?? [];
      const sameGhosts =
        ghosts.length === s.soundingGhosts.length &&
        ghosts.every((g, i) => g === s.soundingGhosts[i]);
      const chords = a.chords ?? [];
      const sameChords =
        chords.length === s.soundingChords.length &&
        chords.every((c, i) => c === s.soundingChords[i]);
      const pitches = a.pitches ?? [];
      const samePitches =
        pitches.length === s.soundingPitches.length &&
        pitches.every(
          (p, i) => p.c === s.soundingPitches[i].c && p.src === s.soundingPitches[i].src
        );
      return same(next, s.sounding) &&
        same(marks, s.soundingMarks) &&
        sameGhosts &&
        sameChords &&
        samePitches
        ? s
        : {
            ...s,
            sounding: next,
            soundingMarks: marks,
            soundingGhosts: ghosts,
            soundingPitches: pitches,
            soundingChords: chords,
          };
    }
    case 'templates/set':
      return {
        ...s,
        templates: a.templates.slice(0, MAX_TEMPLATES),
        templateNote: null,
        chordPick: null,
        chordHover: null,
        chordHoverPitches: null,
      };
    case 'templates/addLibrary': {
      const r = addLibraryEntries(s.templates, a.entries, activeTab(s).rep.c, MAX_TEMPLATES);
      if (r.refused !== undefined) {
        return { ...s, templateNote: { text: r.refused, refused: true } };
      }
      if (!r.added.length) {
        return s;
      }
      return {
        ...s,
        templates: r.templates,
        templateNote: { text: r.message, refused: false },
        chordPick: null,
        chordHover: null,
        chordHoverPitches: null,
      };
    }
    case 'keys/shift': {
      const shift = clampShift(s.keys.shift + a.by);
      return shift === s.keys.shift ? s : { ...s, keys: { ...s.keys, shift } };
    }
    case 'keys/page': {
      const last = Math.max(0, Math.ceil(s.shelf.chords.length / CHORD_PAGE) - 1);
      const page = Math.min(last, Math.max(0, Math.min(s.keys.page, last) + Math.sign(a.by)));
      return page === s.keys.page ? s : { ...s, keys: { ...s.keys, page } };
    }
    case 'keys/link':
      return a.id === s.keys.link ? s : { ...s, keys: { ...s.keys, link: a.id } };
    case 'ui': {
      const ui = { ...s.ui, ...a.patch };
      // a change of keyboard mode or of the linked-melody option ends the link
      const keys =
        s.keys.link !== null &&
        (ui.keyboardMode !== s.ui.keyboardMode || ui.linkedMelody !== s.ui.linkedMelody)
          ? { ...s.keys, link: null }
          : s.keys;
      // the one Parallel | Relative switch also decides where the retuner's cards start (and resets its run)
      const relative = ui.modePlayback === 'relative';
      return {
        ...s,
        ui,
        keys,
        retuner:
          relative === s.retuner.relative
            ? s.retuner
            : retunerReduce(s.retuner, { type: 'ret/relative', relative }, ui.baseHz),
      };
    }
    case 'lib/filters': {
      const next = sanitizeLibFilters({ ...s.ui.libFilters, ...a.patch });
      return sameLibFilters(next, s.ui.libFilters)
        ? s
        : { ...s, ui: { ...s.ui, libFilters: next } };
    }
    case 'lib/check': {
      const next = addChecked(s.ui.libChecked, a.keys);
      return next === s.ui.libChecked ? s : { ...s, ui: { ...s.ui, libChecked: next as string[] } };
    }
    case 'lib/clearChecks':
      return s.ui.libChecked.length ? { ...s, ui: { ...s.ui, libChecked: [] } } : s;
    case 'lib/open': {
      const next = setOpen(s.ui.libOpen, a.id, a.open);
      return next === s.ui.libOpen ? s : { ...s, ui: { ...s.ui, libOpen: next as string[] } };
    }
    case 'lib/openSet': {
      const next = sanitizeKeyList(a.ids, MAX_LIB_OPEN);
      const same =
        next.length === s.ui.libOpen.length && next.every((id, i) => id === s.ui.libOpen[i]);
      return same ? s : { ...s, ui: { ...s.ui, libOpen: next } };
    }
    case 'lib/cmp':
      return a.cmp === s.ui.libCmp ? s : { ...s, ui: { ...s.ui, libCmp: a.cmp } };
    case 'pairs/addPitch': {
      const r = checkAddedPitch(s, a.text);
      return r.ok ? { ...s, ui: { ...s.ui, pairsAdded: [...s.ui.pairsAdded, r.canon] } } : s;
    }
    case 'pairs/removePitch':
      return a.index >= 0 && a.index < s.ui.pairsAdded.length
        ? { ...s, ui: { ...s.ui, pairsAdded: s.ui.pairsAdded.filter((_, i) => i !== a.index) } }
        : s;
    case 'viz':
      return {
        ...s,
        ui: { ...s.ui, viz: { ...s.ui.viz, [a.id]: { ...s.ui.viz[a.id], ...a.patch } } },
      };
    case 'layout': {
      const layout = a.fn(s.layout);
      return layout === s.layout ? s : { ...s, layout };
    }
    case 'shelf/stash': {
      const t = activeTab(s);
      const st = a.stash;
      const set = subsetFromSelection(t.field, t.sel, t.mode);
      const shelf = stashChord(s.shelf, {
        name: st.name,
        pitches: st.pitches,
        template: st.template ?? null,
        rootDeg: st.rootDeg ?? null,
        pattern: st.pattern ?? null,
        tail: st.tail ?? null,
        tol: s.ui.tol,
        date: st.date,
        refHz: s.ui.baseHz,
        frame: s.ui.modePlayback,
        parent: t.fromChord ?? null,
        source: set.pitches.length
          ? { gen: cloneGen(t.gen, t.gen.preset), subset: set, tab: tabName(t) }
          : null,
      });
      return shelf === s.shelf ? s : { ...s, shelf };
    }
    case 'shelf/reload':
      return reloadChord(s, a.id);
    case 'shelf/rename':
    case 'shelf/describe':
    case 'shelf/move':
    case 'shelf/delete':
    case 'shelf/select':
    case 'shelf/selectAll':
    case 'shelf/clear':
    case 'shelf/selectNone':
    case 'shelf/sync':
    case 'sketch/set':
    case 'sketch/arm':
    case 'sketch/armPositional':
    case 'sketch/disarm': {
      const shelf = shelfReduce(s.shelf, a);
      return shelf === s.shelf ? s : { ...s, shelf };
    }
    case 'composite/openTab':
      return openComposite(s, a.id, a.merge);
    case 'patterns/add':
    case 'patterns/edit':
    case 'patterns/delete':
    case 'patterns/move':
    case 'patterns/restore':
    case 'patterns/sync': {
      const patterns = patternsReduce(s.patterns, a);
      return patterns === s.patterns ? s : { ...s, patterns };
    }
    case 'composite/new':
    case 'composite/rename':
    case 'composite/delete':
    case 'composite/clear':
    case 'composite/addItem':
    case 'composite/removeItem':
    case 'composite/use':
    case 'composite/sync': {
      const composites = compositesReduce(s.composites, a);
      return composites === s.composites ? s : { ...s, composites };
    }
    case 'ret/add':
    case 'ret/rename':
    case 'ret/move':
    case 'ret/delete':
    case 'ret/home':
    case 'ret/settings':
    case 'ret/on':
    case 'ret/reset':
    case 'ret/relative':
    case 'ret/down':
    case 'ret/up':
    case 'ret/release':
    case 'ret/retune': {
      const retuner = retunerReduce(s.retuner, a, s.ui.baseHz);
      return retuner === s.retuner ? s : { ...s, retuner };
    }
  }
}
