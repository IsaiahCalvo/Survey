/*
 * "Pin a tool": a search on top, then a tab for each tool group (KAL-1064;
 * owner 2026-12-30: "a search on top to find a tool, and then tabs into the
 * different tool groups, so you can easily just click through"). The same list
 * fills the dock's card on a computer and the drawer on a phone.
 *
 * While something is typed the search looks in every group, so the tabs dim.
 */
import { useEffect, useRef, useState } from 'react';
import Icon from '../Icons.jsx';
import { SheetSegmented } from '../mobile/MobileToolSheetControls.jsx';
import { matchPinKinds, pinGroupsOf } from '../pinnedTools/pinnedTools.js';
import { choiceIsPinned, matchSurveyPinChoices } from '../pinnedTools/surveyPins.js';
import ClearSearch from './ClearSearch.jsx';
import './PinPicker.css';

const SURVEY = 'Survey';
const SURVEY_GROUPS = ['Survey markers', 'Entities', 'Modules', 'Categories'];

export default function PinPicker({
  phone = false, pins, include, surveyChoices = null, face, surveyIcon, onKind, onSurvey, before = null,
}) {
  const [query, setQuery] = useState('');
  const [picked, setPicked] = useState(null);
  const input = useRef(null);
  const list = useRef(null);
  useEffect(() => {
    // Not on a phone, so the keyboard only comes up when asked for.
    if (!phone) input.current?.focus?.({ preventScroll: true });
  }, [phone]);

  const searching = query.trim().length > 0;
  const found = matchPinKinds(query, include);
  const surveyFound = surveyChoices ? matchSurveyPinChoices(query, surveyChoices) : [];
  const groups = [...(surveyChoices?.length ? [SURVEY] : []), ...pinGroupsOf(matchPinKinds('', include))];
  const group = groups.includes(picked) ? picked : groups[0];
  const kinds = searching ? found : found.filter((kind) => kind.group === group);
  const choices = searching || group === SURVEY ? surveyFound : [];
  const nothing = searching && !found.length && !surveyFound.length;
  const isPinned = (kind) => pins.some((pin) => pin.kind === kind.id);
  const count = pins.length;

  const clear = () => { setQuery(''); input.current?.focus?.({ preventScroll: true }); };
  const onKeyDown = (event) => {
    if (event.key !== 'Escape') event.stopPropagation();
    if (event.key === 'Enter' && searching) {
      const choice = surveyFound.find((entry) => !choiceIsPinned(entry, pins));
      if (!choice && !found.length) return;
      event.preventDefault();
      if (choice) onSurvey?.(choice);
      else if (!phone || !isPinned(found[0])) onKind(found[0].id);
    } else if (event.key === 'ArrowDown') {
      event.preventDefault();
      list.current?.querySelector('button:not(:disabled)')?.focus();
    }
  };
  // In the drawer a tile stays on show and says whether it is pinned; in the
  // card one press pins it and the card closes.
  const role = phone ? undefined : 'menuitem';

  return (
    <div className={`pin-picker${phone ? ' is-phone' : ''}`}>
      {before}
      <div className="pin-picker__search">
        <Icon name="search" size={14} color="currentColor" />
        <input
          ref={input}
          type="search"
          value={query}
          placeholder="Find a tool"
          aria-label="Find a tool"
          data-pin-search="true"
          enterKeyHint="done"
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={onKeyDown}
        />
      </div>
      <div className="pin-picker__tabs" data-dim={searching || undefined} inert={searching || undefined}>
        <SheetSegmented
          kind="tab"
          ariaLabel="Tool groups"
          value={group}
          options={groups.map((name) => ({ value: name, label: name }))}
          onChange={setPicked}
        />
      </div>
      <div ref={list} className="pin-picker__list" key={searching ? 'found' : group}>
        {nothing ? (
          <div className="pin-picker__none" data-pin-search-empty="true"><ClearSearch query={query} onClear={clear} center /></div>
        ) : null}
        {SURVEY_GROUPS.map((name) => {
          const own = choices.filter((choice) => choice.group === name);
          if (!own.length) return null;
          const markers = name === 'Survey markers';
          return (
            <div key={name} role="group" aria-label={name} data-pin-survey-group={name}>
              <div className="pin-picker__heading">{name}</div>
              <div className={markers ? 'pin-picker__tiles' : 'pin-picker__rows'}>
                {own.map((choice) => {
                  const pinned = choiceIsPinned(choice, pins);
                  return (
                    <button
                      key={choice.key}
                      type="button"
                      role={role}
                      data-pin-survey={choice.key}
                      disabled={!phone && pinned}
                      aria-pressed={phone ? pinned : undefined}
                      aria-label={!phone && pinned ? `${choice.label}, pinned` : choice.label}
                      onClick={() => onSurvey?.(choice)}
                    >
                      {markers ? surveyIcon(choice, phone ? 22 : 16) : face(choice)}
                      <span className="pin-picker__text">
                        <span>{choice.label}</span>
                        {!markers && (choice.sub || pinned)
                          ? <span className="pin-picker__sub">{pinned ? 'Pinned' : choice.sub}</span>
                          : null}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
        {kinds.length ? (
          <div className="pin-picker__tiles" role="group" aria-label={searching ? 'Tools found' : group}>
            {kinds.map((kind) => (
              <button
                key={kind.id}
                type="button"
                role={role}
                data-pin-kind={kind.id}
                aria-pressed={phone ? isPinned(kind) : undefined}
                onClick={() => onKind(kind.id)}
              >
                <Icon name={kind.iconName} size={phone ? 22 : 16} color="currentColor" />
                <span>{kind.label}</span>
              </button>
            ))}
          </div>
        ) : null}
      </div>
      {phone ? (
        <p className="pin-picker__foot" aria-live="polite">
          {count ? `${count} pinned. ` : ''}Tap a tool to pin it. Tap it again to take it off.
        </p>
      ) : null}
    </div>
  );
}
