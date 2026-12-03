import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import CommentsPanel from '../../../src/sidebar/CommentsPanel.jsx';
import PagePinsHost from '../../../src/components/pins/PagePinsHost.jsx';
import PagePinsLayer from '../../../src/components/pins/PagePinsLayer.jsx';
import ToastHost from '../../../src/components/ToastHost.jsx';
import { TagPopover } from '../../../src/home/HomeLibraryBits.jsx';
import { ARM_PAGE_COMMENT_EVENT } from '../../../src/services/pagePinsStore.js';
import '../../../src/styles.css';

const documentId = '20000000-0000-4000-8000-000000000001';
const userId = '20000000-0000-4000-8000-000000000002';
localStorage.setItem('survey.flag.page-comments-one', '1');

function Fixture() {
  const phone = window.innerWidth <= 720;
  const [labelsOpen, setLabelsOpen] = useState(false);
  const [labels, setLabels] = useState([]);
  const [activeTool, setActiveTool] = useState('pan');
  useEffect(() => {
    const arm = (event) => {
      event.preventDefault();
      setActiveTool('pin');
    };
    window.addEventListener(ARM_PAGE_COMMENT_EVENT, arm);
    return () => window.removeEventListener(ARM_PAGE_COMMENT_EVENT, arm);
  }, []);

  return (
    <>
      <button type="button" onClick={() => setLabelsOpen(true)}>Add label…</button>
      {labelsOpen && (
        <TagPopover
          anchorRect={{ top: 0, bottom: 35, left: 45 }}
          docs={[{ id: documentId, name: 'Example PDF' }]}
          tagsByDoc={new Map([[documentId, labels]])}
          onAdd={(_ids, tags) => setLabels(tags)}
          onClose={() => setLabelsOpen(false)}
        />
      )}
      <CommentsPanel documentId={documentId} user={{ id: userId }} canWrite />
      {phone ? (
        <div className="mobile-pdf-tools" style={{ position: 'fixed', left: 0, top: 120, width: 36, height: 600 }} />
      ) : (
        <div data-pinned-dock-shell="right" style={{ position: 'fixed', left: 1181, top: 325, width: 37, height: 200 }}>+</div>
      )}
      <div className="survey-pdfjs-page-div" style={{ position: 'fixed', left: 49, right: 47, top: 240, bottom: 24 }}>
        <PagePinsLayer documentId={documentId} pageNumber={1} pageWidth={window.innerWidth - 96} pageHeight={window.innerHeight - 264} activeTool={activeTool} />
      </div>
      <PagePinsHost enabled documentId={documentId} userId={userId} activeTool={activeTool} setActiveTool={setActiveTool} />
      <ToastHost />
    </>
  );
}

createRoot(document.getElementById('root')).render(<Fixture />);
