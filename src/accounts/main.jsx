// Entry of accounts.kalvoe.com, the one Kal Voe sign-in page (KAL-1057).
import '../leaveOutRefusedStores.js';
import '../keepTranslatedPageWhole.js';
import { createRoot } from 'react-dom/client';
import ErrorBoundary from '../components/ErrorBoundary';
import { AuthProvider } from '../contexts/AuthContext';
import { installFocusRingSource } from '../utils/focusRingSource.js';
import { markCompanySignInRequired } from '../utils/companySignIn.js';
import '../styles/tokens.css';
import '../styles/motion.css';
import '../styles/states.css';
import './accounts.css';
import AccountsApp from './AccountsApp.jsx';
import ProviderReturn from './ProviderReturn.jsx';
import PasskeyPage from './PasskeyPage.jsx';
import { readAccountsRequest } from './accountsRequest.js';
import { isProviderReturn } from './providerSignIn.js';

installFocusRingSource(window);

const request = readAccountsRequest(window.location);
// The app signed this person out because their company asks for its own
// sign-in: the form opens on that, with the reason.
if (request.company) markCompanySignInRequired(request.company);

function Page() {
  if (isProviderReturn(window.location)) return <ProviderReturn />;
  if (request.page === 'passkey') return <PasskeyPage />;
  return <AuthProvider><AccountsApp request={request} /></AuthProvider>;
}

createRoot(document.getElementById('root')).render(
  <ErrorBoundary>
    <Page />
  </ErrorBoundary>,
);
