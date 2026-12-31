// "5 devices wait for a Category: Network drop" at the top of the Survey panel
// (KAL-1005). A device that came in with a walk or a job and has no Category
// in the Template is never hidden: this line opens the list, and each device
// opens to its Tag, place, note and photos. It renders nothing when none wait.
import { useEffect, useRef, useState } from 'react';
import Icon from '../Icons';
import { useTooltip } from '../components/Tooltip';
import { waitingGroups, waitingWords } from '../suite/templateRule.js';
import { prefersReducedMotion } from '../utils/motion.js';
import './waitingDevices.css';

export default function WaitingDevices({ markers, phone = false, openIds, noteInfo, onToggle, onLocate, renderDetail }) {
  const tip = useTooltip();
  const [listOpen, setListOpen] = useState(false);
  const boxRef = useRef(null);
  const openId = Object.keys(openIds || {}).find((id) => openIds[id]) ?? null;
  // The list has its own short scroll: a device opened at its foot showed
  // nothing of its place, note and photos.
  useEffect(() => {
    const box = boxRef.current;
    const item = openId ? box?.querySelector('.survey-waiting__item.is-open') : null;
    if (!item) return;
    const [outer, inner] = [box.getBoundingClientRect(), item.getBoundingClientRect()];
    const by = Math.min(inner.bottom - outer.bottom, inner.top - outer.top);
    if (by > 0) box.scrollBy({ top: by, behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
  }, [openId]);
  const groups = waitingGroups(markers);
  const words = waitingWords(groups);
  if (!words) return null;
  const rows = groups.flatMap((group) => group.markers.map((marker) => ({ marker, category: group.name })));
  // A device tapped on the page opens here, list and all.
  const open = listOpen || rows.some(({ marker }) => openIds?.[marker.id]);
  return (
    <section ref={boxRef} className={`survey-waiting${phone ? ' is-phone' : ''}`} aria-label="Devices that wait for a Category" data-survey-waiting="">
      <button
        type="button"
        className="survey-waiting__head"
        aria-expanded={open}
        onClick={() => {
          for (const { marker } of rows) if (openIds?.[marker.id]) onToggle(marker.id, false);
          setListOpen(!open);
        }}
      >
        <span>{words}</span>
        <Icon name="chevronDown" size={14} color="currentColor" />
      </button>
      {open && (
        <ul className="survey-waiting__list">
          {rows.map(({ marker, category }) => {
            const isOpen = Boolean(openIds?.[marker.id]);
            const { text: note, mediaCount } = noteInfo(marker.id);
            const name = marker.name || 'No Tag';
            return (
              <li key={marker.id} id={`highlight-item-${marker.id}`} className={`survey-waiting__item${isOpen ? ' is-open' : ''}`}>
                <div className="survey-waiting__line">
                  <button type="button" className="survey-waiting__open" aria-expanded={isOpen} onClick={() => onToggle(marker.id, !isOpen)}>
                    <span className="survey-waiting__name">{name}</span>
                    {groups.length > 1 && <span className="survey-waiting__category">{category}</span>}
                  </button>
                  {note && <span className="survey-waiting__badge" role="img" aria-label="Has a note"><Icon name="note" size={12} color="currentColor" /></span>}
                  {mediaCount > 0 && (
                    <span className="survey-waiting__badge" aria-label={`${mediaCount} media attachment${mediaCount === 1 ? '' : 's'}`}>
                      <Icon name="image" size={12} color="currentColor" />{mediaCount}
                    </span>
                  )}
                  {marker.pageNumber && marker.bounds ? (
                    <button type="button" className="survey-waiting__locate" aria-label={`Locate ${name} on page`} onClick={() => onLocate(marker)} {...tip('Locate on page', 'below')}>
                      <Icon name="search" size={14} color="currentColor" />
                    </button>
                  ) : null}
                </div>
                {isOpen && <div className="survey-waiting__detail">{renderDetail(marker.id)}</div>}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
