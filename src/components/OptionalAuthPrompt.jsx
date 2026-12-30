import { useState, useEffect, useRef } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { AuthModal } from './AuthModal';
import { signInEndedReason } from '../utils/signOutAsked.js';
import { visitorFileToReopen } from '../tabs/visitorDocument.js';

/**
 * OptionalAuthPrompt Component
 *
 * This component handles the "optional login flow" where users see a
 * dismissible prompt to sign in when they first open the app.
 *
 * Features:
 * - Shows auth modal immediately on first visit
 * - User can dismiss and continue without account
 * - Only remembers dismissal if user is authenticated
 * - For non-authenticated users, always prompts on app load
 * - Can be triggered manually via showAuthModal prop
 *
 * Usage:
 * <OptionalAuthPrompt showAuthModal={showAuthModal} onAuthModalChange={setShowAuthModal} />
 */
// The website's "Start free" buttons link to /?signup=1 ("Log in" keeps
// /?signin=1), so a new person lands on Create account, not Welcome back.
export function startsInSignUp() {
  try {
    return new URLSearchParams(window.location.search).get('signup') === '1';
  } catch {
    return false;
  }
}

export const OptionalAuthPrompt = ({ showAuthModal, onAuthModalChange }) => {
  const { isAuthenticated, loading } = useAuth();
  const [authPromptDismissed, setAuthPromptDismissed] = useState(false);

  // Clear dismissal flag for non-authenticated users on app load
  // Only authenticated users should have their dismissal remembered
  useEffect(() => {
    if (!loading) {
      if (!isAuthenticated) {
        // Clear dismissal flag for non-authenticated users (so modal shows on each new session)
        localStorage.removeItem('authPromptDismissed');
        // Reset to false so modal can be shown for this new session
        setAuthPromptDismissed(false);
      } else {
        // Only check for dismissal if user is authenticated
        const dismissed = localStorage.getItem('authPromptDismissed');
        if (dismissed === 'true') {
          setAuthPromptDismissed(true);
        }
      }
    }
  }, [loading, isAuthenticated]);

  // Show auth prompt on first visit (if not dismissed and not logged in)
  useEffect(() => {
    if (!loading && !isAuthenticated && !authPromptDismissed && !showAuthModal) {
      // Show modal immediately for non-authenticated users
      onAuthModalChange?.(true);
    }
  }, [loading, isAuthenticated, authPromptDismissed, showAuthModal, onAuthModalChange]);

  const handleDismiss = () => {
    // For non-authenticated users: dismiss for current session only (don't persist)
    // For authenticated users: persist dismissal to localStorage
    if (isAuthenticated) {
      localStorage.setItem('authPromptDismissed', 'true');
    }
    // Set dismissed to true so modal doesn't show again this session
    // (but will show again on next session/reload for non-authenticated users)
    setAuthPromptDismissed(true);
    onAuthModalChange?.(false);
  };

  const handleClose = () => {
    // Same behavior as dismiss - close modal and mark as dismissed for this session
    if (isAuthenticated) {
      localStorage.setItem('authPromptDismissed', 'true');
    }
    setAuthPromptDismissed(true);
    onAuthModalChange?.(false);
  };

  return (
    <AuthModal
      isOpen={showAuthModal}
      initialMode={startsInSignUp() ? 'signup' : 'login'}
      onClose={handleClose}
      onDismiss={!isAuthenticated ? handleDismiss : null}
    />
  );
};

/**
 * Hook version for easier integration
 *
 * Usage:
 * const { showAuthModal, setShowAuthModal } = useOptionalAuth();
 *
 * Then render: <AuthModal isOpen={showAuthModal} onClose={() => setShowAuthModal(false)} />
 */
export function hasExplicitAuthParam(search = globalThis.location?.search || '') {
  try {
    const params = new URLSearchParams(search);
    return params.get('signin') === '1' || params.get('signup') === '1';
  } catch {
    return false;
  }
}

function clearExplicitAuthParams() {
  try {
    const loc = globalThis.location;
    if (!loc?.search || typeof globalThis.history?.replaceState !== 'function') return;
    const url = new URL(loc.href);
    if (!url.searchParams.has('signin') && !url.searchParams.has('signup')) return;
    url.searchParams.delete('signin');
    url.searchParams.delete('signup');
    globalThis.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`);
  } catch { /* non-browser or restricted history */ }
}

// "Continue without an account", kept for this tab only (sessionStorage). In
// the phone apps also over a file the phone closed a moment ago
// (tabs/visitorDocument.js): that is the same visit.
const VISITOR_KEY = 'survey.visitorNoAccount.v1';
export function visitorChoseNoAccount() {
  try {
    if (hasExplicitAuthParam()) {
      globalThis.sessionStorage?.removeItem(VISITOR_KEY);
      return false;
    }
    if (globalThis.sessionStorage?.getItem(VISITOR_KEY) === '1') return true;
    if (!visitorFileToReopen()) return false;
    globalThis.sessionStorage?.setItem(VISITOR_KEY, '1');
    return true;
  } catch {
    return false;
  }
}
// Also set on the way to the Kal Voe sign-in page: Back, or "Continue without
// an account" there, returns to Home and not to the sign-in page again.
export function rememberVisitorChoice() {
  clearExplicitAuthParams();
  try { globalThis.sessionStorage?.setItem(VISITOR_KEY, '1'); } catch { /* private window */ }
}

export const useOptionalAuth = ({ documentOpen = false } = {}) => {
  const { isAuthenticated, loading, restoringStoredSession } = useAuth();
  const [showAuthModal, setShowAuthModal] = useState(false);
  // A sign-in that ends while a document is open (Sign out itself reloads the
  // page). The notice over the page says so and signs in right there; this
  // card came up over it, on top of the mark being drawn. It waits for Home.
  const [endedInDocument, setEndedInDocument] = useState(false);
  const [wasSignedIn, setWasSignedIn] = useState(false);
  // A saved sign-in still being checked at start is not one yet.
  const signedIn = isAuthenticated && !restoringStoredSession;
  if (wasSignedIn !== signedIn) {
    setWasSignedIn(signedIn);
    setEndedInDocument(!isAuthenticated && documentOpen);
  } else if (endedInDocument && !documentOpen) setEndedInDocument(false);
  const [authPromptDismissed, setAuthPromptDismissed] = useState(visitorChoseNoAccount);
  // The card covers the notice in an open document, so it says itself why it came.
  const wasSignedInRef = useRef(false);
  const [signInReason, setSignInReason] = useState('');
  useEffect(() => {
    if (loading) return;
    setSignInReason(signInEndedReason({ wasSignedIn: wasSignedInRef.current, isAuthenticated }));
    wasSignedInRef.current = isAuthenticated;
  }, [loading, isAuthenticated]);

  // Clear dismissal flag for non-authenticated users on app load
  // Only authenticated users should have their dismissal remembered
  useEffect(() => {
    if (!loading) {
      if (!isAuthenticated) {
        // Clear dismissal flag for non-authenticated users (so modal shows on each new session)
        localStorage.removeItem('authPromptDismissed');
        // A visitor who chose "Continue without an account" is not asked again
        // in the same tab: a refresh while marking up a file on this device
        // put the sign-in card back over their work. A new tab or visit asks.
        setAuthPromptDismissed(visitorChoseNoAccount());
      } else {
        // Only check for dismissal if user is authenticated
        const dismissed = localStorage.getItem('authPromptDismissed');
        if (dismissed === 'true') {
          setAuthPromptDismissed(true);
        }
        // Signed in: a later sign-out in this tab asks again.
        try { sessionStorage.removeItem(VISITOR_KEY); } catch { /* private window */ }
      }
    }
  }, [loading, isAuthenticated]);

  useEffect(() => {
    if (!loading && !isAuthenticated && !authPromptDismissed && !endedInDocument && !showAuthModal && !visitorChoseNoAccount()) {
      // Skip auth modal in dev test mode (eliminated from production builds)
      if (import.meta.env.DEV && window.__devTestPdf) return;
      // Show modal immediately for non-authenticated users
      setShowAuthModal(true);
    }
  }, [loading, isAuthenticated, authPromptDismissed, showAuthModal, endedInDocument]);

  // 2026-10-07 (phone loading): once someone is signed in, the sign-in sheet
  // has nothing left to do. A saved sign-in that only got through after the
  // network came back (or a sign-in finished in another window) used to leave
  // the sheet open over the signed-in home until it was tapped shut.
  useEffect(() => {
    if (isAuthenticated && showAuthModal) setShowAuthModal(false);
  }, [isAuthenticated, showAuthModal]);

  const handleDismiss = () => {
    // For non-authenticated users: dismiss for current session only (don't persist)
    // For authenticated users: persist dismissal to localStorage
    if (isAuthenticated) {
      localStorage.setItem('authPromptDismissed', 'true');
    } else {
      rememberVisitorChoice();
    }
    // Set dismissed to true so modal doesn't show again in this tab
    // (a new tab or visit asks again for non-authenticated users)
    setAuthPromptDismissed(true);
    setShowAuthModal(false);
    setSignInReason('');
  };

  return {
    showAuthModal,
    signInReason,
    setShowAuthModal,
    handleDismiss,
    authPromptDismissed,
  };
};
