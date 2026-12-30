// The pen type menu (desktop) and tiles (phone), loaded with the viewer and not
// with Home: their samples are drawn with the pen's own ink code, which is
// large. loadPDFViewerModule (AppShell.jsx) waits for them.
import { preloadedComponent } from '../utils/preloadedComponent.js';

const load = () => import('./PenTypePicker.jsx');
const menu = preloadedComponent(load, (module) => module.PenTypeMenu);
const tiles = preloadedComponent(load);

export const PenTypeMenu = menu.Component;
export const PenTypeTiles = tiles.Component;
export const loadPenTypeParts = () => Promise.all([menu.load(), tiles.load()]);
