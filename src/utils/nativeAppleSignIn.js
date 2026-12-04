import { Capacitor, registerPlugin } from '@capacitor/core';

const appleSignIn = registerPlugin('AppleSignIn');

// An enabled web build must be paired with AppAppleSignIn.entitlements.
export const isNativeAppleSignInAvailable = () => (
  import.meta.env.VITE_APPLE_SIGN_IN_ENABLED === 'true'
  && Capacitor.getPlatform() === 'ios'
  && Capacitor.isPluginAvailable('AppleSignIn')
);

export const requestNativeAppleCredential = () => appleSignIn.signIn();
