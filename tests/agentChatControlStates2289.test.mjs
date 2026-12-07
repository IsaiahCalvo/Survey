// #2289: the agent chat's controls snapped on hover (no transition), their
// press looked like rest (the glyph rule wiped the plate, the gold and red
// buttons included), and the panel opened and closed in one frame. Suite
// rules: 150 ms state changes, pressed darker than rest, a coloured button
// keeps its own pressed tone, a panel glides in 200 ms.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../src/components/surveyAgentPanel.css', import.meta.url), 'utf8')
  .replace(/\/\*[\s\S]*?\*\//g, '');
const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(([, sel, body]) => ({ sel: sel.trim(), body }));
const bodyOf = (pred) => rules.filter((r) => pred(r.sel)).map((r) => r.body).join('\n');

test('chat controls change state over --motion-state, never transition: all', () => {
  assert.doesNotMatch(css, /transition:\s*all\b/);
  for (const cls of ['survey-agent__icon', 'survey-agent__suggestion', 'survey-agent__send', 'survey-agent__undo']) {
    const body = bodyOf((s) => s.split(',').some((part) => part.trim() === `.${cls}`) && !s.includes(':'));
    assert.match(body, /transition:[^;]*background-color var\(--motion-state/, `${cls} hovers over --motion-state`);
  }
});

test('a press is at once and paints the pressed fill, out-ranking the glyph rule', () => {
  const press = rules.filter((r) => /:active/.test(r.sel) && r.sel.startsWith('.survey-agent.survey-agent.survey-agent.survey-agent '));
  // A finger press (data-press, set by glyphOnlyButtons.js) shows the same.
  for (const r of press) assert.match(r.sel, /:is\(:active, \[data-press\]\)/, `${r.sel} also takes a finger press`);
  const grey = press.find((r) => r.sel.includes('.survey-agent__icon') && /var\(--pressed\)\s*!important/.test(r.body));
  assert.ok(grey, 'grey chat controls press to --pressed');
  const gold = press.find((r) => r.sel.includes('.survey-agent__send:not(.is-on)') && /var\(--accent-press\)\s*!important/.test(r.body));
  assert.ok(gold, 'the gold send / Hands-free button presses to --accent-press');
  const red = press.find((r) => r.sel.includes('.survey-agent__handsfree') && r.sel.includes('.is-on') && /var\(--danger-press\)\s*!important/.test(r.body));
  assert.ok(red, 'a red (on) button presses to --danger-press');
  assert.ok(press.some((r) => /transition-duration:\s*0s/.test(r.body)), 'pressed shows at once');
});

test('the panel opens and closes in one --motion-panel glide, not in one frame', () => {
  const hidden = bodyOf((s) => s === '.survey-agent[hidden]');
  assert.doesNotMatch(hidden, /display:\s*none/);
  assert.match(hidden, /visibility:\s*hidden/);
  assert.match(hidden, /opacity:\s*0/);
  assert.match(hidden, /pointer-events:\s*none/);
  assert.match(hidden, /visibility 0s linear var\(--motion-panel/);
  const shown = bodyOf((s) => s === '.survey-agent');
  assert.match(shown, /opacity var\(--motion-panel/);
  assert.match(shown, /transform var\(--motion-panel/);
  assert.doesNotMatch(shown + hidden, /transition:[^;]*\b(width|height)\b/);
  assert.match(css, /@starting-style/);
});
