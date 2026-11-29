import type { PropsWithChildren, ReactNode } from 'react';
import { Group, Text } from '@mantine/core';
import { Surface } from '../../../components/Surface/Surface';
import { ActionIcon } from '../../../ui';
import type { DataPacket } from '../model';
import classes from './Module.module.css';

interface NodeShellProps extends PropsWithChildren {
  name: string;
  status?: ReactNode;
  output?: ReactNode;
  footer?: ReactNode;
  onReset?(): void;
}

interface NodeSectionProps extends PropsWithChildren {
  label: string;
  grow?: boolean;
}

export function NodeShell({ name, status, output, footer, onReset, children }: NodeShellProps) {
  return (
    <Surface tone="inset" p={0} className={classes.root}>
      <Group className={classes.header} justify="space-between" wrap="nowrap">
        <Group gap="xs" wrap="nowrap">
          <span className={classes.nodeIndicator} aria-hidden="true" />
          <Text truncate>
            {name}
          </Text>
          {status && (
            <Text c="dimmed" truncate>
              {status}
            </Text>
          )}
        </Group>
        {onReset && (
          <ActionIcon variant="subtle" size="sm" aria-label={`Reset ${name}`} onClick={onReset}>
            ↺
          </ActionIcon>
        )}
      </Group>
      <div className={classes.sections}>{children}</div>
      {output && <div className={classes.output}>{output}</div>}
      {footer && <div className={classes.footer}>{footer}</div>}
    </Surface>
  );
}

export function NodeOutput({
  name,
  packet,
  stacked,
  children,
}: PropsWithChildren<{
  name: string;
  packet: DataPacket;
  /** Name above details, for narrow places such as the inspector; the default is one line. */
  stacked?: boolean;
}>) {
  const domain = packet.domain === 'pitchClass' ? 'pitch-class' : packet.domain;
  const role =
    packet.role === 'interOnset'
      ? 'inter-onset'
      : packet.role === 'interUnit'
        ? 'inter-unit'
        : packet.role === 'pitchMaterial'
          ? 'pitch-material'
          : packet.role;
  const description = [packet.kind, domain, packet.encoding, role, packet.frame?.topology]
    .filter(Boolean)
    .join(' | ');
  const extent = packet.frame?.extent;
  const start =
    packet.role === 'interOnset' && (packet.frame?.origin ?? 0) > 0
      ? `starts +${packet.frame!.origin}`
      : '';
  const unit = packet.frame?.unit ?? 'unit';
  const musicalExtent = packet.frame?.musicalExtent?.quarterNotes;
  const extentDescription = musicalExtent
    ? `${musicalExtent.numerator}${musicalExtent.denominator === 1 ? '' : `/${musicalExtent.denominator}`} quarter note${musicalExtent.numerator === musicalExtent.denominator ? '' : 's'}`
    : extent !== undefined
      ? `${extent} ${unit}${extent === 1 ? '' : 's'}`
      : '';
  if (stacked) {
    return (
      <div className={classes.outputStacked}>
        <Text>{name}</Text>
        <Text c="dimmed">
          {description} | {packet.items.length} items
          {extentDescription ? ` | ${extentDescription}` : ''}
          {start ? ` | ${start}` : ''}
        </Text>
        {children}
      </div>
    );
  }
  return (
    <Group justify="space-between" gap="xs" wrap="nowrap">
      <Group gap="xs" wrap="nowrap" className={classes.outputSummary}>
        <Text tt="uppercase" c="dimmed">
          Output
        </Text>
        <Text truncate>
          {name}
        </Text>
        <Text c="dimmed" truncate>
          {description} | {packet.items.length} items
          {extentDescription ? ` | ${extentDescription}` : ''}
          {start ? ` | ${start}` : ''}
        </Text>
      </Group>
      {children}
    </Group>
  );
}

export function NodeSection({ label, grow, children }: NodeSectionProps) {
  return (
    <section className={classes.section} data-grow={grow || undefined}>
      <Text className={classes.sectionLabel} tt="uppercase">
        {label}
      </Text>
      <div className={classes.sectionContent}>{children}</div>
    </section>
  );
}
