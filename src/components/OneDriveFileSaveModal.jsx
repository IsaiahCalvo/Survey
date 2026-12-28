import { useState, useEffect } from 'react';
import DialogCard from './DialogCard.jsx';
import { COLORS, TYPOGRAPHY, BORDERS } from '../theme';
import OneDriveFolderBrowser, { MY_FILES } from './OneDriveFolderBrowser';
import { showToast } from '../utils/toast';

const OneDriveFileSaveModal = ({
  isOpen,
  onSave,
  onClose,
  graphClient,
  defaultFileName = 'export.xlsx',
  title = 'Save to OneDrive',
  extension = '.xlsx',
  busy = false,
  atRoot = false,
  taken = null, // { canOverwrite, onOverwrite, onCopy, onBack }: a file with this name is there
}) => {
  const [fileName, setFileName] = useState(defaultFileName);
  const [selectedFolder, setSelectedFolder] = useState(MY_FILES);
  const [fileNameError, setFileNameError] = useState('');

  // Reset state when modal opens
  useEffect(() => {
    if (isOpen) {
      setFileName(defaultFileName);
      setSelectedFolder(MY_FILES);
      setFileNameError('');
    }
  }, [isOpen, defaultFileName]);


  // Validate filename
  const validateFileName = (name) => {
    if (!name.trim()) {
      return 'File name is required';
    }

    // Check for invalid characters
    const invalidChars = /[<>:"/\\|?*]/;
    if (invalidChars.test(name)) {
      return 'File name contains invalid characters';
    }

    if (!name.toLowerCase().endsWith(extension)) {
      return `File name must end with ${extension}`;
    }

    return '';
  };

  const handleFileNameChange = (e) => {
    const value = e.target.value;
    taken?.onBack();
    setFileName(value);
    setFileNameError(validateFileName(value.trim()));
  };

  const handleFolderSelect = (folder) => {
    taken?.onBack();
    setSelectedFolder(folder);
  };

  const handleSave = () => {
    if (busy || taken) return;
    // Validate filename
    const error = validateFileName(fileName.trim());
    if (error) {
      setFileNameError(error);
      return;
    }

    // Ensure folder is selected
    if (!selectedFolder) {
      showToast('Please select a destination folder', 'warn');
      return;
    }

    onSave({
      fileName: fileName.trim(),
      folder: selectedFolder
    });
  };

  if (!isOpen) return null;

  // Build display path for selected folder
  const getDisplayPath = () => {
    if (!selectedFolder) return 'No folder selected';

    if (selectedFolder.type === 'myDrive') {
      return `OneDrive${selectedFolder.folderPath}`;
    } else if (selectedFolder.type === 'sharepoint') {
      return `SharePoint: ${selectedFolder.siteName} > ${selectedFolder.driveName}${selectedFolder.folderPath ? ' > ' + selectedFolder.folderPath : ''}`;
    }

    return selectedFolder.folderPath || selectedFolder.folderName || 'Selected folder';
  };

  // The app's one dialog shell (src/components/DialogCard.jsx, owner
  // 2026-10-26: every dialog follows the same design).
  return (
    <DialogCard
      title={title}
      onClose={onClose}
      width={560}
      atRoot={atRoot}
      busy={busy}
      zIndex={10000}
      footer={(
        <>
          <button type="button" className="hub-btn dialog-touch-pad" onClick={taken ? taken.onBack : onClose} disabled={busy}>{taken ? 'Back' : 'Cancel'}</button>
          {taken && <button type="button" className="hub-btn dialog-touch-pad" onClick={taken.onOverwrite} disabled={busy || !taken.canOverwrite}>Overwrite</button>}
          {taken
            ? <button type="button" className="hub-btn hub-btn--primary dialog-touch-pad" onClick={taken.onCopy} disabled={busy}>Save a copy</button>
            : <button type="button" className="hub-btn hub-btn--primary dialog-touch-pad" onClick={handleSave} disabled={busy || !selectedFolder || !fileName.trim() || fileNameError}>Save</button>}
        </>
      )}
    >
        {/* File name input */}
        <div style={{ marginBottom: '4px' }}>
          <div style={{
            fontSize: TYPOGRAPHY.fontSize.sm,
            fontWeight: TYPOGRAPHY.fontWeight.medium,
            color: COLORS.text.muted,
            marginBottom: '6px',
            fontFamily: TYPOGRAPHY.fontFamily.default,
          }}>
            File Name
          </div>
          <input
            type="text"
            aria-label="File name"
            aria-invalid={Boolean(fileNameError)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
                event.preventDefault();
                handleSave();
              }
            }}
            value={fileName}
            onChange={handleFileNameChange}
            placeholder="Enter file name..."
            style={{
              width: '100%',
              padding: '10px 12px',
              borderRadius: BORDERS.radius.md,
              border: `1px solid ${fileNameError ? 'var(--danger)' : COLORS.border.default}`,
              background: COLORS.background.dark,
              color: COLORS.text.secondary,
              fontSize: TYPOGRAPHY.fontSize.md,
              fontFamily: TYPOGRAPHY.fontFamily.default,
              outline: 'none',
              boxSizing: 'border-box',
            }}
          />
          {/* Its line is there from the start, so the window never grows. */}
          <div role="alert" style={{
            marginTop: '4px',
            height: '18px',
            lineHeight: '18px',
            fontSize: TYPOGRAPHY.fontSize.sm,
            color: 'var(--danger-text)',
            fontFamily: TYPOGRAPHY.fontFamily.default,
          }}>
            {fileNameError || (taken ? 'A file with this name already exists.' : '')}
          </div>
        </div>

        {/* Folder selection label */}
        <div style={{
          fontSize: TYPOGRAPHY.fontSize.sm,
          fontWeight: TYPOGRAPHY.fontWeight.medium,
          color: COLORS.text.muted,
          marginBottom: '6px',
          fontFamily: TYPOGRAPHY.fontFamily.default,
        }}>
          Select Destination Folder
        </div>

        {/* Folder browser */}
        <div style={{ flex: 1, overflow: 'hidden', marginBottom: '16px' }}>
          <OneDriveFolderBrowser
            graphClient={graphClient}
            onFolderSelect={handleFolderSelect}
            selectedPath={selectedFolder?.folderPath}
          />
        </div>

        {/* Selected path display */}
        <div style={{
          background: COLORS.background.tertiary,
          borderRadius: BORDERS.radius.md,
          padding: '12px',
          marginBottom: '24px',
        }}>
          <div style={{
            fontSize: TYPOGRAPHY.fontSize.sm,
            fontWeight: TYPOGRAPHY.fontWeight.medium,
            color: COLORS.text.muted,
            marginBottom: '4px',
            fontFamily: TYPOGRAPHY.fontFamily.default,
          }}>
            Save Location
          </div>
          <div style={{
            fontSize: TYPOGRAPHY.fontSize.md,
            color: selectedFolder ? COLORS.text.secondary : COLORS.text.muted,
            fontFamily: TYPOGRAPHY.fontFamily.mono,
            whiteSpace: 'nowrap',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
          }}>
            {getDisplayPath()}
          </div>
        </div>
    </DialogCard>
  );
};

export default OneDriveFileSaveModal;
