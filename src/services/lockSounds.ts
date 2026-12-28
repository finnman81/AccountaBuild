import { requireOptionalNativeModule } from 'expo';

/**
 * The sound of the January lock: a tick per mark as the dial winds, then the
 * padlock closing on a bell. Null on builds without the audio module (before
 * iOS build 44), where the haptics carry the moment alone.
 *
 * One recording on one player: hold to the end and the bell simply follows.
 * With a second player for the bell, iOS never played it: pausing the ticks
 * makes expo-audio switch the audio session off 0.1 s later, while the bell is
 * still starting.
 *
 * Don't import expo-audio at the top of a file: it throws at load on those
 * builds, and this code reaches them by OTA.
 */
export type LockSounds = {
  /** Play from this point of the hold, 0 to 1. 1 is the lock closing. */
  play: (from: number) => void;
  hush: () => void;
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
    const player = audio.createAudioPlayer(require('../../assets/sounds/lock.wav'), { keepAudioSessionActive: true });
    const safe = (f: () => void) => { try { f(); } catch { /* a sound is never worth an error */ } };
    let wanted = 0; // a hush or a newer play cancels one still seeking
    return {
      play: (from) => safe(() => {
        const mine = ++wanted;
        const start = () => { if (mine === wanted) safe(() => player.play()); };
        const at = from * WIND_SECONDS;
        // Seek first: a player that has run to its end won't start from there.
        if (Math.abs(player.currentTime - at) < 0.03) start();
        else player.seekTo(at, 0, 0).then(start, start);
      }),
      hush: () => safe(() => { wanted += 1; player.pause(); }),
      release: () => safe(() => { wanted += 1; player.remove(); }),
    };
  } catch {
    return null;
  }
}
