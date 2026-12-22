// Drawboard PDF (support article "Pen, Highlighter and Eraser Tools"): with an
// active pen (a Surface Pen, a Wacom pen), the eraser on the back end of the
// pen erases, whatever tool is picked. Pointer Events report that end as a
// pen pointer with button 5 on press and bit 32 in `buttons` while it touches.

/** Is this pointer the pen's eraser end touching the screen? */
export function isPenEraserEnd(event) {
  if (!event || event.pointerType !== 'pen') return false;
  return event.button === 5 || ((Number(event.buttons) || 0) & 32) === 32;
}

/** A press the eraser takes: the main button, or the pen's eraser end. */
export function isEraserPress(event) {
  return Boolean(event) && (event.button === 0 || isPenEraserEnd(event));
}

/**
 * What a pen press on the page does to the tool:
 * - the eraser end on any other tool picks the Eraser, remembering the tool;
 * - the pen's tip on that Eraser puts the remembered tool back.
 * Returns { tool, flippedFrom } for a switch, or null to leave things be.
 * A mouse, a finger, or an Eraser the person picked themselves never switches.
 */
export function penFlipStep({ event, activeTool, flippedFrom }) {
  if (!event || event.pointerType !== 'pen') return null;
  if (isPenEraserEnd(event)) {
    if (activeTool === 'eraser') return null;
    return { tool: 'eraser', flippedFrom: activeTool };
  }
  if (flippedFrom && activeTool === 'eraser' && event.button === 0) {
    return { tool: flippedFrom, flippedFrom: null };
  }
  return null;
}

/** The same press again, for the surface the new tool puts under the pen. */
export function copyPointerDown(event, View = globalThis.PointerEvent) {
  const init = {
    bubbles: true, cancelable: true, composed: true,
    clientX: event.clientX, clientY: event.clientY, screenX: event.screenX, screenY: event.screenY,
    button: event.button, buttons: event.buttons,
    pointerId: event.pointerId, pointerType: event.pointerType, isPrimary: event.isPrimary,
    pressure: event.pressure, tiltX: event.tiltX, tiltY: event.tiltY, width: event.width, height: event.height,
    shiftKey: event.shiftKey, altKey: event.altKey, ctrlKey: event.ctrlKey, metaKey: event.metaKey,
  };
  return new View('pointerdown', init);
}
