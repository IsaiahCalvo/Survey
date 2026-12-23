// New project with no connection sat on "Creating project…" for about 40 s and
// ended in "TypeError: Failed to fetch" (desktop offline check, 2026-12-23).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('creating a project asks for the server first and says it needs a connection', () => {
  const src = readFileSync(new URL('../src/Dashboard.jsx', import.meta.url), 'utf8');
  const body = src.slice(src.indexOf('const createProjectOnce ='), src.indexOf('const handleCancelCreateProject ='));
  const check = body.indexOf('await canReachServer(');
  assert.ok(check > 0 && check < body.indexOf('refetchProjects()'));
  assert.match(body, /Creating a project needs a connection/);
});
