// The stylesheets of the bar over a picked mark, the Properties panel and the
// Stamp and Signature cards, and the pen types. AppShell imports this file where it used to
// import those parts, so the rules keep their place in the main stylesheet now
// that their code loads with the viewer (as surveyRailStyles.js for the rails).
import './components/QuickStyleControls.css';
import './components/LineEndingsPicker.css';
import './components/SelectionQuickBar.css';
import './components/SelectionPropertiesPanel.css';
import './components/StampPickerCard.css';
import './components/SignatureCard.css';
import './components/PenTypePicker.css';

// Used by AppShell, so the file is a real part of the app and its styles are
// loaded before the main stylesheet (vite.config.js, 'viewer-card-styles').
export const VIEWER_CARD_STYLES = 'viewer-card-styles';
