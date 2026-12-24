// #2622 (KAL-978): an Issue or Task dropped on a drawing is a row in its
// project's list: one number, one status, one title. Database rules only, so
// it runs through the API as the owner; comment-pins.spec.mjs covers the screen.
import crypto from 'node:crypto';
import { E2E_ACCOUNTS } from './accounts.mjs';
import { RUN, must } from './accountFixtures.mjs';
import { adminClient, apiClientFor, expect, test } from './helpers.mjs';

test('an Issue on a drawing is in the project list, and both change together', async () => {
  const admin = adminClient();
  const owner = await apiClientFor(E2E_ACCOUNTS.owner);
  const { data: { user } } = await owner.auth.getUser();
  const project = crypto.randomUUID();
  const other = crypto.randomUUID();
  const doc = crypto.randomUUID();
  const drop = (body, status = 'open') => must('pin', owner.rpc('add_page_pin', {
    p_document_id: doc, p_page_number: 1, p_x: 40, p_y: 40, p_kind: 'issue', p_body: body, p_status: status,
  }));
  const itemOf = (pin) => must('item', admin.from('project_items').select('*').eq('id', pin.project_item_id).single());
  const pinNow = (pin) => must('pin row', admin.from('mark_comments').select('*').eq('id', pin.id).single());
  try {
    await must('project', owner.from('projects').insert({ id: project, user_id: user.id, name: `Pins ${RUN}` }));
    await must('other project', owner.from('projects').insert({ id: other, user_id: user.id, name: `Pins B ${RUN}` }));
    await must('doc', owner.from('documents').insert({
      id: doc, user_id: user.id, project_id: project, name: 'P-1.pdf', file_path: `${user.id}/${doc}.pdf`, file_size: 10, page_count: 1,
    }));
    await must('listed first', owner.from('project_items').insert({ project_id: project, kind: 'issue', title: 'From the list' }));

    const pin = await drop('Door sticks', 'in-review');
    expect(pin.pin_number).toBe(2);
    expect(await itemOf(pin)).toMatchObject({
      project_id: project, number: 2, title: 'Door sticks', status: 'in_review', links: [{ document_id: doc }],
    });

    await must('status on the drawing', owner.rpc('update_page_pin', { p_comment_id: pin.id, p_status: 'closed' }));
    expect((await itemOf(pin)).status).toBe('closed');

    await must('edit in the list', owner.from('project_items').update({ status: 'open', title: 'Door jams' }).eq('id', pin.project_item_id));
    expect(await pinNow(pin)).toMatchObject({ pin_status: 'open', body: 'Door jams' });

    await must('move', owner.from('documents').update({ project_id: other }).eq('id', doc));
    const moved = await pinNow(pin);
    expect(moved.pin_number).toBe(1);
    expect((await itemOf(moved)).project_id).toBe(other);
    // The row left behind can still be worked on, without the moved drawing.
    const left = await must('row left behind', owner.from('project_items').update({ status: 'closed' }).eq('id', pin.project_item_id).select('*').single());
    expect(left).toMatchObject({ status: 'closed', links: [] });

    await must('delete the pin', owner.rpc('delete_mark_comment', { p_comment_id: pin.id }));
    expect((await itemOf(moved)).title).toBe('Door jams');
  } finally {
    await admin.from('documents').delete().eq('id', doc);
    await admin.from('projects').delete().in('id', [project, other]);
  }
});
