// New project with no connection sat on "Creating project…" for about 40 s and
// ended in "TypeError: Failed to fetch" (desktop offline check, 2026-12-23).
// Now it is made on the device and sent later (KAL-997).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('creating a project asks for the server first and makes it here without one', () => {
  const src = readFileSync(new URL('../src/Dashboard.jsx', import.meta.url), 'utf8');
  const body = src.slice(src.indexOf('const createProjectOnce ='), src.indexOf('const handleCancelCreateProject ='));
  const check = body.indexOf('await canReachServer(');
  assert.ok(check > 0 && check < body.indexOf('refetchProjects()'));
  assert.match(body, /offline \? persistProjectHere : persistProject/);
  assert.doesNotMatch(src, /project needs a connection/);
});

test('an empty project is never stopped by a full document count', () => {
  const src = readFileSync(new URL('../src/Dashboard.jsx', import.meta.url), 'utf8');
  const body = src.slice(src.indexOf('const persistProject = async'), src.indexOf('Refetch projects to ensure'));
  assert.match(body, /files\.length \? canUploadDocument\(totalFileSize, \{ adding: files\.length \}\) : \{ allowed: true \}/);
});
