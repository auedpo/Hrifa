import { useEffect } from 'react';
import { pitchFromMidicents } from '../../../lib/pitch-output/pitch';
import { useLiveAudition } from '../audio/liveAudition';
import { createNotePacketPerformancePlan } from '../audio/performancePlans';
import { PREVIEW_BUS_ID } from '../audio/types';
import { useCompositionSettingsStore } from '../compositionSettings';
import type { NoteEventValue } from '../melodicization';
import type { DataPacket } from '../model';
import { musicalDuration, musicalPosition } from '../musicalTime';
import { transportTimeline } from '../transport';
import { useNodePreview } from '../useNodePreview';
import type { ChordSession } from './chordSession';
import type { PlacedNote } from './placement';

/**
 * The Chords tool's audition: sounds one chord on the persistent Preview channel (`noteOn`/`noteOff`)
 * when available so transport and FX tails stay untouched, falling back to `useNodePreview` for
 * legacy mock engines. A component of its own, mounted by the session's provider only while the
 * active claim wants the picker. Sound only ever starts from a click, never a hover.
 */
export function ChordAudition({ sourceId, session }: { sourceId: string; session: ChordSession }) {
  // The tempo is read when a chord sounds, never subscribed to: a tempo change redraws nothing here.
  const settingsStore = useCompositionSettingsStore();
  const liveAudition = useLiveAudition(PREVIEW_BUS_ID);
  const preview = useNodePreview({
    instanceId: sourceId,
    volume: 30,
    transportPlay: () => undefined,
  });
  const sink = (notes: PlacedNote[], velocity = 0.8) => {
    if (notes.length === 0) {
      return;
    }
    const pitches = notes.map(
      (note) => note.pitch ?? pitchFromMidicents(Math.round(note.pitchMidicents))
    );
    const gateMs = Math.max(260, Math.min(900, Math.round((notes[0].duration || 1) * 350)));
    if (liveAudition.audition(sourceId, pitches, { velocity, durationMs: gateMs })) {
      return;
    }
    // At least a quarter note, so a short grid step is still heard.
    const length = Math.max(1, notes[0].duration);
    const chordPacket: DataPacket<NoteEventValue> = {
      kind: 'events',
      domain: 'note',
      encoding: 'midicent',
      items: [
        {
          id: 'chord',
          value: {
            onset: musicalPosition(0),
            interOnset: musicalDuration(length),
            duration: musicalDuration(length),
            pitches,
            velocity,
          },
          label: 'chord',
          provenance: [],
        },
      ],
      warnings: [],
    };
    try {
      const plan = createNotePacketPerformancePlan({
        sourceId,
        packet: chordPacket,
        timeline: transportTimeline(settingsStore.get().transport),
      });
      void preview.play(plan, 'Auditioning chord.');
    } catch {
      // Nothing to hear is not an error worth showing.
    }
  };
  // Registered during render (a click in the same commit can sound) and again in an effect, so a
  // StrictMode cleanup that ran with the setup still pending never leaves the sink empty.
  session.auditionSink = sink;
  useEffect(() => {
    session.auditionSink = sink;
    return () => {
      if (session.auditionSink === sink) {
        session.auditionSink = null;
      }
    };
  });
  return null;
}
