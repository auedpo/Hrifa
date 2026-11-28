import { Terminator, listen, type Terminable } from '../core';
import { matchesChord } from './match';
import type { CommandBinding, CommandScope, KeyEventLike } from './types';
import { isEditableTarget } from './typing';

const SCOPE_ORDER: readonly CommandScope[] = ['modal', 'panel', 'global'];

interface AttachmentRecord {
  count: number;
  subscription: Terminable;
}

interface TargetAttachments {
  bubble?: AttachmentRecord;
  capture?: AttachmentRecord;
}

function isKeyEventLike(event: Event): event is Event & KeyEventLike {
  return 'key' in event && 'code' in event;
}

/**
 * Deterministic focus-scoped keyboard command router (`modal` -> focused `panel` -> `global`).
 * Within each scope, bindings are checked in LIFO registration order.
 */
export class CommandRouter {
  private readonly bindings = new Map<symbol, CommandBinding>();
  private readonly attachments = new WeakMap<EventTarget, TargetAttachments>();
  private readonly executedByBinding = new WeakMap<CommandBinding, WeakSet<object>>();
  private focusedPanelId: string | null = null;

  setFocusedPanel(panelId: string | null): void {
    this.focusedPanelId = panelId;
  }

  getFocusedPanel(): string | null {
    return this.focusedPanelId;
  }

  register(binding: CommandBinding): Terminable {
    const token = Symbol(binding.id);
    this.bindings.set(token, binding);
    let active = true;
    return {
      terminate: () => {
        if (!active) {
          return;
        }
        active = false;
        this.bindings.delete(token);
      },
    };
  }

  registerAll(bindings: readonly CommandBinding[]): Terminable {
    const bag = new Terminator();
    for (const binding of bindings) {
      bag.own(this.register(binding));
    }
    return bag;
  }

  listBindings(scope?: CommandScope): CommandBinding[] {
    const items = [...this.bindings.values()];
    return scope ? items.filter((item) => item.scope === scope) : items;
  }

  attach(target: EventTarget, options?: { capture?: boolean }): Terminable {
    const capture = options?.capture === true;
    const slotKey = capture ? 'capture' : 'bubble';
    let entry = this.attachments.get(target);
    if (!entry) {
      entry = {};
      this.attachments.set(target, entry);
    }
    let record = entry[slotKey];
    if (!record) {
      const subscription = listen(
        target,
        'keydown',
        (event) => {
          if (isKeyEventLike(event)) {
            this.dispatch(event);
          }
        },
        capture
      );
      record = { count: 0, subscription };
      entry[slotKey] = record;
    }
    record.count += 1;

    let active = true;
    return {
      terminate: () => {
        if (!active) {
          return;
        }
        active = false;
        record.count -= 1;
        if (record.count <= 0) {
          record.subscription.terminate();
          if (entry[slotKey] === record) {
            delete entry[slotKey];
          }
        }
      },
    };
  }

  dispatch(event: KeyEventLike): boolean {
    if (event.defaultPrevented) {
      return false;
    }
    const ordered = [...this.bindings.values()].reverse();
    for (const scope of SCOPE_ORDER) {
      for (const binding of ordered) {
        if (binding.scope !== scope) {
          continue;
        }
        if (scope === 'panel') {
          if (binding.panelId === undefined || binding.panelId !== this.focusedPanelId) {
            continue;
          }
        }
        if (event.repeat && binding.allowRepeat !== true) {
          continue;
        }
        if (binding.allowInInputs !== true && isEditableTarget(event.target)) {
          continue;
        }
        if (!binding.chords.some((chord) => matchesChord(event, chord))) {
          continue;
        }
        if (binding.when && !binding.when(event)) {
          continue;
        }
        let seen = this.executedByBinding.get(binding);
        if (seen?.has(event)) {
          continue;
        }
        if (!seen) {
          seen = new WeakSet<object>();
          this.executedByBinding.set(binding, seen);
        }
        seen.add(event);

        const result = binding.run(event);
        if (result !== false) {
          event.preventDefault();
          return true;
        }
      }
    }
    return false;
  }
}

export const commandRouter = new CommandRouter();
