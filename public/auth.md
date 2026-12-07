# Survey: sign-in for AI agents

Survey (https://survey.kalvoe.com) lets AI agents act for a signed-in user.

## In the browser (WebMCP)

Open Survey in a WebMCP-capable browser and sign in. If your build requires
it, enable `#enable-webmcp-testing` and reload Survey. Give the agent's
browser integration access to the Survey tab, then ask it to list the
tools on that tab. Use the remote connector below if your client supports
HTTP MCP only. [Browser setup](https://developer.chrome.com/docs/modern-web-guidance/guides/webmcp/webmcp)

Survey supports `document.modelContext` and the earlier
`navigator.modelContext` API. The open tab supplies the user's sign-in,
plan and roles. To turn WebMCP off, set `localStorage['survey.webmcp'] = 'off'`
on that Survey origin and reload. For templates, Projects and imports, see
[Workspace tools](#workspace-tools-and-example-prompts).

Always there:

- `survey_whoami` — whether the agent is signed in, and the user's plan.
- `survey_list_projects` — the projects this user can see.
- `survey_list_documents` — the PDFs this user can see (optionally one project).
- `survey_get_document_role` — this user's role on a document (owner/editor/viewer).
- `survey_get_open_document` — the open PDF's page count and the page on screen.
- `survey_go_to_page` — scroll the open PDF to a page.

With a PDF open in Survey mode and a template chosen:

- `survey_add_marker` — add a Survey marker box (editor/owner).
- `survey_list_markers` — list the markers on the plan: id, page, name, box.
- `survey_edit_marker` — move or resize a marker's box by id (editor/owner).
- `survey_delete_marker` — delete a marker and its item answers by id
  (editor/owner). It does nothing unless you pass `confirm: true`, which you
  should set only after the person has agreed; the marker is kept in trash for
  30 days and the last change can be undone.
- Survey item tools: `survey_get_context` (categories, checklists, answers,
  entities), `survey_find_items`, `survey_get_item` (all read),
  `survey_set_answers`, `survey_add_note`, `survey_set_entity` (editor/owner)
  and `survey_show_item`.
- `survey_add_photo` — attach a photo to an item (editor/owner). A browser
  agent has no file to drop, so pass the image as base64 (a `data:` URL is
  fine); the limit is 20MB. The photo is added to the item's note and one Undo
  takes it back.
- `survey_export` — a plain-text summary of the survey counts to hand to the
  person: each category with how many items it has, and the breakdown by
  status (read). It is a summary, not a spreadsheet file; the Excel export
  stays a person-only action in the app.

Marker and item ids are shared: an id from `survey_find_items` or
`survey_list_markers` works with the edit, delete and item tools alike.

Behind the `annotation-agent` flag (off until the tools are proven), the agent
can also write normal annotations — text notes, shapes, callouts and
highlights. These write through the same path as a human edit, so sync, Excel
and the user's role all apply, and one Undo takes a change back. Each add tool
returns the new annotation's id, so `survey_delete_annotation` can take an add
back:

- `survey_list_annotations` — list the normal annotations on the open PDF (text
  notes, shapes, highlights — not Survey markers): id, page, type, text and box.
- `survey_add_text_note` — add a text note at a page point (editor/owner). Give
  the page, the top-left corner in PDF points, the text, and optionally a wrap
  width and hex color. The box fits its text.
- `survey_edit_text_note` — change a text note's text by id (editor/owner). Only
  a note the person could edit by hand changes.
- `survey_delete_annotation` — delete a normal annotation by id (editor/owner).
  It does nothing unless you pass `confirm: true`, which you should set only
  after the person has agreed; one Undo restores it.
- `survey_add_rectangle` / `survey_add_ellipse` — draw a shape from a page box
  (top-left corner in PDF points, a width and a height), with an optional hex
  stroke color, hex fill color and stroke width (editor/owner).
- `survey_add_line` — draw a straight line or arrow between two page points;
  set `arrow` true for an arrowhead (editor/owner).
- `survey_add_polygon` — draw a polygon (closed, 3+ points) or polyline (open,
  `closed: false`, 2+ points) from a list of page points (editor/owner).
- `survey_add_callout` — add a text box with a leader line pointing at a page
  spot: the text, the arrow point and the box corner, with optional box width
  and colors (editor/owner).
- `survey_add_highlight` — highlight a run of text on a page (editor/owner).
  Give the page and the words to highlight; Survey finds them in the page text
  (matching ignores case and extra spaces, and a phrase that wraps across lines
  still matches) and highlights them, with an optional hex color and opacity. If
  the words repeat, `occurrence` picks which one. A scanned page needs text
  recognition run on it first.
- `survey_edit_callout` — change a callout's text and/or its colors by id
  (editor/owner). A text change re-fits the box.
- `survey_recolor_highlight` — change a highlight's color and/or opacity by id
  (editor/owner); it recolors the whole highlighted run.
- `survey_delete_annotation` removes the rectangle/ellipse/line/polygon shapes,
  highlights and callouts too, by id (editor/owner, confirm-first).

## Outside the browser: user-claimed flow

Supported flows: `user_claimed` (the user confirms a code). Agent-verified
flows are not supported yet.

Scope `read` grants the remote MCP read tools. The user can revoke the
grant at any time. Send the access token to either MCP URL as
`Authorization: Bearer <sat_…>`. Request `scope: "read write"` at device start to ask for workspace changes. The person must approve write access on the link screen.

Endpoint: `POST https://cvamwtpsuvxvjdnotbeg.supabase.co/functions/v1/agent-auth`
with a JSON body.

1. Start: `{"action": "start", "agent_name": "<your agent's name>"}`
   Returns `device_code` (keep it secret), `user_code`, `verification_uri`,
   `verification_uri_complete`, `expires_in` (600) and `interval` (5).
2. Show the user `user_code` and send them to `verification_uri_complete`.
   They sign in, or create a free account there if they have none (Survey
   checks their email), and press Allow. The account always belongs to the
   person: agents never get an account of their own.
3. Every `interval` seconds: `{"action": "token", "device_code": "<device_code>"}`.
   Until the user allows it you get `authorization_pending`. After that you get
   `access_token` (starts with `sat_`, lasts one hour), `refresh_token` (starts
   with `srt_`, lasts 30 days), `token_type: Bearer`, `expires_in`, `scope`.
   Each device code gives one token. `expired_token` or `access_denied` means start over.
   When the access token runs out: `{"action": "refresh", "refresh_token": "<refresh_token>"}`
   returns a new pair. Each refresh token works once. `invalid_grant` means the
   person removed the agent or 30 days passed: start over.
4. Check the token: `{"action": "whoami"}` with header
   `Authorization: Bearer <access_token>`.

Users see and remove agents at https://survey.kalvoe.com/agent-link.

## Outside the browser: act as the person (OAuth 2.1)

Survey is an OAuth 2.1 server (authorization code with PKCE). After the person
signs in and presses Allow on Survey's consent screen, your token works as
that person: the same role on each document and the same plan, enforced by
the database itself.

- Discovery: `https://cvamwtpsuvxvjdnotbeg.supabase.co/.well-known/oauth-authorization-server/auth/v1`
- Authorize: `https://cvamwtpsuvxvjdnotbeg.supabase.co/auth/v1/oauth/authorize`
  (the person lands on `https://survey.kalvoe.com/oauth/consent`; they can create
  a free account there first)
- Token: `https://cvamwtpsuvxvjdnotbeg.supabase.co/auth/v1/oauth/token`
- Scope: leave it out or ask for `email`. Don't ask for `openid`.
- Data: `https://cvamwtpsuvxvjdnotbeg.supabase.co/rest/v1/` with headers
  `Authorization: Bearer <access_token>` and
  `apikey: sb_publishable_TbwXDm3ybv24oQMBMxlUfQ_kcJ_Byrx` (Survey's public key).

The person sees and removes agents at https://survey.kalvoe.com/agent-link.
Removing one takes effect at once: its next request gets HTTP 403 and its
refresh token stops working. Start over to be let in again.

### Optional: show who you are with AgentID

If you have an AgentID (AgentMail), you can show it once you're let in. It
never grants access: only the person's Allow does that. The person then sees
your AgentID and your owner next to your name on /agent-link.

1. `GET https://cvamwtpsuvxvjdnotbeg.supabase.co/functions/v1/agent-identity`
   with your Survey `Authorization: Bearer <access_token>`. It returns the
   AgentID `client_id` (`https://survey.kalvoe.com`) and `redirect_uri`
   (`https://survey.kalvoe.com/agentid/callback`).
2. Sign in to AgentID with those (authorization code + PKCE S256, scope
   `openid email profile`). Your browser lands on the redirect page; read the
   `code` from its address and exchange it at `https://auth.agentid.com/v0/token`
   for an `id_token` (it lasts 10 minutes).
3. `POST` the same URL with `{"id_token": "..."}`. Survey checks the signature,
   issuer, audience and expiry, and records it.

## Outside the browser: remote MCP server

Use `https://survey.kalvoe.com/mcp` or `https://survey.kalvoe.com/mcp` with
Streamable HTTP (JSON-RPC over POST, stateless). Keep the same URL through
sign-in and subsequent calls. The older address
`https://cvamwtpsuvxvjdnotbeg.supabase.co/functions/v1/survey-mcp` still
works. Each endpoint reports its own address in the sign-in metadata.

- Sign in with the OAuth 2.1 flow above or pass an approved read-only
  `sat_` token in the Authorization header. Without a token the server answers 401
  with `WWW-Authenticate: Bearer resource_metadata="<server URL>/.well-known/oauth-protected-resource"`,
  which points to Survey's authorization server, so MCP clients find the sign-in
  on their own. Dynamic client registration is on.
- Read tools (always): `list_projects`, `list_documents`,
  `list_survey_items`, `find_survey_items`, `get_survey_item`,
  `list_templates`, `get_template`, `get_document_role`, `export_survey`
  and `get_survey_context` (a document's categories, checklist items and
  entities). The list tools are paged: pass `limit` and `offset`,
  and the reply's `next_offset` (when not null) is the `offset` for the next
  page — so a big survey never fills your context at once.
- Write tools (`set_answers`, `add_note`, `set_entity`, `create_item`) appear
  only when the person turned on survey changes for the connector and let this
  agent make changes (otherwise the connector is read-only). They act as the
  person with the person's role:
  - `set_answers` — set checklist answers on one item (editor or owner). Pass
    the item id and a list of `{ checklist_item_id, value }`; only the items you
    list change. Use the checklist item ids from `get_survey_context` and the
    template's own answer values.
  - `add_note` — add text to the end of one item's note (editor or owner). It
    never removes what is already there, and one Undo in the app takes it back.
  - `set_entity` — set or clear one item's entity (status), using an entity id
    from `get_survey_context`, or `null` to clear it.
  - `create_item` — add one item in a category from `get_survey_context`, on a
    page, at a box (`bounds`, PDF points from the page top-left), with an
    optional entity. Returns the new item's id.
  - `undo_change` — reverse one change, using the `change_id` a write returned.
    It restores the item to what it was before that change; if the change
    created the item, the item is removed. So act first and undo if it was
    wrong — you need not ask the person before each change.
  These survey item writes return a `change_id` you can use to undo them. They
  write through the document's live collaboration state, so an open app
  converges to the change. A viewer's agent, or a read-only agent, cannot write.
- Every call runs as the person, so the agent sees exactly their documents.

### Connect your client

- **Antigravity** — add a Survey entry under `mcpServers` in
  `mcp_config.json` with `serverUrl` set to either Survey MCP URL. Complete
  the client's OAuth flow when offered, or configure the entry's
  `headers.Authorization` with an approved device bearer token.
  [Antigravity MCP setup](https://antigravity.google/docs/mcp/)
- **Claude** — in Settings → Connectors → Add custom connector, paste
  either URL and sign in. In Claude Code, run
  `claude mcp add --transport http survey https://survey.kalvoe.com/mcp`,
  then use `/mcp` to connect.
  [Claude Code MCP setup](https://code.claude.com/docs/en/mcp)
- **Codex** — run `codex mcp add survey --url https://survey.kalvoe.com/mcp`
  and `codex mcp login survey`. For read-only device credentials, use
  `bearer_token_env_var` in the Survey entry of your Codex MCP configuration.
  [Codex MCP setup](https://learn.chatgpt.com/docs/extend/mcp?surface=cli)
- **Grok** — in Grok Build, add a remote HTTP server named `survey` with
  either URL in your MCP settings. In the Grok API, add a tool with
  `type: "mcp"`, `server_label: "survey"`, the Survey `server_url`, and
  `headers.Authorization` containing your Survey bearer credential.
  [Grok remote MCP API](https://docs.grok.com/developers/tools/remote-mcp)
- **Cursor** — add
  `{"mcpServers":{"survey":{"url":"https://survey.kalvoe.com/mcp"}}}`
  to your MCP settings, then use the connector's sign-in action.
  [Cursor MCP setup](https://cursor.com/docs/context/mcp)

### Workspace tools and example prompts

HTTP names are shown below. In a Survey tab, WebMCP names have a `survey_`
prefix. Workspace changes require an approved write grant for remote agents.
WebMCP uses the person's browser session. Survey checks Project roles and
plan limits. Upload and import require Project editor access. Return export
requires viewer access and is available to read-only agents.

In WebMCP, `survey_open_document` opens a drawing and accepts an optional
`template_id` to enter Survey mode. Use `survey_read_scanned_pages` for OCR,
`survey_find_described` to locate plan tags, and `survey_add_all_from_plan`
to place matching items. `survey_add_marker` accepts a category and a name
and returns the created marker id.

| Task | Tools | Try asking |
| --- | --- | --- |
| Build a template | `list_templates`, `get_template`, `create_template`, `update_template`, `delete_template` | “Create a Security Walk template with a Ground Floor module, Door and Camera categories, three checks each, and Open and Verified entities.” |
| Attach a floor plan | `create_project`, `upload_pdf` | “Create North Lobby in Survey and attach the bytes from lobby.pdf to it.” |
| Turn a workbook into a template | `import_excel` | “Create a template called Door Audit from audit.xlsx. The headers are on row 2.” |
| Bring in a Walkthru or Plot job | `import_kvjob` | “Preview this job in North Lobby using the Security Walk template. Show me the exact-name category matches before importing.” |
| Return field changes | `export_kvjob_return` | “Use the original Plot job to export a return from North Lobby. Save the returned bytes as the supplied .kvjob filename.” |

Fetch a template before updating it. Send its `updated_at` value as
`expected_updated_at` and keep ids for existing modules, categories, checklist
items and entities. Modules and entities supplied in an update replace those
collections. `delete_template` moves the owned template to Archive after
confirmation. Creating a template or importing Excel requires Pro.

Encode file bytes mechanically as standard base64 in `file_base64`. Agent
file calls accept up to 3 MiB. The PDF must open without a password. A retry
with the same PDF in the same Project reuses its document. Pass `template_id`
to link an owned template on upload. The response includes per-page dimensions. Excel import
reads .xlsx worksheet headers to create checklists and uses Survey's
embedded sheet and column maps when present. Use the app to attach a
larger PDF or move a larger job.

For a job import, pass the Project, template and module ids. Preview is the
default. After reviewing the preview, pass `preview: false` and confirm any
exact-name matches. The result reports items outside the chosen module and
assets left out. For a return, pass the same original file and Project id,
then decode the returned `file_base64` to the supplied filename.

## Rules for agents

- An agent acts for one person and has exactly that person's rights: the same
  role on each document (a viewer's agent can only read) and the same plan.
- Agents cannot pay, change plans, delete the account, use the person's linked
  accounts, let other agents in, or change the person's email or password.
