// src/mobile/MobileStripPresence.jsx
//
// The phone tool settings strip glides instead of popping (owner 2026-12-02:
// "nothing should get pushed or shoved abruptly"; SUITE-RULES Motion, a second
// toolbar row is --motion-panel). MobileToolProperties decides for itself
// whether it draws a strip (it returns null for Pan, a strip per tool
// otherwise, and a different root for some tools), so this wraps it from the
// outside and watches the strip's DOM node across each update:
//
//   no strip -> strip     the new strip slides down from under the header
//                         (data-strip-motion="enter", mobilePdfViewer.css);
//   strip -> no strip     the old strip stays on screen as an inert ghost and
//                         slides back up, then is removed;
//   strip -> other strip  (the tool changed) the old strip fades out as a
//                         ghost over the new one: a crossfade over
//                         --motion-state, with no slide.
//
// The ghost is the strip's own DOM: a node React has just removed (React leaves
// a deleted subtree intact), or a copy taken in getSnapshotBeforeUpdate when
// React reuses the same node for the next tool. It lives in a sibling box React
// never renders into, loses data-mobile-tool-properties (so the active-space
// chip and the viewer stop counting it at once) and takes no taps. Under
// reduced motion there is no ghost and no entry: the strip changes at once.

import { Component, createRef } from 'react';
import { MOTION_MS, prefersReducedMotion } from '../utils/motion.js';

const STRIP_SELECTOR = ':scope > [data-mobile-tool-properties]';
const GHOST_DROPPED_ATTRIBUTES = [
  'data-mobile-tool-properties',
  'data-viewer-occluder',
  'data-viewer-top-reserve',
  'data-viewer-top-push',
  'data-rich-text-toolbar',
  'data-mobile-text-markup-controls',
  'data-strip-motion',
  'role',
  'id',
];

/** What a strip is for: when this changes, the tool (or its mode) changed. */
export function stripMotionKey(api) {
  if (!api) return '';
  return [
    api.contextTool || api.activeTool || '',
    api.regionEditing ? 'area' : '',
    api.showSurveyPanel ? 'survey' : '',
    api.richTextEditor ? 'typing' : '',
    api.hasLiveTextSelection ? 'range' : '',
  ].join('|');
}

/** How a strip change should look: 'enter' | 'exit' | 'swap' | null. */
export function resolveStripTransition({ before = null, after = null, beforeLabel = null, afterLabel = null } = {}) {
  if (!before && after) return 'enter';
  if (before && !after) return 'exit';
  if (before && after && (before !== after || beforeLabel !== afterLabel)) return 'swap';
  return null;
}

export default class MobileStripPresence extends Component {
  hostRef = createRef();

  ghostHostRef = createRef();

  ghostTimer = 0;

  componentWillUnmount() {
    this.clearGhost();
  }

  getSnapshotBeforeUpdate(prevProps) {
    const node = this.hostRef.current?.querySelector?.(STRIP_SELECTOR) || null;
    if (!node || prefersReducedMotion()) return { node: null };
    // Copy only when the tool changed: React may reuse this node for the next
    // strip, and then the copy is the only picture of the old one left.
    const toolChanged = stripMotionKey(prevProps.api) !== stripMotionKey(this.props.api);
    return {
      node,
      label: node.getAttribute('aria-label'),
      copy: toolChanged ? node.cloneNode(true) : null,
    };
  }

  componentDidUpdate(_prevProps, _prevState, snapshot) {
    if (!snapshot || prefersReducedMotion()) return;
    const before = snapshot.node;
    const after = this.hostRef.current?.querySelector?.(STRIP_SELECTOR) || null;
    const transition = resolveStripTransition({
      before,
      after,
      beforeLabel: snapshot.label,
      afterLabel: after?.getAttribute('aria-label') ?? null,
    });
    if (!transition) return;
    if (transition === 'enter') {
      this.clearGhost();
      after.setAttribute('data-strip-motion', 'enter');
      const done = (event) => {
        if (event && event.target !== after) return;
        after.removeAttribute('data-strip-motion');
        after.removeEventListener('animationend', done);
      };
      after.addEventListener('animationend', done);
      return;
    }
    // The old strip itself once React has let it go; else the copy.
    const ghost = before.isConnected ? snapshot.copy : before;
    if (!ghost) return;
    this.showGhost(ghost, transition);
    if (transition === 'swap') after.removeAttribute('data-strip-motion');
  }

  showGhost(ghost, transition) {
    const box = this.ghostHostRef.current;
    if (!box) return;
    this.clearGhost();
    // Nothing that finds strips by their marks (the space chip, the viewer's
    // top room, the text editor's opt-out, focus by id) may find the ghost.
    GHOST_DROPPED_ATTRIBUTES.forEach((name) => ghost.removeAttribute(name));
    ghost.querySelectorAll('[id]').forEach((node) => node.removeAttribute('id'));
    ghost.setAttribute('data-strip-ghost', transition);
    ghost.setAttribute('aria-hidden', 'true');
    ghost.inert = true;
    box.appendChild(ghost);
    const ms = transition === 'exit' ? MOTION_MS.panel : MOTION_MS.state;
    this.ghostTimer = setTimeout(() => this.clearGhost(), ms + 20);
  }

  clearGhost() {
    if (this.ghostTimer) clearTimeout(this.ghostTimer);
    this.ghostTimer = 0;
    const box = this.ghostHostRef.current;
    if (box) box.replaceChildren();
  }

  render() {
    return (
      <>
        <div ref={this.hostRef} className="mobile-pdf-properties-host">{this.props.children}</div>
        <div ref={this.ghostHostRef} className="mobile-pdf-properties-ghosts" aria-hidden="true" />
      </>
    );
  }
}
