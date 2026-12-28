import Constants from 'expo-constants';

/**
 * The build installed on the phone. Constants.nativeBuildVersion is null on
 * SDK 54; expo-application has it, and ships in build 41+ (older builds: null).
 * The server reads this to decide who can take a silent sync push.
 */
export function nativeBuildVersion(): string | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const v = require('expo-application').nativeBuildVersion;
    if (v) return String(v);
  } catch {
    /* module not in this build */
  }
  return (Constants as any).nativeBuildVersion ?? null;
}
