// The desktop Bookmarks panel's two folder questions, "New folder" and "Add
// bookmarks to folder", on the app's one dialog (DialogCard). Each used to draw
// its own card and scrim inside the side panel, so the scrim covered the panel
// only, the rest of the window stayed live, and no reader heard a dialog
// (KAL-975). BookmarksPanel keeps the lists and the saving.
import DialogCard, { DIALOG_FIELD_STYLE, DIALOG_LABEL_STYLE } from '../components/DialogCard.jsx';
import Icon from '../Icons';
import SectionIconButton from '../components/SectionIconButton.jsx';

const BOX = { border: '1px solid var(--border)', borderRadius: 'var(--radius-sm)', background: 'var(--surface-1)', overflowY: 'auto' };
const EMPTY = { margin: 0, padding: 20, textAlign: 'center', color: 'var(--text-3)' };
const pageLabel = (bookmark) => `Page ${bookmark.pageIds?.length ? bookmark.pageIds[0] : 'N/A'}`;

/**
 * @param {string} title
 * @param {string} name             the folder's name
 * @param {Function} [onNameChange] absent: the folder exists, its name is only shown
 * @param {Array} picked            what goes in: { name, pageIds, isExisting }
 * @param {Array} available         bookmarks that can still be added
 */
export default function BookmarkFolderDialog({
  title, name, onNameChange, picked, available, submitLabel, canSubmit,
  onAddNew, onAddExisting, onUpdate, onRemove, onSubmit, onClose,
}) {
  return (
    <DialogCard
      title={title}
      message={onNameChange ? undefined : `Folder: ${name}`}
      onClose={onClose}
      // A stray press on the scrim must not throw typed work away (KAL-461).
      onScrim={() => { if (!picked.length && !(onNameChange && name)) onClose(); }}
      width={480}
      cardProps={{ 'data-bookmark-folder-dialog': '' }}
      footer={(
        <>
          <button type="button" className="hub-btn dialog-touch-pad" onClick={onClose}>Cancel</button>
          {/* Owner 2026-10-06: off until there is something to save. */}
          <button type="button" className="hub-btn hub-btn--primary dialog-touch-pad" disabled={!canSubmit} onClick={onSubmit}>{submitLabel}</button>
        </>
      )}
    >
      {onNameChange && (
        <label style={{ display: 'block', marginBottom: 14 }}>
          <span style={DIALOG_LABEL_STYLE}>Folder name</span>
          <input
            className="dialog-prompt-input"
            type="text"
            data-autofocus=""
            value={name}
            onChange={(e) => onNameChange(e.target.value)}
            style={DIALOG_FIELD_STYLE}
          />
        </label>
      )}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
        <span style={{ ...DIALOG_LABEL_STYLE, marginBottom: 0 }}>{`Bookmarks (${picked.length})`}</span>
        <button type="button" className="hub-btn dialog-touch-pad" onClick={onAddNew}>
          <Icon name="plus" size={12} />
          New bookmark
        </button>
      </div>
      <div style={{ ...BOX, maxHeight: 260, marginBottom: 14 }}>
        {picked.length === 0 ? (
          <p style={EMPTY}>No bookmarks added yet. Add existing bookmarks or create new ones.</p>
        ) : picked.map((bookmark, index) => (
          <div
            key={bookmark.id || index}
            style={{ padding: '8px 10px', borderTop: index ? '1px solid var(--border)' : 'none', display: 'flex', gap: 8, alignItems: 'center' }}
          >
            {bookmark.isExisting ? (
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ color: 'var(--text-1)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{bookmark.name}</div>
                <div style={{ fontSize: 11, color: 'var(--text-3)' }}>{pageLabel(bookmark)}</div>
              </div>
            ) : (
              <>
                <input
                  className="dialog-prompt-input"
                  type="text"
                  aria-label="Bookmark name"
                  placeholder="Bookmark name"
                  value={bookmark.name || ''}
                  onChange={(e) => onUpdate(index, { name: e.target.value })}
                  style={{ ...DIALOG_FIELD_STYLE, flex: 1, minWidth: 0, width: 'auto' }}
                />
                <input
                  className="dialog-prompt-input"
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  aria-label="Page number"
                  placeholder="Page"
                  value={bookmark.pageIds?.length ? bookmark.pageIds[0] : ''}
                  onChange={(e) => onUpdate(index, { pageIds: [e.target.value] })}
                  style={{ ...DIALOG_FIELD_STYLE, width: 64, flex: 'none' }}
                />
              </>
            )}
            <SectionIconButton action="delete" className="is-danger" label="Remove" onClick={() => onRemove(index)} />
          </div>
        ))}
      </div>
      <span style={DIALOG_LABEL_STYLE}>Add existing bookmarks</span>
      <div style={{ ...BOX, maxHeight: 150, padding: available.length ? 4 : 0 }}>
        {available.length === 0 ? <p style={EMPTY}>No other bookmarks</p> : available.map((bookmark) => (
          <button
            key={bookmark.id}
            type="button"
            className="hub-btn hub-btn--tertiary dialog-touch-pad"
            onClick={() => onAddExisting(bookmark.id)}
            style={{ width: '100%', display: 'flex', justifyContent: 'space-between', gap: 12, fontWeight: 500 }}
          >
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{bookmark.name}</span>
            <span style={{ color: 'var(--text-3)', flex: 'none' }}>{pageLabel(bookmark)}</span>
          </button>
        ))}
      </div>
    </DialogCard>
  );
}
