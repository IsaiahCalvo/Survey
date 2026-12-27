// Building, Wing, Floor, and Location for a Survey Marker (#1875).
// Shown on markers that carry suite place fields (e.g. imported from Walkthru
// or Plot), right alongside Tracking and Notes on both desktop and phone.
// Edits commit on blur or Enter via `onChange(patch)` and stay protected on
// Walkthru resends via `suiteWalkBaseline`.
import { useCallback, useEffect, useState } from 'react';
import { SUITE_PLACE_FIELDS, suiteLandingOf } from '../survey/suiteMarkerFields.js';
import Icon from '../Icons';
import './surveyMarkerPlace.css';

const stop = (e) => e.stopPropagation();

const clean = (value) => (typeof value === 'string' ? value.trim() : '');

export function markerHasPlaceFields(marker) {
  if (!marker || typeof marker !== 'object') return false;
  if (typeof marker.suiteId === 'string' && marker.suiteId.trim() !== '') return true;
  return SUITE_PLACE_FIELDS.some((field) => clean(marker[field]) !== '');
}

const PLACE_FIELDS = [
  { key: 'location', label: 'Location', placeholder: 'Room or area', wide: true },
  { key: 'building', label: 'Building', placeholder: 'Building' },
  { key: 'wing', label: 'Wing', placeholder: 'Wing' },
  { key: 'floor', label: 'Floor', placeholder: 'Floor' },
];

// Where its cable ends in Plot (KAL-1012). Plot owns these, so they are words, not fields.
const LANDING_FIELDS = [
  { key: 'closet', label: 'Closet', wide: true },
  { key: 'panel', label: 'Panel' },
  { key: 'port', label: 'Port', rest: true },
];

export default function SurveyMarkerPlace({
  marker,
  canEdit = true,
  onChange,
  variant = 'desktop',
}) {
  const [drafts, setDrafts] = useState(() => ({
    location: clean(marker?.location),
    building: clean(marker?.building),
    wing: clean(marker?.wing),
    floor: clean(marker?.floor),
  }));

  useEffect(() => {
    setDrafts({
      location: clean(marker?.location),
      building: clean(marker?.building),
      wing: clean(marker?.wing),
      floor: clean(marker?.floor),
    });
  }, [marker?.id, marker?.annotationId, marker?.location, marker?.building, marker?.wing, marker?.floor]);

  const commitField = useCallback((key, rawValue) => {
    if (!canEdit || !onChange) return;
    const next = clean(rawValue);
    const current = clean(marker?.[key]);
    if (next === current) return;
    onChange({ [key]: next || null });
  }, [canEdit, marker, onChange]);

  if (!markerHasPlaceFields(marker)) return null;

  const landing = suiteLandingOf(marker);

  return (
    <div
      className={`survey-marker-place survey-marker-place--${variant}`}
      data-testid="survey-marker-place"
      onClick={(e) => e.stopPropagation()}
    >
      {marker.suiteGone && (
        <p className="survey-marker-place__gone">
          <Icon name="warningCircle" size={14} color="currentColor" />
          No longer in the {marker.suiteGone === 'job' ? 'Plot job' : 'walk'}
        </p>
      )}
      {PLACE_FIELDS.map(({ key, label, placeholder, wide }) => (
        <label
          key={key}
          className={`survey-marker-place__field${wide ? ' is-wide' : ''}`}
          data-place-field={key}
        >
          <span className="survey-marker-place__label">{label}</span>
          <input
            type="text"
            className="survey-marker-place__input"
            aria-label={label}
            placeholder={canEdit ? placeholder : '—'}
            value={drafts[key]}
            readOnly={!canEdit}
            onClick={stop}
            onChange={(event) => {
              const value = event.target.value;
              setDrafts((prev) => ({ ...prev, [key]: value }));
            }}
            onBlur={(event) => commitField(key, event.target.value)}
            onKeyDown={(event) => {
              if (event.nativeEvent?.isComposing) return;
              if (event.key === 'Enter') {
                event.preventDefault();
                event.currentTarget.blur();
              } else if (event.key === 'Escape') {
                event.stopPropagation();
                // Blur commits the DOM value before React applies the state update.
                const saved = clean(marker?.[key]);
                event.currentTarget.value = saved;
                setDrafts((prev) => ({ ...prev, [key]: saved }));
                event.currentTarget.blur();
              }
            }}
          />
        </label>
      ))}
      {landing && (
        <dl className="survey-marker-place__landing" aria-label="Where its cable ends">
          {LANDING_FIELDS.filter(({ key }) => landing[key]).map(({ key, label, wide, rest }) => (
            <div key={key} className={`survey-marker-place__field${wide ? ' is-wide' : ''}${rest ? ' is-rest' : ''}`} data-landing-field={key}>
              <dt className="survey-marker-place__label">{label}</dt>
              <dd className="survey-marker-place__words">{landing[key]}</dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}
