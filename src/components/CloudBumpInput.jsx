import { useRef, useState } from 'react';

// A partial number belongs to the field. Only a finished value should change
// the selected mark or create an undo step.
export default function CloudBumpInput({ value, onCommit, ...props }) {
  const [draft, setDraft] = useState(null);
  const cancel = useRef(false);
  return (
    <input
      {...props}
      inputMode="numeric"
      pattern="[0-9]*"
      data-cancel-edit-on-escape={draft !== null ? 'true' : undefined}
      value={draft ?? value}
      onChange={(event) => {
        const raw = event.currentTarget.value;
        if (/^\d*$/.test(raw)) setDraft(raw);
      }}
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing) return;
        if (event.key === 'Escape' && draft !== null) {
          event.stopPropagation();
          event.preventDefault();
          cancel.current = true;
          event.currentTarget.blur();
        } else if (event.key === 'Enter') {
          event.preventDefault();
          event.currentTarget.blur();
        }
      }}
      onBlur={() => {
        const discard = cancel.current;
        cancel.current = false;
        setDraft(null);
        if (discard || !draft) return;
        const next = Math.max(1, Math.min(20, Number(draft)));
        if (next !== Number(value)) onCommit(next);
      }}
    />
  );
}
