import { openJobFile as openSharedJobFile } from '../../supabase/functions/_shared/suite/jobPackage.js';

export * from '../../supabase/functions/_shared/suite/jobPackage.js';

export function openJobFile(input) {
  return openSharedJobFile(input, () => import('jszip'));
}
