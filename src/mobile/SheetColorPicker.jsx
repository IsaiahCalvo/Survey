import CompactColorPicker from '../components/CompactColorPicker';
import { SheetSegmented } from './SheetSegmented.jsx';

/**
 * The color picker as a drawer's own content (KAL-1064, owner 2026-12-30: "it
 * should take over that drawer. It shouldn't be a drawer on top of a drawer ...
 * hit Done, and then they go back to that drawer", at the same height). The
 * title, Fill / Border and Done share one line; the shared picker fills what is
 * left, its grid and its gradient taking up the slack.
 */
export default function SheetColorPicker({ config, insideSelector, onDone }) {
  const { title = 'Color', tabs = null, ...picker } = config;
  return (
    <div className="mobile-sheet-picker" data-sheet-picker="true">
      <header className="mobile-sheet-picker__header">
        <strong>{title}</strong>
        {tabs && (
          <SheetSegmented
            kind="tab"
            className="is-compact"
            ariaLabel="Which color"
            value={tabs.active}
            options={tabs.items.map((item) => ({ value: item.id, label: item.label }))}
            onChange={tabs.onSelect}
          />
        )}
        <button type="button" aria-label="Done" onClick={onDone}>Done</button>
      </header>
      {/* The project's one CompactColorPicker: `fill` gives it the drawer's
          height. dismissInsideSelector keeps a tap on the drawer's own title or
          Done from counting as outside, and "blocking" keeps a tap past the
          drawer from reaching the page (owner 2026-09-23 dismiss rules). */}
      <CompactColorPicker
        platform="phone"
        chrome={false}
        fill
        dismissInsideSelector={insideSelector}
        dismissMode="blocking"
        onClose={onDone}
        {...picker}
      />
    </div>
  );
}
