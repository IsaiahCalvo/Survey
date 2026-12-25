// The Survey panel with nothing to list: one sentence and, when there is a way on, its button.
import './waitingDevices.css';

export default function SurveyEmpty({ text, action = null }) {
  return (
    <div className="survey-empty" data-survey-empty="">
      <p>{text}</p>
      {action && <button type="button" className="btn btn-primary btn-md" onClick={action.onClick}>{action.label}</button>}
    </div>
  );
}
