#!/usr/bin/env node
// Probe 17: what Talk actually ships to Groq/OpenAI on a typical turn. $0.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  SURVEY_AGENT_SYSTEM_PROMPT,
  buildSurveyAgentTools,
} from '../../supabase/functions/_shared/surveyAgentSpec.js';
import { compactHistory } from '../../src/agent/surveyAgentClient.js';

const here = dirname(fileURLToPath(import.meta.url));
const outDir = join(here, 'results');
mkdirSync(outDir, { recursive: true });

function bytes(x) {
  return JSON.stringify(x).length;
}

// Made-up survey. Notes contain a person and an email so we can see if they leave.
const context = {
  template: 'Collier Level 2 doors',
  answers: ['Y', 'N', 'N/A'],
  categories: [
    {
      id: 'cat-door',
      name: 'Door',
      item_count: 84,
      example_item: 'D-117',
      checklist: [
        { id: 'c1', text: 'Cables pulled' },
        { id: 'c2', text: 'Card reader installed' },
        { id: 'c3', text: 'Lock installed' },
        { id: 'c4', text: 'Closer installed' },
      ],
    },
    {
      id: 'cat-cam',
      name: 'Camera',
      item_count: 12,
      example_item: 'CAM-12',
      checklist: [
        { id: 'k1', text: 'Mounted' },
        { id: 'k2', text: 'Powered' },
      ],
    },
  ],
  entities: [
    { id: 'e1', name: 'Not Started' },
    { id: 'e2', name: 'Subcontractor' },
  ],
  modules: [{ name: 'Installation', kind: 'install', meaning: 'installed' }],
  current_module: 'Installation',
  selected_item: { id: 'm117', name: 'D-117' },
  page_on_screen: 2,
  can_edit: true,
  learned: {
    names: [['D101', 'D-1-01'], ['Maria\'s door', 'D-117']],
    wording: [['missing', 'not installed']],
  },
  placement: ['floor plan'],
};

const getItem = {
  id: 'm117',
  name: 'D-117',
  category: { id: 'cat-door', name: 'Door' },
  entity: { id: 'e2', name: 'Subcontractor' },
  checklist: context.categories[0].checklist.map((c) => ({ ...c, answer: 'Y' })),
  note: 'Confirm power with Maria Lopez (maria.lopez@example.test) tomorrow.',
  media_count: 1,
  on_plan: true,
};

const status = {
  scope: 'whole survey',
  items: 96,
  done: 10,
  not_started: { count: 70, names: ['D-117', 'D-118', 'CAM-12'] },
  partly_done: { count: 16, items: [{ name: 'D-201', missing: ['Closer installed'] }] },
};

const tools = buildSurveyAgentTools(['Y', 'N', 'N/A']);
const toolsJson = JSON.stringify(tools);
const ctxMsg = JSON.stringify(context);
const systemChars = SURVEY_AGENT_SYSTEM_PROMPT.length;

const turnBody = {
  action: 'turn',
  messages: [
    { role: 'user', content: 'D-117 is installed' },
    {
      role: 'assistant',
      content: null,
      tool_calls: [{ id: 'ctx-1', type: 'function', function: { name: 'get_survey_context', arguments: '{}' } }],
    },
    { role: 'tool', tool_call_id: 'ctx-1', content: ctxMsg },
  ],
  answer_values: ['Y', 'N', 'N/A'],
};

const afterItem = {
  ...turnBody,
  messages: [
    ...turnBody.messages,
    { role: 'assistant', content: null, tool_calls: [{ id: 'gi-1', type: 'function', function: { name: 'get_item', arguments: '{"item_id":"m117"}' } }] },
    { role: 'tool', tool_call_id: 'gi-1', content: JSON.stringify(getItem) },
  ],
};

const longHistory = [];
for (let i = 0; i < 12; i += 1) {
  longHistory.push({ role: 'user', content: `note ${i}: Maria Lopez on D-11${i}` });
  longHistory.push({ role: 'assistant', content: `Recorded note ${i}.` });
}
longHistory.push(
  { role: 'assistant', content: null, tool_calls: [{ id: 'ctx-old', type: 'function', function: { name: 'get_survey_context', arguments: '{}' } }] },
  { role: 'tool', tool_call_id: 'ctx-old', content: ctxMsg },
);
const compacted = compactHistory(longHistory, { maxMessages: 8, maxChars: 2_000 });
const compactedHasMaria = JSON.stringify(compacted).includes('Maria Lopez');
const compactedHasLearned = JSON.stringify(compacted).includes("Maria's door");

const fieldsInContext = {
  all_checklist_line_text: true,
  example_item_real_tag: true,
  selected_item_name: true,
  learned_names_including_people: true,
  learned_wording: true,
  entity_names: true,
  every_item_note: false,
  emails: false,
  photo_bytes: false,
};
const fieldsInGetItem = {
  item_note_full_text: true,
  person_name_if_in_note: true,
  email_if_in_note: true,
  photo_bytes: false,
  media_count_only: true,
};

const report = {
  when: new Date().toISOString(),
  spend_usd: 0,
  sizes: {
    system_prompt_chars: systemChars,
    tools_json_chars: toolsJson.length,
    context_chars: ctxMsg.length,
    first_turn_messages_chars: bytes(turnBody.messages),
    after_get_item_chars: bytes(afterItem.messages),
    tool_count: tools.length,
  },
  always_on_first_turn: [
    'SURVEY_AGENT_SYSTEM_PROMPT (server-added, not in client messages)',
    'buildSurveyAgentTools JSON',
    'get_survey_context injected by runSurveyAgentTurn before the first model call',
  ],
  context_fields: fieldsInContext,
  get_item_fields: fieldsInGetItem,
  survey_status_names: status.not_started.names,
  compact: {
    compacted_messages: compacted.length,
    still_has_spoken_name_in_old_user_text: compactedHasMaria,
    still_has_learned_alias: compactedHasLearned,
    note: 'compactHistory keeps the newest get_survey_context blob plus last 10 older turns as words. User text with names is kept. Context is re-sent on later model steps of the same chat.',
  },
  live_talk: 'src/agent/liveTalk.js sends the same get_survey_context JSON as a system item on the OpenAI realtime data channel.',
};

writeFileSync(join(outDir, 'watch2-payload.json'), JSON.stringify(report, null, 2));

const md = ['# Probe 17 — Talk payload: what leaves on a typical turn', ''];
md.push('Spend **$0**. No model call. Sizes from `SURVEY_AGENT_SYSTEM_PROMPT`, `buildSurveyAgentTools`, and a made-up `get_survey_context` / `get_item` shaped like `surveyAgentTools.js`.');
md.push('');
md.push('| piece | chars | on every turn? | people / emails / notes |');
md.push('| --- | --- | --- | --- |');
md.push(`| system prompt | ${systemChars} | yes (server) | no |`);
md.push(`| tools JSON | ${toolsJson.length} | yes | no |`);
md.push(`| get_survey_context | ${ctxMsg.length} | yes, injected up front and kept | **example tags, selected name, learned aliases** (here: \`Maria's door\` → D-117). Not notes, not emails. |`);
md.push(`| get_item | ${JSON.stringify(getItem).length} | only if called | **full note** — here Maria Lopez + email |`);
md.push('| survey_status | — | if called | up to 20 item names |');
md.push('| Look photo | ≤1.5 MB | Look only | whole JPEG (#2214) |');
md.push('');
md.push('`runSurveyAgentTurn` injects context before the first model step so the model does not spend a round trip on `get_survey_context`. That blob then rides every later step of the chat (Groq cached-prefix is why they keep it stable).');
md.push('');
md.push('What is **not** in context: every item, every note, photo bytes, emails. What **is**: the whole template (every checklist line of every category), one real tag per category, the selected item, and up to 100 learned name/wording pairs.');
md.push('');
md.push(`compactHistory on a forced small cap: ${compacted.length} messages; spoken “Maria Lopez” in old user text still present = ${compactedHasMaria}.`);
md.push('');
md.push('Live Talk (`liveTalk.js`) posts the same context JSON as a realtime **system** item, so OpenAI sees the template + learned aliases on the voice socket too.');
writeFileSync(join(outDir, 'watch2-payload.md'), `${md.join('\n')}\n`);
console.log(md.join('\n'));
