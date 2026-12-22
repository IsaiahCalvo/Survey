import { useEffect } from 'react';

/** While `on`, a reload or a closed tab asks first: typed text is not saved yet (#2578). */
export function useLeaveWarning(on) {
  useEffect(() => {
    if (!on) return undefined;
    const ask = (event) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', ask);
    return () => window.removeEventListener('beforeunload', ask);
  }, [on]);
}
