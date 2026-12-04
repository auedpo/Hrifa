import type { PointerEvent as ReactPointerEvent } from 'react';
import { createFifthsCounter, listenHeldWheel, SHIFT_FINE } from '../../../ui/heldWheel';
import { formatGainDb, GAIN_DB_MAX, GAIN_DB_MIN } from '../audio/audioSchema';

const DB_SPAN = GAIN_DB_MAX - GAIN_DB_MIN;

export function mixerGainPct(db: number | null): number {
  if (db === null || !Number.isFinite(db) || db <= GAIN_DB_MIN) {
    return 0;
  }
  return Math.max(0, Math.min(100, ((db - GAIN_DB_MIN) / DB_SPAN) * 100));
}

export function formatMixerPan(pan: number): string {
  if (Math.abs(pan) < 0.02) {
    return 'center';
  }
  const pct = Math.round(Math.abs(pan) * 100);
  return pan < 0 ? `${pct}% L` : `${pct}% R`;
}

/**
 * Ends a press whose element may unmount mid-press (M10 review: a strip removed by Ctrl+Z while held never
 * gets its own pointerup or lostpointercapture, which left the held-wheel listener swallowing every wheel).
 * Bubble phase, so a normal release reaches the strip's own handler first and commits; this one only cleans up.
 */
function onReleaseAnywhere(pointerId: number, end: () => void): () => void {
  const onEnd = (ev: PointerEvent) => {
    if (ev.pointerId === pointerId) {
      end();
    }
  };
  window.addEventListener('pointerup', onEnd);
  window.addEventListener('pointercancel', onEnd);
  return () => {
    window.removeEventListener('pointerup', onEnd);
    window.removeEventListener('pointercancel', onEnd);
  };
}

/**
 * One held-wheel step of a gain (M10): 1 dB per notch, 0.2 dB with Shift (M10 c), on the 0.05 dB grid. Down past the
 * minimum gives -inf (`null`); up from -inf gives the minimum (the pill's arrow keys use 0.25 dB with Shift and
 * add a step from the minimum; the wheel follows the M10 decision instead).
 */
export function stepGainDb(db: number | null, notches: number, fine: boolean): number | null {
  const delta = fine ? SHIFT_FINE : 1;
  let next = db;
  for (let index = 0; index < Math.abs(notches); index += 1) {
    if (notches > 0) {
      next =
        next === null ? GAIN_DB_MIN : Math.min(GAIN_DB_MAX, Math.round((next + delta) * 20) / 20);
    } else if (next !== null) {
      const lower = next - delta;
      next = lower < GAIN_DB_MIN ? null : Math.round(lower * 20) / 20;
    }
  }
  return next;
}

function snapGainDb(rawDb: number): number | null {
  if (rawDb < GAIN_DB_MIN) {
    return null;
  }
  return Math.max(GAIN_DB_MIN, Math.min(GAIN_DB_MAX, Math.round(rawDb * 20) / 20));
}

function applyGainDom(stripEl: HTMLElement | null, db: number | null) {
  if (!stripEl) {
    return;
  }
  const pct = mixerGainPct(db);
  const pctStr = `${pct}%`;
  const isInf = db === null;
  const isBoost = db !== null && db > 0.005;

  const tick = stripEl.querySelector<HTMLElement>('[data-role="gain-tick"]');
  if (tick) {
    tick.style.bottom = pctStr;
    if (isInf) {
      tick.dataset.inf = 'true';
    } else {
      delete tick.dataset.inf;
    }
  }
  const vu = stripEl.querySelector<HTMLElement>('[data-role="vu-pair"]');
  if (vu) {
    vu.setAttribute('aria-valuenow', String(db ?? GAIN_DB_MIN));
  }
  const footer = stripEl.querySelector<HTMLElement>('[data-role="db-footer-row"]');
  if (footer) {
    if (isBoost) {
      footer.dataset.boost = 'true';
    } else {
      delete footer.dataset.boost;
    }
    if (isInf) {
      footer.dataset.inf = 'true';
    } else {
      delete footer.dataset.inf;
    }
  }
  const fill = stripEl.querySelector<HTMLElement>('[data-role="db-footer-fill"]');
  if (fill) {
    fill.style.width = pctStr;
  }
  const readout = stripEl.querySelector<HTMLElement>('[data-role="db-readout"]');
  if (readout) {
    readout.textContent = formatGainDb(db);
  }
}

const finiteCoord = (value: number | undefined, fallback: number): number =>
  Number.isFinite(value) ? (value as number) : fallback;

export function startMixerGainDrag(
  event: ReactPointerEvent<HTMLElement>,
  opts: {
    writable: boolean;
    startGainDb: number | null;
    onPreview: (db: number | null) => void;
    onCommit: (db: number | null) => void;
  }
) {
  const { writable, startGainDb, onPreview, onCommit } = opts;
  if (!writable || event.button !== 0) {
    return;
  }
  event.preventDefault();
  event.stopPropagation();
  const target = event.currentTarget;
  target.setPointerCapture?.(event.pointerId);
  const stripEl = target.closest<HTMLElement>('[data-kind]');
  if (stripEl) {
    stripEl.dataset.dragging = 'true';
  }

  let lastY = finiteCoord(event.clientY, 0);
  let currentDb = startGainDb === null ? GAIN_DB_MIN - 0.5 : startGainDb;
  let lastSnapped: number | null = startGainDb;
  let moved = false;

  const onMove = (ev: PointerEvent) => {
    const y = finiteCoord(ev.clientY, lastY);
    const dy = lastY - y;
    lastY = y;
    moved = true;
    const rate = 0.3 * (ev.shiftKey ? SHIFT_FINE : 1);
    currentDb = Math.max(GAIN_DB_MIN - 1, Math.min(GAIN_DB_MAX, currentDb + dy * rate));
    const detented = !ev.shiftKey && Math.abs(currentDb) <= 0.45 ? 0 : currentDb;
    const next = snapGainDb(detented);
    if (next !== lastSnapped) {
      lastSnapped = next;
      applyGainDom(stripEl, next);
      onPreview(next);
    }
  };

  // Held wheel (M10): each notch steps the gain while the button is down; wheel and drag both count.
  const stopWheel = listenHeldWheel((notches, fine) => {
    const next = stepGainDb(lastSnapped, notches, fine);
    moved = true;
    currentDb = next === null ? GAIN_DB_MIN - 0.5 : next;
    if (next !== lastSnapped) {
      lastSnapped = next;
      applyGainDom(stripEl, next);
      onPreview(next);
    }
  });

  const cleanup = () => {
    stopWheel();
    stopStray();
    if (stripEl) {
      delete stripEl.dataset.dragging;
    }
    target.removeEventListener('pointermove', onMove);
    target.removeEventListener('pointerup', onUp);
    target.removeEventListener('pointercancel', onCancel);
    target.removeEventListener('lostpointercapture', onUp);
    window.removeEventListener('keydown', onKeyDown, true);
  };

  let finished = false;
  const onUp = () => {
    if (finished) {
      return;
    }
    finished = true;
    cleanup();
    if (moved && lastSnapped !== startGainDb) {
      onCommit(lastSnapped);
    }
  };

  const onCancel = () => {
    if (finished) {
      return;
    }
    finished = true;
    cleanup();
    if (moved) {
      applyGainDom(stripEl, startGainDb);
      onPreview(startGainDb);
    }
  };

  const onKeyDown = (ev: KeyboardEvent) => {
    if (ev.key === 'Escape') {
      ev.preventDefault();
      ev.stopPropagation();
      onCancel();
    }
  };

  target.addEventListener('pointermove', onMove);
  target.addEventListener('pointerup', onUp);
  target.addEventListener('pointercancel', onCancel);
  target.addEventListener('lostpointercapture', onUp);
  window.addEventListener('keydown', onKeyDown, true);
  const stopStray = onReleaseAnywhere(event.pointerId, () => {
    if (!finished) {
      finished = true;
      cleanup();
    }
  });
}

function applyPanDom(panRowEl: HTMLElement | null, trackEl: HTMLElement, pan: number) {
  trackEl.setAttribute('aria-valuenow', String(pan));
  const panPct = pan * 50;
  const bar = trackEl.querySelector<HTMLElement>('[data-role="pan-bar"]');
  if (bar) {
    bar.style.left = panPct >= 0 ? '50%' : `${50 + panPct}%`;
    bar.style.width = `${Math.abs(panPct)}%`;
    if (panPct < 0) {
      bar.dataset.dir = 'left';
    } else if (panPct > 0) {
      bar.dataset.dir = 'right';
    } else {
      delete bar.dataset.dir;
    }
  }
  const label = panRowEl?.querySelector<HTMLElement>('[data-role="pan-label"]');
  if (label) {
    label.textContent = formatMixerPan(pan);
  }
}

export function startMixerPanDrag(
  event: ReactPointerEvent<HTMLElement>,
  opts: {
    writable: boolean;
    initialPan: number;
    onPreview: (pan: number) => void;
    onCommit: (pan: number) => void;
  }
) {
  const { writable, initialPan, onPreview, onCommit } = opts;
  if (!writable || event.button !== 0) {
    return;
  }
  event.preventDefault();
  event.stopPropagation();
  const target = event.currentTarget;
  target.setPointerCapture?.(event.pointerId);
  const panRowEl = target.parentElement;

  let lastX = finiteCoord(event.clientX, 0);
  let lastY = finiteCoord(event.clientY, 0);
  let current = initialPan;
  let lastSnapped = initialPan;
  let moved = false;

  const onMove = (ev: PointerEvent) => {
    // 2D scrub matching ScrubNumber: Right or Up pans Right (+); Left or Down pans Left (-).
    const x = finiteCoord(ev.clientX, lastX);
    const y = finiteCoord(ev.clientY, lastY);
    const delta = x - lastX + (lastY - y);
    lastX = x;
    lastY = y;
    moved = true;
    const mult = ev.shiftKey ? SHIFT_FINE : 1;
    current = Math.max(-1, Math.min(1, current + (delta / 70) * 2 * mult));
    const snapped = !ev.shiftKey && Math.abs(current) <= 0.05 ? 0 : Math.round(current * 100) / 100;
    if (snapped !== lastSnapped) {
      lastSnapped = snapped;
      applyPanDom(panRowEl, target, snapped);
      onPreview(snapped);
    }
  };

  // Held wheel (M10 c): 1% per notch, 5 Shift notches per 1% (whole percent only); wheel and drag both count.
  const wholeWheel = createFifthsCounter();
  const stopWheel = listenHeldWheel((notches, fine) => {
    const next = Math.max(
      -1,
      Math.min(1, Math.round((lastSnapped + wholeWheel(notches, fine) / 100) * 100) / 100)
    );
    moved = true;
    current = next;
    if (next !== lastSnapped) {
      lastSnapped = next;
      applyPanDom(panRowEl, target, next);
      onPreview(next);
    }
  });

  const cleanup = () => {
    stopWheel();
    stopStray();
    target.removeEventListener('pointermove', onMove);
    target.removeEventListener('pointerup', onUp);
    target.removeEventListener('pointercancel', onCancel);
    target.removeEventListener('lostpointercapture', onUp);
    window.removeEventListener('keydown', onKeyDown, true);
  };

  let finished = false;
  const onUp = () => {
    if (finished) {
      return;
    }
    finished = true;
    cleanup();
    if (moved && lastSnapped !== initialPan) {
      onCommit(lastSnapped);
    }
  };

  const onCancel = () => {
    if (finished) {
      return;
    }
    finished = true;
    cleanup();
    if (moved) {
      applyPanDom(panRowEl, target, initialPan);
      onPreview(initialPan);
    }
  };

  const onKeyDown = (ev: KeyboardEvent) => {
    if (ev.key === 'Escape') {
      ev.preventDefault();
      ev.stopPropagation();
      onCancel();
    }
  };

  target.addEventListener('pointermove', onMove);
  target.addEventListener('pointerup', onUp);
  target.addEventListener('pointercancel', onCancel);
  target.addEventListener('lostpointercapture', onUp);
  window.addEventListener('keydown', onKeyDown, true);
  const stopStray = onReleaseAnywhere(event.pointerId, () => {
    if (!finished) {
      finished = true;
      cleanup();
    }
  });
}

function applySendDom(sendBarEl: HTMLElement, pct: number) {
  sendBarEl.dataset.active = String(pct > 0);
  sendBarEl.setAttribute('aria-valuenow', String(pct));
  const fill = sendBarEl.querySelector<HTMLElement>('[data-role="send-fill"]');
  if (fill) {
    fill.style.width = `${pct}%`;
  }
  const activeVal = sendBarEl.querySelector<HTMLElement>('[data-role="send-live"]');
  if (activeVal) {
    activeVal.textContent = `${pct}%`;
  } else {
    const val = sendBarEl.querySelector<HTMLElement>('[data-role="send-val"]');
    if (val) {
      val.textContent = `${pct}%`;
    }
  }
}

export function startMixerSendDrag(
  event: ReactPointerEvent<HTMLElement>,
  opts: {
    writable: boolean;
    initialPct: number;
    onPreview: (pct: number) => void;
    onCommit: (pct: number) => void;
  }
) {
  const { writable, initialPct, onPreview, onCommit } = opts;
  if (!writable || event.button !== 0) {
    return;
  }
  event.preventDefault();
  event.stopPropagation();
  const target = event.currentTarget;
  target.setPointerCapture?.(event.pointerId);
  target.dataset.dragging = 'true';

  let lastX = finiteCoord(event.clientX, 0);
  let lastY = finiteCoord(event.clientY, 0);
  let current = initialPct;
  let lastRounded = initialPct;
  let moved = false;

  const onMove = (ev: PointerEvent) => {
    // 2D scrub matching ScrubNumber: Right or Up increases send %; Left or Down decreases.
    const x = finiteCoord(ev.clientX, lastX);
    const y = finiteCoord(ev.clientY, lastY);
    const delta = x - lastX + (lastY - y);
    lastX = x;
    lastY = y;
    moved = true;
    const mult = ev.shiftKey ? SHIFT_FINE : 1;
    current = Math.max(0, Math.min(100, current + (delta / 70) * 100 * mult));
    const rounded = Math.max(0, Math.min(100, Math.round(current)));
    if (rounded !== lastRounded) {
      lastRounded = rounded;
      applySendDom(target, rounded);
      onPreview(rounded);
    }
  };

  // Held wheel (M10 c): 1% per notch, 5 Shift notches per 1% (whole percent only); wheel and drag both count.
  const wholeWheel = createFifthsCounter();
  const stopWheel = listenHeldWheel((notches, fine) => {
    const next = Math.max(0, Math.min(100, Math.round(lastRounded + wholeWheel(notches, fine))));
    moved = true;
    current = next;
    if (next !== lastRounded) {
      lastRounded = next;
      applySendDom(target, next);
      onPreview(next);
    }
  });

  const cleanup = () => {
    stopWheel();
    stopStray();
    delete target.dataset.dragging;
    target.removeEventListener('pointermove', onMove);
    target.removeEventListener('pointerup', onUp);
    target.removeEventListener('pointercancel', onCancel);
    target.removeEventListener('lostpointercapture', onUp);
    window.removeEventListener('keydown', onKeyDown, true);
  };

  let finished = false;
  const onUp = () => {
    if (finished) {
      return;
    }
    finished = true;
    cleanup();
    if (moved && lastRounded !== initialPct) {
      onCommit(lastRounded);
    }
  };

  const onCancel = () => {
    if (finished) {
      return;
    }
    finished = true;
    cleanup();
    if (moved) {
      applySendDom(target, initialPct);
      const hoverVal = target.querySelector<HTMLElement>('[data-role="send-live"]');
      if (hoverVal && initialPct <= 0) {
        hoverVal.textContent = '0%';
      }
      onPreview(initialPct);
    }
  };

  const onKeyDown = (ev: KeyboardEvent) => {
    if (ev.key === 'Escape') {
      ev.preventDefault();
      ev.stopPropagation();
      onCancel();
    }
  };

  target.addEventListener('pointermove', onMove);
  target.addEventListener('pointerup', onUp);
  target.addEventListener('pointercancel', onCancel);
  target.addEventListener('lostpointercapture', onUp);
  window.addEventListener('keydown', onKeyDown, true);
  const stopStray = onReleaseAnywhere(event.pointerId, () => {
    if (!finished) {
      finished = true;
      cleanup();
    }
  });
}
