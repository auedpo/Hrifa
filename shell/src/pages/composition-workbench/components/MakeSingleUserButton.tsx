import { ActionIcon, CopyGlyph } from '../../../ui';

interface MakeSingleUserButtonProps {
  /** How many users the data-block has; below 2 it is already single user and the button is disabled. */
  users: number;
  /** "this object" in Properties, "this place" on the Desk: used in the tooltip. */
  who: string;
  disabled?: boolean;
  onClick: () => void;
}

/**
 * Make single user as a small copy icon (Blender: the user count is the button; here a compact icon
 * keeps the rows narrow). The accessible name stays "Make single user" for screen readers and tests.
 */
export function MakeSingleUserButton({ users, who, disabled, onClick }: MakeSingleUserButtonProps) {
  const single = users < 2;
  return (
    <ActionIcon
      size="sm"
      variant="default"
      aria-label="Make single user"
      disabled={disabled || single}
      data-info={
        single
          ? 'Only one place uses this data-block, so it is already single user.'
          : `Make single user: give ${who} its own copy, named as a variation. The other places keep the original.`
      }
      onClick={onClick}
    >
      <CopyGlyph />
    </ActionIcon>
  );
}
