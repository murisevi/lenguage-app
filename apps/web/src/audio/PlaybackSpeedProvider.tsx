import { createContext, useContext, useState, type ReactNode } from 'react';

const STORAGE_KEY = 'klang.audio.playbackRate';

interface PlaybackSpeed {
  rates: readonly number[];
  rate: number;
  selectRate: (rate: number) => void;
}

const PlaybackSpeedContext = createContext<PlaybackSpeed | null>(null);

function readSavedRate(): number {
  try {
    return Number(localStorage.getItem(STORAGE_KEY) ?? 1);
  } catch {
    return 1;
  }
}

export function PlaybackSpeedProvider({ rates, children }: { rates: readonly number[]; children: ReactNode }) {
  const [selectedRate, setSelectedRate] = useState(readSavedRate);
  const rate = rates.includes(selectedRate) ? selectedRate : 1;

  function selectRate(next: number) {
    setSelectedRate(next);
    try {
      localStorage.setItem(STORAGE_KEY, String(next));
    } catch {
      // The selected rate still applies for this visit if storage is unavailable.
    }
  }

  return (
    <PlaybackSpeedContext.Provider value={{ rate, rates, selectRate }}>
      {children}
    </PlaybackSpeedContext.Provider>
  );
}

export function usePlaybackSpeed() {
  const settings = useContext(PlaybackSpeedContext);
  if (!settings) throw new Error('usePlaybackSpeed requires PlaybackSpeedProvider');
  return settings;
}
