// How a preset stamp is told apart. In its own file, so asking does not bring
// the stamps' drawing code into the first download.
export const STAMP_PRESET_ID_PREFIX = 'stamp-preset:';
export const isStampPresetItem = (item) => typeof item?.id === 'string' && item.id.startsWith(STAMP_PRESET_ID_PREFIX);
