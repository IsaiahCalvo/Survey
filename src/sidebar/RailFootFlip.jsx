/**
 * RailFootFlip - the left rail's foot glides when a panel opens or closes
 * (owner 2026-12-02: "the annotation history and sync status get shoved ...
 * the keyboard shortcuts and the show or hide toolbars just jump down ...
 * nothing should get pushed or shoved abruptly").
 *
 * With no panel open, History and the faces stack in the rail's column; with
 * a panel open they sit in one row across the rail and the panel. The buttons
 * over them (Toolbars, Keyboard shortcuts, pinned tools) and your picture
 * hold still (owner 2026-12-27: the rail's icons must not shift when a panel
 * opens): the rail keeps the room the taller stack had, as --rail-foot-hold,
 * so only History travels. Each of those carries
 * `data-rail-flip="<name>"`. Just before React changes the rail
 * (getSnapshotBeforeUpdate runs before any DOM change of the commit, which
 * is why this is a class) every one is measured; right after, each is drawn
 * back at its old place with a transform and eased into its new one, on the
 * panel's own 200ms slide, so the foot moves with the panel. A thing whose
 * size changes a lot on the way (the sync dot growing into the sync pill,
 * the faces turning from a column into a row) also fades in. Transforms and
 * opacity only; nothing under reduced motion.
 *
 * `also` is a second thing that changes the foot without a panel (the "Show
 * pinned tools" button coming or going, or a second person coming into the
 * file or leaving it, whose face goes under yours): the buttons glide the same
 * way and the one that arrives fades in, but the panel's band is left alone.
 */
import { Component } from 'react';
import { prefersReducedMotion } from '../surveyRailMorph.js';
import { RAIL_FOOT_FLIP_EASE, RAIL_FOOT_FLIP_MS, keepFlipStartOnScreen, measureRailFlipBoxes, railFootFlipFrames } from './railFootFlip.js';

const FLIP_ID = 'rail-foot-flip';
// Further than anything in the foot travels on its way into the band.
const BAND_CLIP_REACH = 400;
// The desktop panel beside the rail (PDFSidebar panelFrameProps).
const PANEL_SELECTOR = '.left-rail__panel';

function cancelFlips(node) {
  node.getAnimations?.().forEach((animation) => {
    if (animation.id === FLIP_ID) animation.cancel();
  });
}

export default class RailFootFlip extends Component {
  getSnapshotBeforeUpdate(prevProps) {
    if (prevProps.watch && !this.props.watch) {
      this.stackHeight = this.props.rootRef?.current?.querySelector?.('[data-presence-footer="collapsed"]')?.offsetHeight || 0;
    }
    if ((prevProps.watch === this.props.watch && prevProps.also === this.props.also) || !this.props.enabled) return null;
    if (prefersReducedMotion()) return null;
    const root = this.props.rootRef?.current;
    const boxes = measureRailFlipBoxes(root);
    // The open band's box, for the copy that carries it away on a close.
    const band = root?.querySelector?.('[data-presence-footer="expanded"]');
    if (band) boxes.bandRect = band.getBoundingClientRect();
    // And the open panel's height: it keeps it while it slides away.
    const panel = this.props.watch ? root?.querySelector?.(PANEL_SELECTOR) : null;
    if (panel) boxes.panelHeight = panel.getBoundingClientRect().height;
    return boxes;
  }

  componentDidUpdate(prevProps, _prevState, before) {
    if (prevProps.watch && !this.props.watch) this.keepStackRoom();
    if (prevProps.watch !== this.props.watch) this.leavingPanelHeight = this.props.watch ? before?.panelHeight : 0;
    this.holdPanelHeight();
    if (!before && this.leavingBand) {
      if (this.props.watch) this.drawLeavingBand(this.props.rootRef?.current);
      else this.leavingBand = null;
    }
    if (!before || before.size === 0) return;
    const watchChanged = prevProps.watch !== this.props.watch;
    const root = this.props.rootRef?.current;
    if (!root?.querySelectorAll) return;
    root.querySelectorAll('[data-rail-flip]').forEach((node) => {
      const from = before.get(node.getAttribute('data-rail-flip'));
      if (typeof node.animate !== 'function') return;
      // A button that came with `also` (Show pinned tools) fades in where
      // it lands while the others glide aside for it.
      if (!from) {
        if (!watchChanged) node.animate([{ opacity: 0 }, { opacity: 1 }], { duration: RAIL_FOOT_FLIP_MS, easing: RAIL_FOOT_FLIP_EASE, id: FLIP_ID });
        return;
      }
      // A glide still running (the panel turned back mid-slide): `from` was
      // read where it is drawn now; drop it before reading where it rests,
      // so the new glide starts from the drawn spot instead of jumping.
      cancelFlips(node);
      const frames = railFootFlipFrames(from, node.getBoundingClientRect(), { fromTop: !watchChanged && node.getAttribute('data-rail-flip') === 'presence' });
      if (!frames) return;
      node.animate(keepFlipStartOnScreen(frames, node.getBoundingClientRect(), 0), { duration: RAIL_FOOT_FLIP_MS, easing: RAIL_FOOT_FLIP_EASE, id: FLIP_ID });
    });
    // Only `also` changed: the panel and its band stay as they are.
    if (!watchChanged) return;
    // The one-row band arrives with the panel: it opens out from the rail's
    // edge as the panel slides out from under the rail.
    // Only its width is clipped: sync and History glide into the band from
    // above, so the clip reaches far past its top and bottom.
    const band = this.props.watch ? null : root.querySelector('[data-presence-footer="expanded"]');
    if (band && typeof band.animate === 'function') {
      const railW = this.props.railWidth || 48;
      const w = band.getBoundingClientRect().width;
      if (w > railW) {
        band.animate([
          { clipPath: `inset(-${BAND_CLIP_REACH}px ${Math.round(w - railW)}px -${BAND_CLIP_REACH}px 0px)` },
          { clipPath: `inset(-${BAND_CLIP_REACH}px 0px -${BAND_CLIP_REACH}px 0px)` },
        ], { duration: RAIL_FOOT_FLIP_MS, easing: RAIL_FOOT_FLIP_EASE, id: FLIP_ID });
      }
    }
    // Closing: the band went in this commit. An empty copy of it
    // (PDFSidebar, data-presence-footer="leaving") lies where it was, over
    // the panel's foot only, so the leaving panel never grows taller in one
    // frame; it shrinks back to the rail's edge with the panel's slide, and
    // the panel drops it once the slide ends. The copy mounts in the commit
    // right after this one (PDFSidebar sets panelLeaving in a layout effect,
    // still before the frame is painted), so the band's box waits for it.
    this.leavingBand = this.props.watch && before.bandRect ? before.bandRect : null;
    this.drawLeavingBand(root);
  }

  // Opening: the room the stack had over the band's height, kept under the
  // rail's buttons. Read here, before the glides below measure where each rests.
  keepStackRoom() {
    const root = this.props.rootRef?.current;
    const band = root?.querySelector?.('[data-presence-footer="expanded"]')?.offsetHeight || 0;
    if (this.stackHeight && band) root.style?.setProperty?.('--rail-foot-hold', `${Math.max(0, this.stackHeight - band)}px`);
  }

  // Closing: the band leaves the layout in the close's commit, so the column
  // the panel sits in is a band taller (41px) at once. The leaving panel keeps
  // the height it had, so its box never stretches mid-slide (Codex, Dec 2);
  // the band's copy covers the strip under it. Like the copy, the leaving
  // panel is drawn from the commit after the close's (PDFSidebar renders it
  // again once panelLeaving is set, in a layout effect, before the frame is
  // painted), so this runs on every update and holds the first panel it
  // finds. It drops out of the DOM when its slide ends; a panel that turns
  // back mid-slide (reopened) fills its column again, under the band that
  // came back with it.
  holdPanelHeight() {
    const panel = this.props.rootRef?.current?.querySelector?.(PANEL_SELECTOR);
    const height = this.props.watch ? this.leavingPanelHeight : 0;
    if (height > 0 && panel?.style && panel !== this.heldPanel) {
      panel.style.height = `${height}px`;
      this.heldPanel = panel;
    } else if (!this.props.watch && this.heldPanel) {
      this.heldPanel.style.height = '';
      this.heldPanel = null;
    }
  }

  drawLeavingBand(root) {
    const rect = this.leavingBand;
    const leaving = rect && root?.querySelector?.('[data-presence-footer="leaving"]');
    if (!leaving) return;
    this.leavingBand = null;
    const railW = this.props.railWidth || 48;
    const { width: w, height: h } = rect;
    if (!(w > railW && h > 0) || typeof leaving.animate !== 'function') return;
    Object.assign(leaving.style, {
      display: 'block',
      boxSizing: 'border-box',
      height: `${h}px`,
      marginTop: `${-h}px`,
    });
    leaving.animate([
      { clipPath: `inset(0px 0px 0px ${railW}px)` },
      { clipPath: `inset(0px ${Math.round(w - railW)}px 0px ${railW}px)` },
    ], { duration: RAIL_FOOT_FLIP_MS, easing: RAIL_FOOT_FLIP_EASE, id: FLIP_ID, fill: 'forwards' });
  }

  render() {
    return null;
  }
}
