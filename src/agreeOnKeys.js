// Before anything listens for a key. See utils/keyboardLetters.js.
import { installKeyboardLetters } from './utils/keyboardLetters.js';

if (typeof window !== 'undefined') installKeyboardLetters();
