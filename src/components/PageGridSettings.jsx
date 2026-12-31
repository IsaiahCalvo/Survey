/**
 * Page grid settings (Nightly, flag 'grid-settings'; owner 2026-10-26,
 * redesigned 2026-11-09): Show grid, then Fine / Normal / Wide in a row (the
 * grid glides to its new size), a spacing slider that redraws the grid live,
 * and the value with its unit: paper units (in, mm) or drawing units (ft, m)
 * that follow each page's scale. Sliding or typing makes it a custom size.
 * Desktop: the rail's grid button opens this as a small card. Phone: the
 * same panel sits under the Page grid row of the zoom menu.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import RailFlyout from './RailFlyout.jsx';
import Icon from '../Icons';
import { moveGroupFocus } from '../utils/radioGroupKeys.js';
import ButtonGroup from './ButtonGroup.jsx';
import ValueSelect from './ValueSelect.jsx';
import {
    PAGE_GRID_DENSITIES,
    PAGE_GRID_SETTINGS_EVENT,
    PAGE_GRID_UNITS,
    animateNextPageGridChange,
    applyPageGridSettings,
    endPageGridPreview,
    loadPageGridSettings,
    pageGridPresetValue,
    pageGridSliderPosition,
    pageGridSliderRawValue,
    pageGridSliderValue,
    pageGridUsesDrawingScale,
    previewPageGridSettings,
    setPageGridSettings,
} from '../utils/pageGrid';
import './PageGridSettings.css';
import { watchLightPopover } from './dismissRules.js';
import { parseTypedNumber } from '../utils/typedNumber.js';
import { useBackLayer } from '../utils/backNavigation.js';

export const usePageGridSettings = () => {
    const [settings, setSettings] = useState(() => loadPageGridSettings());
    useEffect(() => {
        applyPageGridSettings(settings);
        const onEvent = (e) => setSettings(e.detail || loadPageGridSettings());
        window.addEventListener(PAGE_GRID_SETTINGS_EVENT, onEvent);
        return () => window.removeEventListener(PAGE_GRID_SETTINGS_EVENT, onEvent);
    }, [settings]);
    // Saving dispatches PAGE_GRID_SETTINGS_EVENT, which PDFViewer turns into
    // its own setState, so it must run in the event handler, never inside a
    // setState updater (React runs those during render: "Cannot update a
    // component while rendering a different component").
    const latestRef = useRef(settings);
    useEffect(() => { latestRef.current = settings; }, [settings]);
    const update = useCallback((patch) => {
        const next = setPageGridSettings({ ...latestRef.current, ...patch });
        latestRef.current = next;
        setSettings(next);
    }, []);
    return [settings, update];
};

/*
 * Eases the previewed spacing toward the slider's value, one step a frame,
 * in log space (the slider is a log scale, so a fine grid and a wide one
 * move alike). About 60 ms to cover most of a move: the grid keeps up with
 * the thumb but never jumps. Reduced motion: straight there.
 */
const SPACING_EASE_MS = 60;
const useSmoothedSpacing = (onFrame) => {
    const state = useRef({ raf: 0, current: null, target: null, last: 0 });
    const stop = useCallback(() => {
        const s = state.current;
        if (s.raf) cancelAnimationFrame(s.raf);
        s.raf = 0;
        s.current = null;
    }, []);
    useEffect(() => stop, [stop]);
    const to = useCallback((target, from) => {
        const s = state.current;
        s.target = target;
        if (s.current == null) s.current = from > 0 ? from : target;
        const reduce = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
        if (reduce || typeof requestAnimationFrame === 'undefined') {
            s.current = target;
            onFrame(target);
            return;
        }
        if (s.raf) return;
        s.last = 0;
        const step = (now) => {
            const dt = s.last ? Math.min(64, now - s.last) : 16;
            s.last = now;
            const k = 1 - Math.exp(-dt / SPACING_EASE_MS);
            const next = s.current * Math.pow(s.target / s.current, k);
            const done = Math.abs(Math.log(s.target / next)) < 0.002;
            s.current = done ? s.target : next;
            onFrame(s.current);
            s.raf = done ? 0 : requestAnimationFrame(step);
        };
        s.raf = requestAnimationFrame(step);
    }, [onFrame]);
    return useMemo(() => ({ to, stop }), [to, stop]);
};

/** The switch's track and knob (off: an outlined track, on: gold). */
const PageGridKnob = () => <span className="page-grid-settings__knob" aria-hidden="true" />;

export function PageGridSettingsPanel({ on, toggle, phone = false, showSwitch = true }) {
    const [settings, update] = usePageGridSettings();
    const preset = settings.density !== 'custom';
    const paperUnit = !pageGridUsesDrawingScale({ ...settings, density: 'custom' });
    // A preset is a paper size: with a drawing unit saved, the card shows it
    // in inches. The field and slider show the preset's size, else the
    // custom value.
    const unit = preset && !paperUnit ? 'in' : settings.customUnit;
    const shownValue = preset ? pageGridPresetValue(settings.density, unit) : settings.customValue;
    const [draft, setDraft] = useState(String(shownValue));
    useEffect(() => { setDraft(String(shownValue)); }, [shownValue]);
    // A slider drag previews on the page each frame and saves once, on release.
    const [dragValue, setDragValue] = useState(null);
    const dragging = dragValue != null;
    const sliderValue = dragging ? dragValue : shownValue;
    // Owner 2026-11-10: the grid jumped while sliding ("very snappy ...
    // jittery"). The thumb's value is rounded to a tidy number (0.1 in above
    // an inch: a 10% jump per step) and each move snapped the grid straight
    // there. The page now follows an eased, unrounded value instead, so the
    // grid grows and shrinks smoothly; only the number shown is tidy.
    const previewRef = useRef({ settings, unit });
    previewRef.current = { settings, unit };
    const smooth = useSmoothedSpacing(useCallback((value) => {
        const { settings: saved, unit: u } = previewRef.current;
        previewPageGridSettings({ ...saved, density: 'custom', customUnit: u, customValue: value }, saved);
    }, []));
    const commitValue = (value, { glide = false } = {}) => {
        smooth.stop();
        endPageGridPreview();
        // The eased preview may sit a hair off the tidy saved value; the
        // saved step glides the last bit instead of jumping.
        if (glide) animateNextPageGridChange();
        if (value > 0 && Number.isFinite(value)) update({ customValue: value, customUnit: unit, density: 'custom' });
    };
    const commitDraft = () => {
        const n = parseTypedNumber(draft);
        if (n > 0) commitValue(n);
        else setDraft(String(shownValue));
    };
    const pickPreset = (density) => {
        if (density === settings.density) return;
        animateNextPageGridChange();
        update({ density, customUnit: unit, customValue: pageGridPresetValue(density, unit) });
    };
    const onSlide = (event) => {
        const value = pageGridSliderValue(event.target.value, unit);
        setDragValue(value);
        setDraft(String(value));
        smooth.to(pageGridSliderRawValue(event.target.value, unit), sliderValue);
    };
    const endSlide = () => {
        if (dragValue == null) return;
        const value = dragValue;
        setDragValue(null);
        commitValue(value, { glide: true });
    };
    const unitOptions = PAGE_GRID_UNITS.map((u) => ({ value: u.id, label: u.label }));
    const pickUnit = (customUnit) => {
        // Keep the same paper size when moving between in and mm.
        const fromPt = { in: 72, mm: 72 / 25.4 }[unit];
        const toPt = { in: 72, mm: 72 / 25.4 }[customUnit];
        if (fromPt && toPt) {
            const v = Math.round(((shownValue * fromPt) / toPt) * 100) / 100;
            update({ customUnit, customValue: v > 0 ? v : settings.customValue });
            return;
        }
        update({ customUnit, density: 'custom' });
    };
    const slider = (
        <input
            type="range"
            className="page-grid-settings__slider"
            min="0"
            max="1000"
            step="1"
            aria-label="Grid spacing"
            aria-valuetext={`${sliderValue} ${unit}`}
            value={pageGridSliderPosition(sliderValue, unit)}
            onChange={onSlide}
            onPointerUp={endSlide}
            onKeyUp={endSlide}
            onBlur={endSlide}
            style={{ '--fill': `${pageGridSliderPosition(sliderValue, unit) / 10}%` }}
        />
    );
    const customRow = (
        <div className="page-grid-settings__custom">
            {!phone && <span className="page-grid-settings__label">Spacing</span>}
            <input
                type="text"
                inputMode="decimal"
                aria-label="Grid spacing value"
                value={draft}
                onChange={(e) => setDraft(e.target.value.replace(/[^0-9.,]/g, ''))}
                onBlur={commitDraft}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); commitDraft(); } }}
            />
            {phone ? (
                <select aria-label="Grid unit" value={unit} onChange={(e) => pickUnit(e.target.value)}>
                    {/* The phone box is 52px wide: the short word only ("ft", not
                        "ft (drawing)"); the hint below says drawing units follow
                        each page's scale. */}
                    {unitOptions.map((u) => <option key={u.value} value={u.value}>{u.value}</option>)}
                </select>
            ) : (
                <ValueSelect
                    label="Grid unit"
                    size="sm"
                    className="page-grid-settings__unit"
                    value={unit}
                    options={unitOptions}
                    onChange={pickUnit}
                />
            )}
        </div>
    );
    return (
        <div className={`page-grid-settings${phone ? ' is-phone' : ''}${on ? '' : ' is-off'}`} data-page-grid-settings="true">
            {showSwitch && (
                <button type="button" role="switch" aria-checked={on} className="page-grid-settings__switch" onClick={toggle}>
                    <span>Show grid</span>
                    <PageGridKnob />
                </button>
            )}
            {phone ? (
                // The phone's zoom menu is the page pill's width (owner
                // 2026-10-02), too narrow for three joined buttons ("F N W").
                // The presets are rows there, like the fit rows above them.
                <div role="radiogroup" aria-label="Grid spacing preset" className="page-grid-settings__preset-rows" onKeyDown={moveGroupFocus}>
                    {PAGE_GRID_DENSITIES.map((d) => {
                        const chosen = settings.density === d.id;
                        return (
                            <button
                                key={d.id}
                                type="button"
                                role="radio"
                                aria-checked={chosen}
                                aria-label={`${d.label}, ${d.hint}`}
                                tabIndex={chosen || (settings.density === 'custom' && d.id === 'fine') ? 0 : -1}
                                className={chosen ? 'is-active' : undefined}
                                onClick={() => pickPreset(d.id)}
                            >
                                <span>{d.label}</span>
                                {chosen && <Icon name="check" size={14} color="currentColor" />}
                            </button>
                        );
                    })}
                </div>
            ) : (
                <ButtonGroup
                    label="Grid spacing preset"
                    size="sm"
                    fill
                    className="page-grid-settings__presets"
                    value={settings.density}
                    options={PAGE_GRID_DENSITIES.map((d) => ({ value: d.id, label: d.label, ariaLabel: `${d.label}, ${d.hint}` }))}
                    onChange={pickPreset}
                />
            )}
            {/* Owner 2026-11-10 second pass: the desktop card reads presets,
                then a labelled Spacing line, then the slider; the phone keeps
                the slider over its value box. */}
            {phone ? <>{slider}{customRow}</> : <>{customRow}{slider}</>}
            {pageGridUsesDrawingScale(settings) && (
                <p className="page-grid-settings__hint">Follows each page's scale. Pages with no scale keep a 1/2 in grid.</p>
            )}
        </div>
    );
}

/**
 * The rail's grid button with the settings card. `renderButton({ open, onClick, ref })`.
 * Owner 2026-11-10: the card is a RailFlyout (titled, off the rail's edge,
 * like Page fit above it) with the show/hide switch in its title row.
 */
export function PageGridMenu({ on, toggle, renderButton }) {
    const [open, setOpen] = useState(false);
    useBackLayer(open, () => setOpen(false));
    const hostRef = useRef(null);
    const buttonRef = useRef(null);
    const cardRef = useRef(null);
    useEffect(() => {
        if (!open) return undefined;
        const stopWatching = watchLightPopover({
            // The unit list is portalled to <body>; a press in it is the card's.
            contains: (target) => Boolean(buttonRef.current?.contains(target) || cardRef.current?.contains(target)
                || target.closest?.('.value-select__menu')),
            close: () => setOpen(false),
            escape: false,
        });
        const onKeyDown = (event) => {
            if (event.key !== 'Escape') return;
            event.stopPropagation();
            setOpen(false);
            buttonRef.current?.focus();
        };
        document.addEventListener('keydown', onKeyDown, true);
        return () => {
            stopWatching();
            document.removeEventListener('keydown', onKeyDown, true);
        };
    }, [open]);
    return (
        <div ref={hostRef} className="page-grid-menu">
            {renderButton({ open, ref: buttonRef, onClick: () => setOpen((v) => !v) })}
            {open && (
                <RailFlyout
                    onDone={() => setOpen(false)}
                    cardRef={cardRef}
                    role="dialog"
                    aria-label="Page grid"
                    title="Page grid"
                    className="page-grid-settings__card"
                    headerEnd={(
                        <button type="button" role="switch" aria-checked={on} aria-label="Show grid" className="page-grid-settings__switch is-head" onClick={toggle}>
                            <PageGridKnob />
                        </button>
                    )}
                >
                    <PageGridSettingsPanel on={on} toggle={toggle} showSwitch={false} />
                </RailFlyout>
            )}
        </div>
    );
}
