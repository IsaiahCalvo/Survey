import { isPalmContact } from './touchContact.js';

export const PALM_GRACE_MS = 350;
export const STYLUS_PALM_DIAMETER_PX = 30;

export function createStylusPalmRejection({ graceMs = PALM_GRACE_MS, now = () => performance.now() } = {}) {
  const penPointers = new Set();
  let liftedAt = -Infinity;
  return {
    penPointers,
    update(event) {
      if (event.pointerType !== 'pen') return;
      if (event.type === 'pointerdown') penPointers.add(event.pointerId);
      if ((event.type === 'pointerup' || event.type === 'pointercancel')
        && penPointers.delete(event.pointerId) && penPointers.size === 0) liftedAt = now();
    },
    isPenDown: () => penPointers.size > 0,
    isPalm(contact) {
      if (!contact || contact.touchType === 'stylus'
        || (contact.pointerType && contact.pointerType !== 'touch')) return false;
      return penPointers.size > 0 || now() - liftedAt < graceMs
        || isPalmContact(contact, STYLUS_PALM_DIAMETER_PX);
    },
    reset({ preserveGrace = true } = {}) {
      if (!preserveGrace) liftedAt = -Infinity;
      else if (penPointers.size) liftedAt = now();
      penPointers.clear();
    },
  };
}

export function pointerSamples(event) {
  const samples = event.getCoalescedEvents?.();
  return samples?.length ? samples : [event];
}

export function penSampleFields(sample, pointerType = sample.pointerType) {
  const isPen = pointerType === 'pen';
  return {
    t: sample.timeStamp,
    k: pointerType,
    p: isPen && sample.pressure > 0 && sample.pressure <= 1 && sample.pressure !== 0.5
      ? sample.pressure : undefined,
    tiltX: isPen ? sample.tiltX : undefined,
    tiltY: isPen ? sample.tiltY : undefined,
  };
}
