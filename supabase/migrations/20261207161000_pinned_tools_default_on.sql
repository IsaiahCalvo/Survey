update public.feature_flags
set mode = 'on'
where key = 'pinned-tools' and mode = 'off';
