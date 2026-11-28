export type CommandScope = 'modal' | 'panel' | 'global';

export interface KeyChord {
  key?: string;
  code?: string;
  mod?: boolean;
  ctrl?: boolean;
  meta?: boolean;
  alt?: boolean;
  shift?: boolean;
}

export interface KeyEventLike {
  key: string;
  code: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  repeat: boolean;
  defaultPrevented: boolean;
  target: EventTarget | null;
  preventDefault(): void;
  stopPropagation(): void;
}

export interface CommandBinding {
  id: string;
  label: string;
  scope: CommandScope;
  panelId?: string;
  chords: readonly KeyChord[];
  allowInInputs?: boolean;
  allowRepeat?: boolean;
  when?: (event: KeyEventLike) => boolean;
  run: (event: KeyEventLike) => boolean | void;
}
