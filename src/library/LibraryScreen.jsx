/* Library tab (KAL-585, Nightly flag 'suite'): "My library", plus "Company
   library" once the person is in a company.

   A library holds Categories (Camera) and their optional Category Types
   (PTZ, Fisheye). Every Survey template Category saves itself here when
   templates are saved; this screen also adds the ones not saved yet, adds
   entries by hand, and renames or removes them (your own library: you; the
   Company library: owners and admins). Changes made offline wait on this
   device and sync one at a time. */
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { HubShell, Icon, EmptyState } from '../home/HubShell';
import SectionIconButton from '../components/SectionIconButton.jsx';
import ListItemContextMenu from '../components/ListItemContextMenu.jsx';
import { countLabel } from '../home/countLabel.js';
import './library.css';
import { useTooltip } from '../components/Tooltip';
import useServerReached from '../hooks/useServerReached.js';
import { serverWatch } from '../utils/serverReachable.js';
import { failureReason } from '../utils/failureWords.js';
import { DIALOG_FIELD_STYLE } from '../components/DialogCard.jsx';
import { useConfirmDialog, usePromptDialog } from '../components/dialogPrompts.jsx';
import { showToast } from '../utils/toast';
import {
  LIBRARY_KIND,
  LIBRARY_SCOPE,
  LIBRARY_WORDS,
  unlinkedCategorySummary,
  unlinkedNoteFor,
  libraryOutline,
  manageRefusal,
} from './libraryModel.js';
import { suiteLibraryStore } from './suiteLibrary.js';
import { libraryStatusLine } from './libraryStore.js';
import { showTemplatesProNote, useTemplatesNeedPro } from '../home/useTemplatesNeedPro.js';
import { isTemplatePlanError } from '../home/templatePersistence.js';

const EMPTY_STATE = { entries: [], outbox: [], company: null, status: 'idle', error: '' };

function useLibraryState(store) {
  return useSyncExternalStore(
    (fn) => (store ? store.subscribe(fn) : () => {}),
    () => (store ? store.getState() : EMPTY_STATE),
  );
}

function statusLine(state) {
  return libraryStatusLine(state);
}

// The menu opens under its More button, right edges lined up, as the
// Templates rows' menus do.
const MENU_WIDTH = 180;
const menuPointFor = (button) => {
  const r = button.getBoundingClientRect();
  return { x: r.right - MENU_WIDTH, y: r.bottom + 4 };
};

export default function LibraryScreen({ user, onNav, templatesLocked = false, templates = [], onSaveTemplates }) {
  const tip = useTooltip();
  const userId = user?.id || null;
  const store = useMemo(() => suiteLibraryStore(userId), [userId]);
  const state = useLibraryState(store);
  const [askPrompt, promptDialog] = usePromptDialog();
  const [askConfirm, confirmDialog] = useConfirmDialog();
  const [view, setView] = useState(LIBRARY_SCOPE.MINE);
  const [newName, setNewName] = useState('');
  const [linking, setLinking] = useState(false);
  // { entry, point }: the row whose More menu (or right-click menu) is open.
  const [menu, setMenu] = useState(null);
  const addFieldRef = useRef(null);
  const templatesNeedPro = useTemplatesNeedPro();

  // The first visit on a device has no saved copy: until the server answers,
  // the list is blank rather than claiming the library is empty.
  const [checked, setChecked] = useState(false);
  useEffect(() => {
    if (!store) return undefined;
    let live = true;
    void store.ready().then(() => store.refresh()).catch(() => {}).finally(() => { if (live) setChecked(true); });
    return () => { live = false; };
  }, [store]);
  // The server is back: read the list again, so nobody has to press anything.
  const reached = useServerReached();
  const wasReached = useRef(reached);
  useEffect(() => {
    if (reached && !wasReached.current) void store?.refresh().catch(() => {});
    wasReached.current = reached;
  }, [reached, store]);
  useEffect(() => { if (state.error) showToast(state.error, 'warn'); }, [state.error]);

  const company = state.company;
  // Company library shows only after joining a company.
  const scope = company?.id ? view : LIBRARY_SCOPE.MINE;
  const library = scope === LIBRARY_SCOPE.COMPANY
    ? { scope, companyId: company.id }
    : { scope, userId };
  const outline = libraryOutline(state.entries, library);
  // A list that could not be read is not an empty one.
  const unread = outline.length === 0 && (!checked || !reached || state.status === 'offline');
  const failed = unread && (!reached || state.status === 'offline');
  const line = statusLine(state);
  const unlinkedSummary = unlinkedCategorySummary(templates, { entries: state.entries, userId, company });
  const unlinked = unlinkedSummary.total;
  const unlinkedNote = unlinkedNoteFor(unlinkedSummary);
  const who = { userId, company };

  const report = (result) => {
    if (result && !result.ok && result.reason) showToast(result.reason, 'warn');
    return result?.ok;
  };

  const addCategory = () => {
    if (!store) return;
    if (report(store.add({ kind: LIBRARY_KIND.CATEGORY, name: newName, scope }))) setNewName('');
  };

  const addType = async (category) => {
    const name = await askPrompt({
      title: `New Category Type under “${category.name}”`,
      label: 'Category Type',
      placeholder: 'PTZ',
      confirmLabel: 'Add',
    });
    if (name == null) return;
    report(store.add({ kind: LIBRARY_KIND.CATEGORY_TYPE, name, parentId: category.id, scope }));
  };

  const rename = async (entry) => {
    const name = await askPrompt({
      title: `Rename “${entry.name}”`,
      label: entry.kind === LIBRARY_KIND.CATEGORY ? 'Category' : 'Category Type',
      defaultValue: entry.name,
      confirmLabel: 'Rename',
    });
    if (name == null) return;
    report(store.rename(entry.id, name));
  };

  const remove = async (entry) => {
    const ok = await askConfirm({
      title: `Remove “${entry.name}”?`,
      message: 'Templates linked to it keep their Categories and checklists. Only the library entry goes.',
      confirmLabel: 'Remove',
      danger: true,
    });
    if (ok) report(store.remove(entry.id));
  };

  const linkTemplates = async () => {
    if (!store || !onSaveTemplates || linking) return;
    // Linking saves the templates, which Free can't (KAL-755): say so before
    // any library entry is made.
    if (templatesNeedPro()) return;
    setLinking(true);
    try {
      const { templates: linked, linked: count, created } = store.linkTemplates(templates);
      if (count > 0) await onSaveTemplates(linked);
      // `count` also counts Category Types, so the words don't give a number.
      showToast(created.length > 0 ? 'Added to the library and linked.' : 'Linked to the library.', 'success');
    } catch (err) {
      if (isTemplatePlanError(err)) showTemplatesProNote();
      else showToast('Could not save the templates. Try again.', 'error');
    } finally {
      setLinking(false);
    }
  };

  // Rename and Remove for this person, or the reason they can't (a Company
  // entry for a member who is not an owner or admin).
  const menuItems = (entry) => {
    const refusal = manageRefusal(entry, who);
    return [
      entry.kind === LIBRARY_KIND.CATEGORY
        ? { label: 'Add Category Type', icon: 'plus', onClick: () => addType(entry) }
        : null,
      { label: 'Rename', reason: refusal || undefined, onClick: () => rename(entry) },
      { label: 'Remove', danger: true, reason: refusal || undefined, onClick: () => remove(entry) },
    ].filter(Boolean);
  };

  const openMenu = (entry, point) => setMenu((open) => (open?.entry.id === entry.id && !point.fromContext ? null : { entry, point }));

  const entryRow = (entry, { type = false, count = null } = {}) => (
    <div
      className={`library-row${type ? ' is-type' : ''}${menu?.entry.id === entry.id ? ' is-menu-open' : ''}`}
      data-held-menu=""
      onContextMenu={(event) => { event.preventDefault(); openMenu(entry, { x: event.clientX, y: event.clientY, fromContext: true }); }}
    >
      <span className="library-row__name">{entry.name}</span>
      {count != null ? <span className="library-row__count">{count}</span> : null}
      <button
        type="button"
        className="hub-icon-btn library-row__more"
        aria-haspopup="menu"
        aria-expanded={menu?.entry.id === entry.id}
        aria-label="More" aria-description={entry.name}
        {...tip(`More for ${entry.name}`)}
        onClick={(event) => openMenu(entry, menuPointFor(event.currentTarget))}
      ><Icon name="more" size={14} /></button>
    </div>
  );

  const libraryTabs = company?.id ? (
    // One switch with the chosen side on the selected fill, not two buttons
    // with the chosen one painted coral like a main action.
    <div role="tablist" aria-label="Library" className="library-tabs">
      {[LIBRARY_SCOPE.MINE, LIBRARY_SCOPE.COMPANY].map((key) => (
        <button
          key={key}
          type="button"
          role="tab"
          aria-selected={scope === key}
          className="library-tabs__tab"
          onClick={() => setView(key)}
        >{LIBRARY_WORDS[key]}</button>
      ))}
    </div>
  ) : null;

  return (
    <HubShell
      tab="library"
      onNav={onNav}
      title={company?.id ? 'Library' : LIBRARY_WORDS.mine}
      subtitle={<span>{line !== 'Synced' && line !== 'Syncing…' ? line : !reached ? 'Offline' : unread ? 'Loading…'
        // The count, as on every Home page. That all is saved, the dot on your picture says (KAL-1076).
        : <><b>{outline.length}</b> {outline.length === 1 ? 'category' : 'categories'}</>}</span>}
      actions={libraryTabs}
      userName={user?.name || user?.email?.split('@')[0] || 'You'}
      templatesLocked={templatesLocked}
    >
      <div style={{ padding: 'var(--library-body-top, 0px) var(--library-body-side, 8px) 8px', flex: 1, minHeight: 0, overflow: 'auto' }} className="slim-scroll library-body">
        {unlinked > 0 && onSaveTemplates ? (
          <div className="card library-note" role="status">
            <Icon name="infoCircle" size={14} className="library-note__icon" />
            <span className="library-note__text">{unlinkedNote.text}</span>
            <button type="button" className="btn primary" disabled={linking} onClick={linkTemplates}>{unlinkedNote.action}</button>
          </div>
        ) : null}
        {/* Clipped, so the last row's divider stops at the rounded corner. */}
        <div className="card library-card" style={{ overflow: 'hidden' }}>
          <div className="hub-section-head library-card__head">
            <p className="micro hub-section-label" style={{ margin: 0 }}>Categories</p>
            <div className="hub-section-actions">
              <SectionIconButton action="add" label="Add Category" onClick={() => addFieldRef.current?.focus()} />
            </div>
          </div>
          <form
            className="library-add"
            onSubmit={(event) => { event.preventDefault(); addCategory(); }}
          >
            <input
              ref={addFieldRef}
              type="text"
              value={newName}
              onChange={(event) => setNewName(event.target.value)}
              placeholder="New Category, such as Camera"
              aria-label={`New Category in ${LIBRARY_WORDS[scope]}`}
              maxLength={120}
              // A field, not an inline rename: it had no edge or fill and read
              // as a plain row. 28px, the height of Add beside it.
              style={{ ...DIALOG_FIELD_STYLE, flex: 1, minWidth: 0, width: 'auto', height: 'var(--library-field-height, 28px)' }}
            />
            <button type="submit" className="btn primary" disabled={!newName.trim()}>Add</button>
          </form>
          {failed ? (
            <EmptyState
              icon="library"
              line="Couldn’t load your library"
              description={failureReason({ message: 'Failed to fetch' })}
              actionLabel="Try again"
              actionIcon={null}
              onAction={() => { serverWatch.ask(); void store?.refresh().catch(() => {}); }}
            />
          ) : outline.length === 0 ? (!checked ? null : (
            <EmptyState
              icon="library"
              {...(scope === LIBRARY_SCOPE.COMPANY
                ? { line: 'Nothing in the Company library yet', description: 'Categories your team adds show here. Add one above.' }
                : { line: 'Your library is empty', description: 'Name a Category in a template, or add one above.' })}
            />
          )) : (
            <ul aria-label={LIBRARY_WORDS[scope]} className="library-list">
              {outline.map((category) => (
                <li key={category.id}>
                  {entryRow(category, { count: category.types.length ? countLabel(category.types.length, 'type') : null })}
                  {category.types.length > 0 ? (
                    <ul aria-label={`${category.name} Category Types`} className="library-list">
                      {category.types.map((type) => (
                        <li key={type.id}>{entryRow(type, { type: true })}</li>
                      ))}
                    </ul>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
      {menu ? (
        <ListItemContextMenu point={menu.point} items={menuItems(menu.entry)} onClose={() => setMenu(null)} />
      ) : null}
      {promptDialog}
      {confirmDialog}
    </HubShell>
  );
}
