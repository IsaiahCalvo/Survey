// The marks on the open document could not be read (KAL-1044): a refusal, a
// server fault or no network. The PDF still shows, so without this the page
// looks like one nobody has drawn on. It goes by itself once the marks load.
import { useEffect, useState } from 'react';
import { PageFootChip } from './MarksHiddenChip.jsx';
import { marksNotLoadedWords } from '../utils/marksNotLoadedWords.js';
import BusyLabel from './BusyLabel';

export default function MarksNotLoadedChip({ hydration, onRetry }) {
  const [trying, setTrying] = useState(false);
  // Every failed try hands over a new object.
  useEffect(() => { setTrying(false); }, [hydration]);
  const { text, canRetry } = marksNotLoadedWords(hydration?.failure);
  return (
    <PageFootChip data-marks-not-loaded="">
      <span>{text}</span>
      {canRetry && (
        <button type="button" disabled={trying} onClick={() => { setTrying(true); onRetry?.(); }}>
          <BusyLabel busy={trying} doing="Trying…">Try again</BusyLabel>
        </button>
      )}
    </PageFootChip>
  );
}
