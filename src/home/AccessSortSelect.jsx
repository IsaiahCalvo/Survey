/* Sort by (Role / Name / Activity) in the share dialog, Nightly flag
   share-extras. The app drop-down on every screen: the dialog's other picks
   (a guest link's role and end date) are the same grey field on a phone. */
import ValueSelect from '../components/ValueSelect.jsx';
import { ACCESS_SORTS } from './accessRows.js';

const OPTIONS = ACCESS_SORTS.map((o) => ({ value: o.key, label: o.label }));

export default function AccessSortSelect({ value, onChange }) {
  return (
    <span data-testid="access-sort">
      <ValueSelect label="Sort people by" value={value} onChange={onChange} options={OPTIONS} size="sm" width="104px" />
    </span>
  );
}
