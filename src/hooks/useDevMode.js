import { useLocalStorageState } from './useStorageState';

const DEV_MODE_STORAGE_KEY = 'mlb-dev-mode';

export function useDevMode() {
  const [devMode, setDevMode] = useLocalStorageState(DEV_MODE_STORAGE_KEY, false);
  return {
    devMode: Boolean(devMode),
    setDevMode,
  };
}
