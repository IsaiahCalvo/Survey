/* The phone's Hyperlink drawer (KAL-1064). Its state and its rules are
   HyperlinkDialog's, the computer's card. With no border the color has nothing
   to paint: its row dims and stays where it is. */
import { useState } from 'react';
import { PRESET_COLORS } from '../components/CompactColorPicker';
import { LINK_COLORS, LINK_STYLES, LINK_TARGETS } from '../utils/linkTool.js';
import PhoneSheet from './PhoneSheet.jsx';
import SheetColorPicker from './SheetColorPicker.jsx';
import { SheetRow, SheetSection, SheetSegmented, SheetSwatchRow } from './MobileToolSheetControls.jsx';
import { SheetActions, SheetButton, SheetInput, SheetProblem, SheetSay, SheetTakeover } from './SheetForm.jsx';
import { LinkSample } from './FormSamples.jsx';

const STYLE_WORDS = { dashed: 'Dashed', underline: 'Line', none: 'None' };
const nameOf = (color) => LINK_COLORS.find((c) => c.color.toLowerCase() === color.toLowerCase())?.label || color;

export default function HyperlinkSheet({
  open, mode, numPages, action, ready, error, keepsArea, kind, onKind, value, onType, style, onStyle, color, onColor, onSubmit, onClose,
}) {
  const [picking, setPicking] = useState(false);
  if (!open && picking) setPicking(false);
  const page = kind === 'page';
  return (
    <PhoneSheet
      open={open}
      onClose={onClose}
      title="Hyperlink"
      label={mode === 'edit' ? 'Edit hyperlink' : 'New hyperlink'}
      data-hyperlink-dialog={mode}
    >
      <div className="sheet-form">
        <LinkSample style={style} color={color} />
        <SheetSection>
          <SheetRow label="Link to">
            <SheetSegmented ariaLabel="Link to" value={kind} options={LINK_TARGETS.map((t) => ({ value: t.id, label: t.label }))} onChange={onKind} />
          </SheetRow>
          <div className="sheet-slot">
            {kind === 'area' ? (
              <SheetSay key="area">{keepsArea ? 'Keeps the area it opens now.' : 'Tap Choose Area, then drag a box round the place it should open.'}</SheetSay>
            ) : (
              <SheetRow key={kind} label={page ? 'Page' : 'Address'}>
                <SheetInput
                  inputMode={page ? 'numeric' : 'url'}
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  enterKeyHint="done"
                  aria-label={page ? 'Page number' : 'Web address'}
                  placeholder={page ? (numPages > 1 ? `1 to ${numPages}` : '1') : 'example.com'}
                  value={value}
                  onChange={(event) => onType(event.target.value)}
                  onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); onSubmit(); } }}
                />
              </SheetRow>
            )}
          </div>
          <SheetProblem>{error}</SheetProblem>
          <SheetRow label="Style">
            <SheetSegmented ariaLabel="Style" value={style} options={LINK_STYLES.map((s) => ({ value: s.id, label: STYLE_WORDS[s.id] || s.label }))} onChange={onStyle} />
          </SheetRow>
        </SheetSection>
        <SheetSection className="sheet-link-color">
          <div className="sheet-dims" inert={style === 'none'}>
            <SheetSwatchRow
              colors={PRESET_COLORS}
              value={color}
              ariaLabel="Color"
              swatchLabel={nameOf}
              customLabel="Any color"
              onPick={onColor}
              onCustom={() => setPicking(true)}
            />
          </div>
        </SheetSection>
        <SheetActions>
          <SheetButton kind="main" disabled={!ready} data-hyperlink-submit="" onClick={onSubmit}>{action}</SheetButton>
        </SheetActions>
      </div>
      <SheetTakeover open={picking} onBack={() => setPicking(false)}>
        <SheetColorPicker
          insideSelector=".mobile-tool-sheet"
          config={{ title: 'Color', color, opacity: 1, showOpacity: false, firstPreset: 'none', onChange: (hex) => onColor(hex) }}
          onDone={() => setPicking(false)}
        />
      </SheetTakeover>
    </PhoneSheet>
  );
}
