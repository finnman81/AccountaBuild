import { requireOptionalNativeModule } from 'expo';

/**
 * The sound of the January lock: a tick per mark as the dial winds, then the
 * padlock closing on a bell. Null on builds without the audio module (it ships with the
 * next build), where the haptics carry the moment alone.
 *
 * Don't import expo-audio at the top of a file: it throws at load on those
 * builds, and this code reaches them by OTA.
 */
export type LockSounds = {
  /** Play the winding from this point of the hold, 0 to 1. */
  wind: (from: number) => void;
  hush: () => void;
  shut: () => void;
  release: () => void;
};

export const WIND_SECONDS = 1.3;

export function loadLockSounds(): LockSounds | null {
  if (!requireOptionalNativeModule('ExpoAudio')) return null;
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const audio = require('expo-audio') as typeof import('expo-audio');
    // Stays quiet when the phone is on silent, and leaves their music alone.
    void audio.setAudioModeAsync({ playsInSilentMode: false, interruptionMode: 'mixWithOthers' }).catch(() => {});
    const wind = audio.createAudioPlayer(require('../../assets/sounds/lock-wind.wav'));
    const shut = audio.createAudioPlayer(require('../../assets/sounds/lock-shut.wav'));
    const safe = (f: () => void) => { try { f(); } catch { /* a sound is never worth an error */ } };
    return {
      wind: (from) => safe(() => { void wind.seekTo(from * WIND_SECONDS).catch(() => {}); wind.play(); }),
      hush: () => safe(() => wind.pause()),
      shut: () => safe(() => { wind.pause(); void shut.seekTo(0).catch(() => {}); shut.play(); }),
      release: () => safe(() => { wind.remove(); shut.remove(); }),
    };
  } catch {
    return null;
  }
}
