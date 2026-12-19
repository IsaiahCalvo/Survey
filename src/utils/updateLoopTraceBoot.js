// KAL-954: start the update-loop trace before react-dom loads (it reads the
// DevTools hook once, as it loads). main.jsx imports this first. On in Survey
// Nightly and for test robots (WebDriver) only; see updateLoopTrace.js.
import { installUpdateLoopTrace } from './updateLoopTrace.js';

const nightly = import.meta.env?.VITE_RELEASE_CHANNEL === 'nightly';
const robot = typeof navigator !== 'undefined' && navigator.webdriver === true;
if (nightly || robot) installUpdateLoopTrace();
