/** The three ways a finger's lasso picks, with what each does in plain words
    (KAL-1064, owner 2026-12-30: "I don't even understand what this window
    crossing and fence shit is"). */
export const LASSO_KINDS = [
  { id: 'window', icon: 'lassoInside', label: 'Fully inside', says: 'Picks only marks that are all the way inside your loop. AutoCAD calls it Window.' },
  { id: 'crossing', icon: 'lassoTouching', label: 'Touching', says: 'Picks every mark your loop goes over, even in part. AutoCAD calls it Crossing.' },
  { id: 'fence', icon: 'lassoLine', label: 'Crossed by a line', says: 'Draw a line, not a loop. Picks every mark the line goes through. AutoCAD calls it Fence.' },
];
