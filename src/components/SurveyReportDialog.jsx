// Share > Export survey report…: pick the file type. The same four files, and
// the same maker, as the Survey panel's Report button (KAL-1001).
import { useState } from 'react';
import Icon from '../Icons';
import Spinner from './Spinner';
import DialogCard from './DialogCard';
import { REPORT_FORMATS } from './SurveyReportMenu.jsx';
import { downloadSurveyReportAs, surveyReportKit } from '../services/surveyReport.js';
import { useDocumentPeople } from '../hooks/useDocumentPeople.js';
import { isFeatureOn } from '../featureFlags.js';
import { failureWords } from '../utils/failureWords.js';
import { showToast } from '../utils/toast.js';
import './SurveyReportDialog.css';

export default function SurveyReportDialog({ template, templates, markers, pdfFile, onClose }) {
  const [trackingOn] = useState(() => isFeatureOn('marker-tracking'));
  const people = useDocumentPeople(pdfFile?.id || null, { enabled: trackingOn });
  const [making, setMaking] = useState(null);
  const make = async (format) => {
    if (making) return;
    setMaking(format);
    try {
      const fileName = await downloadSurveyReportAs(format, { template, templates, markers, pdfFile, people });
      showToast(`Exported ${fileName}`, 'success');
      onClose();
    } catch (error) {
      console.error('Failed to create the survey report', error);
      showToast(failureWords('Couldn’t make the report', error), 'error');
      setMaking(null);
    }
  };
  return (
    <DialogCard
      title="Export survey report"
      message={`${template?.name || 'This survey'}, laid out as ${surveyReportKit(template, templates).label}. You pick the layout in the Template.`}
      onClose={onClose}
      busy={Boolean(making)}
      width={360}
    >
      <div className="survey-report-dialog">
        {REPORT_FORMATS.map((format) => (
          <button key={format.id} type="button" className="survey-report-dialog__row" aria-busy={making === format.id || undefined} aria-disabled={Boolean(making) || undefined} onClick={() => make(format.id)}>
            {making === format.id ? <Spinner size={16} color="var(--text-1)" trackColor="var(--surface-3)" /> : <Icon name={format.icon} size={16} />}
            <span>{format.label}</span>
          </button>
        ))}
      </div>
    </DialogCard>
  );
}
