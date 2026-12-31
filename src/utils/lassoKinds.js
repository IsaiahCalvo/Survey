/** The three ways a finger's lasso picks, by the names CAD programs give them,
    with what each does in plain words (KAL-1064, owner 2026-12-31: "change the
    names back to Fence and all that"). */
export const LASSO_KINDS = [
  { id: 'window', icon: 'lassoInside', label: 'Window', says: 'Picks only marks that sit fully inside your loop.' },
  { id: 'crossing', icon: 'lassoTouching', label: 'Crossing', says: 'Picks marks inside your loop and any it touches.' },
  { id: 'fence', icon: 'lassoLine', label: 'Fence', says: 'Draw a line, not a loop. Picks each mark it goes through.' },
];
