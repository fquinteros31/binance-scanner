import type { Dispatch, SetStateAction } from 'react';
import type { AlertTrigger, NotificationConfig, ProcessedCoin, ScannerModule, SoundConfig } from '../types';
import type { SelectionExplanation } from '../utils/moduleSelection';
import { CoinDetailModal } from './CoinDetailModal';
import { AlertSettingsModal } from './AlertSettingsModal';
import { AlertHistoryDrawer } from './AlertHistoryDrawer';
import { OrderSimulatorModal, type SimulatorSnapshot } from './OrderSimulatorModal';

export type AppDialogsProps = {
  activeModule: ScannerModule;
  timeframes: import('../types').BottomTimeframe[];
  selectedCoin: ProcessedCoin | null;
  selectedWhy: SelectionExplanation | null;
  onSimulate: (snapshot: { symbol: string; price: number; at: number }) => void;
  onCloseDetail: () => void;
  settingsOpen: boolean;
  onCloseSettings: () => void;
  sound: SoundConfig;
  setSound: Dispatch<SetStateAction<SoundConfig>>;
  coordinationAvailable: boolean;
  notifications: NotificationConfig;
  setNotifications: Dispatch<SetStateAction<NotificationConfig>>;
  historyOpen: boolean;
  onCloseHistory: () => void;
  alerts: AlertTrigger[];
  currentCoins: ProcessedCoin[];
  onClearHistory: () => void;
  onSelectCoin: (coin: ProcessedCoin) => void;
  plannerOpen: boolean;
  onClosePlanner: () => void;
  simulatorSnapshot: SimulatorSnapshot | null;
  simulatorLiveQuote: { price: number; at: number } | null;
};

export function AppDialogs({
  activeModule, timeframes, selectedCoin, selectedWhy, onSimulate, onCloseDetail,
  settingsOpen, onCloseSettings, sound, setSound, coordinationAvailable, notifications, setNotifications,
  historyOpen, onCloseHistory, alerts, currentCoins, onClearHistory, onSelectCoin,
  plannerOpen, onClosePlanner, simulatorSnapshot, simulatorLiveQuote,
}: AppDialogsProps) {
  return <>
    <CoinDetailModal module={activeModule} timeframes={timeframes} coin={selectedCoin} explanation={selectedWhy} onSimulate={onSimulate} onClose={onCloseDetail} />
    <AlertSettingsModal isOpen={settingsOpen} onClose={onCloseSettings} soundConfig={sound} setSoundConfig={setSound} coordinationAvailable={coordinationAvailable} notificationConfig={notifications} setNotificationConfig={setNotifications} />
    <AlertHistoryDrawer isOpen={historyOpen} onClose={onCloseHistory} alerts={alerts} currentCoins={currentCoins} onClearHistory={onClearHistory} onSelectCoin={onSelectCoin} />
    <OrderSimulatorModal isOpen={plannerOpen} onClose={onClosePlanner} snapshot={simulatorSnapshot} currentQuote={simulatorLiveQuote} />
  </>;
}
