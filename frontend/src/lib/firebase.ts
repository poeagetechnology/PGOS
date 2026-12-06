import { FirebaseApp, getApps, initializeApp } from 'firebase/app';
import { Analytics, getAnalytics, isSupported, logEvent } from 'firebase/analytics';

const env = import.meta.env;

const config = {
  apiKey: env.VITE_FIREBASE_API_KEY,
  authDomain: env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: env.VITE_FIREBASE_APP_ID,
  measurementId: env.VITE_FIREBASE_MEASUREMENT_ID,
};

export const firebaseEnabled = env.MODE !== 'test' && Boolean(config.apiKey && config.projectId && config.appId);

let app: FirebaseApp | null = null;
let analyticsPromise: Promise<Analytics | null> | null = null;

export function getFirebaseApp(): FirebaseApp | null {
  if (!firebaseEnabled) return null;
  app ??= getApps()[0] ?? initializeApp(config);
  return app;
}

function analytics(): Promise<Analytics | null> {
  const fb = getFirebaseApp();
  if (!fb || !config.measurementId) return Promise.resolve(null);
  // isSupported is false in browsers that block the required storage or APIs.
  analyticsPromise ??= isSupported().then((ok) => (ok ? getAnalytics(fb) : null)).catch(() => null);
  return analyticsPromise;
}

/** Strip record ids and enquiry keys so analytics never receives identifiers or personal data. */
export const anonymizePath = (path: string) =>
  path.replace(/\/enquiry\/[^/?#]+/, '/enquiry/:key').replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, ':id');

export async function trackPageView(path: string) {
  const a = await analytics();
  if (a) logEvent(a, 'page_view', { page_path: anonymizePath(path) });
}

export async function trackEvent(name: string, params?: Record<string, string | number | boolean>) {
  const a = await analytics();
  if (a) logEvent(a, name, params);
}
