-- KAL-868: turn Wave 2 and 2b on for everyone.
-- The same flags move from beta to rollout in src/featureFlags.js.
update public.feature_flags
   set mode = 'on'
 where key in (
   'share-export-one', 'lazy-accepted-shadow', 'open-visible-first',
   'apply-to-pages', 'measure-draw-readout', 'markup-group-by', 'flip-marks',
   'tool-groups-five', 'image-camera', 'copy-format', 'survey-mode-tools',
   'grid-settings', 'page-direction-all', 'mark-note'
 );
