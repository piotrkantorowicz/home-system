import { useEffect } from 'react';
import { useAuth } from 'react-oidc-context';

import { startPreferenceSync } from '../preferences/preferenceSync';

import { PreferencesNotice } from './PreferencesNotice';

/** Mounted once, inside the signed-in part of the app. */
export function PreferencesSync() {
  const subject = useAuth().user?.profile.sub;

  useEffect(() => {
    if (!subject) return;
    return startPreferenceSync(subject);
  }, [subject]);

  return <PreferencesNotice />;
}
