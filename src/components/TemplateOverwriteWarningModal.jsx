import DialogCard from './DialogCard.jsx';

export default function TemplateOverwriteWarningModal({
  isOpen, onConfirm, onSaveCopy, onCancel, canOverwrite, fileName,
}) {
  if (!isOpen) return null;

  return (
    <DialogCard
      title="This name is already in use"
      message={<>There is already an item named <strong>{fileName}</strong> in this folder.</>}
      onClose={onCancel}
      width={440}
      zIndex={10000}
      footer={(
        <>
          <button type="button" className="hub-btn dialog-touch-pad" onClick={onCancel}>Cancel</button>
          <button type="button" className="hub-btn hub-btn--primary dialog-touch-pad" onClick={onSaveCopy}>Save a copy</button>
          {canOverwrite && (
            <button type="button" className="hub-btn is-danger dialog-touch-pad" onClick={onConfirm}>Overwrite file</button>
          )}
        </>
      )}
    />
  );
}
