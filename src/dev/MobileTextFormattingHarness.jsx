import { useMemo, useState } from 'react';
import { MobileToolProperties } from '../mobile/MobilePdfViewerChrome';

const INITIAL_STATE = {
  fontColor: '#1e293b',
  fontFamily: 'Arial',
  fontSize: 16,
  bold: false,
  italic: false,
  underline: false,
  strike: false,
  verticalAlign: 'top',
  textAlign: 'left',
};

export default function MobileTextFormattingHarness() {
  const mode = new URLSearchParams(window.location.search).get('mobileTextFormattingHarness') || 'text';
  const [formatting, setFormatting] = useState(INITIAL_STATE);
  const [strip, setStrip] = useState({ eraserMode: 'partial', borderStyle: mode === 'cloud' ? 'cloud' : 'solid', cloudIntensity: 2, bumpWrites: 0, arrowheadStyle: 'solidTriangle' });
  const update = (patch) => setFormatting((current) => ({ ...current, ...patch }));
  const api = useMemo(() => {
    if (mode === '1' || mode === 'text') {
      return {
        activeTool: 'text',
        contextTool: 'text',
        richTextEditor: {
          state: formatting,
          api: {
            setFontColor: (fontColor) => update({ fontColor }),
            setFontFamily: (fontFamily) => update({ fontFamily }),
            setFontSize: (fontSize) => update({ fontSize }),
            toggleBold: () => update({ bold: !formatting.bold }),
            toggleItalic: () => update({ italic: !formatting.italic }),
            toggleUnderline: () => update({ underline: !formatting.underline }),
            toggleStrike: () => update({ strike: !formatting.strike }),
            setTextAlign: (textAlign) => update({ textAlign }),
            setVerticalAlign: (verticalAlign) => update({ verticalAlign }),
          },
        },
      };
    }
    return {
      activeTool: mode === 'cloud' ? 'rect' : mode,
      contextTool: mode === 'cloud' ? 'rect' : mode,
      supportsCloudStyle: mode === 'cloud',
      cloudIntensity: strip.cloudIntensity,
      setCloudIntensity: (cloudIntensity) => setStrip((current) => ({ ...current, cloudIntensity, bumpWrites: current.bumpWrites + 1 })),
      eraserMode: strip.eraserMode,
      eraserSizeInputValue: '24',
      setEraserMode: (eraserMode) => setStrip((current) => ({ ...current, eraserMode })),
      handleEraserSizeInputChange: () => {},
      handleEraserSizeInputBlur: () => {},
      strokeWidthInputValue: '4',
      strokeColor: '#ff0000',
      fillColor: '#ffffff',
      handleStrokeWidthInputChange: () => {},
      handleStrokeWidthInputBlur: () => {},
      handleStrokeColorChange: () => {},
      handleFillColorChange: () => {},
      lineBorderStyle: strip.borderStyle,
      setLineBorderStyle: (borderStyle) => setStrip((current) => ({ ...current, borderStyle })),
      arrowheadStyle: strip.arrowheadStyle,
      setArrowheadStyle: (arrowheadStyle) => setStrip((current) => ({ ...current, arrowheadStyle })),
    };
  }, [formatting, mode, strip]);

  return (
    <main style={{ width: '100%', minHeight: 180, marginTop: 24, position: 'relative', background: '#0d0f14' }}>
      <MobileToolProperties api={api} />
      <output data-testid="formatting-state" style={{ position: 'absolute', top: 70, left: 12, right: 12, overflowWrap: 'anywhere', color: 'white' }}>
        {JSON.stringify(mode === '1' || mode === 'text' ? formatting : strip)}
      </output>
    </main>
  );
}
