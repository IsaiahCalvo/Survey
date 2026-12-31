import { createContext } from 'react';

/** The place in an open phone drawer where a setting's own choices go
    (PhoneSheet.jsx): `{ el, take(on) }`, or null outside a phone drawer. */
export const PhoneSheetSlot = createContext(null);
