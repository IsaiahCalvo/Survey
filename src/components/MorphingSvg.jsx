/*
 * An svg whose drawing turns smoothly into the next one (KAL-1064).
 *
 * Owner 2026-12-30: "I want it to be all perfectly smooth animations between
 * all these." React keeps drawing the real svg. When `look` changes, a second
 * svg over it plays the steps from what was on screen to the new drawing, and
 * the real one shows again in the same frame as the last step. `look` is what a
 * press picks (a style, a head, a hatch). A size or a colour being dragged
 * keeps the same look and just redraws.
 */
import { Component, createRef } from 'react';
import { SAMPLE_MORPH_MS, drawingNow, playDrawing, readDrawing, stopDrawing } from '../utils/sampleMorph.js';
import { prefersReducedMotion } from '../utils/motion.js';

/** A class for getSnapshotBeforeUpdate: what is on screen, read only when a
    press changes the look, just before React puts the next drawing in. */
export default class MorphingSvg extends Component {
  real = createRef();

  steps = createRef();

  goal = '';

  getSnapshotBeforeUpdate(before) {
    if (before.look === this.props.look || prefersReducedMotion()) return null;
    const over = this.steps.current;
    return over.childNodes.length ? drawingNow(over) : readDrawing(this.real.current);
  }

  componentDidUpdate(_props, _state, from) {
    const over = this.steps.current;
    if (from) this.play(from);
    // The new look's own colour can land one render later: aim at that instead.
    else if (over.childNodes.length && this.real.current.innerHTML !== this.goal) this.play(drawingNow(over));
  }

  componentWillUnmount() { stopDrawing(this.steps.current); }

  play(from) {
    const [shown, over] = [this.real.current, this.steps.current];
    // Colours must be read as they will be, not at the start of their glide.
    shown.setAttribute('data-morph-to', '');
    this.goal = shown.innerHTML;
    over.style.display = '';
    const rest = () => {
      over.innerHTML = '';
      over.style.display = 'none';
      shown.style.opacity = '';
      shown.removeAttribute('data-morph-to');
    };
    if (playDrawing(over, from, readDrawing(shown), { ms: this.props.ms ?? SAMPLE_MORPH_MS, done: rest })) shown.style.opacity = '0';
    else rest();
  }

  render() {
    const { look: _look, ms: _ms, children, ...svg } = this.props;
    return (
      <>
        <svg ref={this.real} {...svg}>{children}</svg>
        <svg ref={this.steps} {...svg} data-morph-steps="true" aria-hidden="true" style={{ display: 'none', pointerEvents: 'none' }} />
      </>
    );
  }
}
