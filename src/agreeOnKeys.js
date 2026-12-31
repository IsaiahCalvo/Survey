// Before anything listens for a key. See utils/keyboardLetters.js.
import { installKeyboardLetters } from './utils/keyboardLetters.js';
import { TYPING_SELECTOR } from './components/dismissRules.js';

if (typeof window !== 'undefined') installKeyboardLetters(TYPING_SELECTOR);
