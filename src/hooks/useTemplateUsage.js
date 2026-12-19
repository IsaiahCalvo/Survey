import { useEffect, useState } from 'react';
import { getOtherSurveysUsingTemplate } from './useDatabase';

// Both category creation and Excel import can change a shared template.
// Only a successful check for this template and document can allow that.
export function useTemplateUsage(isOpen, templateId, currentSurveyId) {
  const [result, setResult] = useState(null);
  useEffect(() => {
    setResult(null);
    if (!isOpen) return;
    let active = true;
    getOtherSurveysUsingTemplate(templateId, currentSurveyId).then(
      rows => { if (active) setResult({ templateId, currentSurveyId, rows }); },
      () => { if (active) setResult({ templateId, currentSurveyId, rows: null }); },
    );
    return () => { active = false; };
  }, [isOpen, templateId, currentSurveyId]);

  const current = result && result.templateId === templateId && result.currentSurveyId === currentSurveyId;
  const rows = current ? result.rows : null;
  return {
    otherSurveys: rows ?? [],
    canModifyTemplate: Array.isArray(rows) && rows.length === 0,
    checkingUsage: !current,
    usageFailed: current && !Array.isArray(rows),
  };
}
