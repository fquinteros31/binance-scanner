import React, { useState } from 'react';
import {
  Bell,
  Volume2,
  VolumeX,
  Radio,
  Sliders,
  History,
  Sparkles,
  ExternalLink,
  ShieldCheck,
} from 'lucide-react';
import { SoundConfig, NotificationConfig, AlertTrigger, ScannerModule } from '../types';
import { playAlertSound } from '../utils/audio';
import { sendPushNotification } from '../utils/notifications';

interface HeaderProps {
  wsConnected: boolean;
  totalPairsCount: number;
  matchingDipsCount: number;
  matchingPumpsCount?: number;
  activeModule?: ScannerModule;
  setActiveModule?: (m: ScannerModule) => void;
  soundConfig: SoundConfig;
  setSoundConfig: React.Dispatch<React.SetStateAction<SoundConfig>>;
  notificationConfig: NotificationConfig;
  setNotificationConfig: React.Dispatch<React.SetStateAction<NotificationConfig>>;
  alertsHistory: AlertTrigger[];
  onOpenSettings: () => void;
  onOpenHistory: () => void;
  onOpenOrderHelper: () => void;
  lastUpdateTime: number | null;
}

export const Header: React.FC<HeaderProps> = ({
  wsConnected,
  totalPairsCount,
  matchingDipsCount,
  matchingPumpsCount = 0,
  activeModule = 'dips',
  setActiveModule,
  soundConfig,
  setSoundConfig,
  notificationConfig,
  setNotificationConfig,
  alertsHistory,
  onOpenSettings,
  onOpenHistory,
  onOpenOrderHelper,
  lastUpdateTime,
}) => {
  const [isTestingSound, setIsTestingSound] = useState(false);

  const toggleDipAlarm = () => {
    setSoundConfig((prev) => {
      const nextDip = prev.dipAlarmEnabled === false ? true : false;
      return {
        ...prev,
        dipAlarmEnabled: nextDip,
        enabled: nextDip || prev.pumpAlarmEnabled !== false,
      };
    });
    if (soundConfig.dipAlarmEnabled === false) {
      playAlertSound('siren', soundConfig.volume);
    }
  };

  const togglePumpAlarm = () => {
    setSoundConfig((prev) => {
      const nextPump = prev.pumpAlarmEnabled === false ? true : false;
      return {
        ...prev,
        pumpAlarmEnabled: nextPump,
        enabled: prev.dipAlarmEnabled !== false || nextPump,
      };
    });
    if (soundConfig.pumpAlarmEnabled === false) {
      playAlertSound('chime', soundConfig.volume);
    }
  };

  const handleTestAlarm = () => {
    setIsTestingSound(true);
    playAlertSound(soundConfig.tone, soundConfig.volume);
    
    // Also trigger test push if enabled
    if (notificationConfig.browserPushEnabled) {
      sendPushNotification('🚨 Prueba de Alarma - Binance Dual Scanner', {
        body: 'El sistema de alertas sonoras y notificaciones push para Caídas y Subidas está 100% operativo.',
      });
    }

    setTimeout(() => setIsTestingSound(false), 800);
  };

  return (
    <header className="sticky top-0 z-30 border-b border-slate-800 bg-slate-950/90 backdrop-blur-md px-4 lg:px-8 py-3.5 transition-all">
      <div className="w-full mx-auto flex flex-col md:flex-row items-center justify-between gap-4">
        {/* Brand & Connection Status */}
        <div className="flex items-center gap-3.5 w-full md:w-auto justify-between md:justify-start">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-tr from-amber-500 to-amber-400 flex items-center justify-center shadow-lg shadow-amber-500/20 ring-1 ring-amber-400/40">
              <svg className="w-6 h-6 text-slate-950 font-bold" viewBox="0 0 24 24" fill="currentColor">
                <path d="M12 2L4 6v6c0 5.55 3.84 10.74 8 12 4.16-1.26 8-6.45 8-12V6l-8-4zm0 4.2a2.3 2.3 0 110 4.6 2.3 2.3 0 010-4.6zm3.5 10.8h-7v-1.2c0-1.6 2.3-2.5 3.5-2.5s3.5.9 3.5 2.5v1.2z" />
              </svg>
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-lg font-bold text-white tracking-tight flex items-center gap-2 font-mono">
                  BINANCE <span className="text-amber-400 font-sans font-semibold text-sm px-2 py-0.5 rounded-full bg-amber-400/10 border border-amber-400/20">DIP SCANNER</span>
                </h1>
              </div>
              <p className="text-xs text-slate-400 flex items-center gap-2">
                <span className="flex h-2 w-2 relative">
                  <span className={`animate-ping absolute inline-flex h-full w-full rounded-full opacity-75 ${wsConnected ? 'bg-emerald-400' : 'bg-amber-400'}`} />
                  <span className={`relative inline-flex rounded-full h-2 w-2 ${wsConnected ? 'bg-emerald-500' : 'bg-amber-500'}`} />
                </span>
                <span className="font-medium">{wsConnected ? 'Binance WebSocket en Vivo' : 'Conectando WebSocket...'}</span>
                <span className="text-slate-600">•</span>
                <span>{totalPairsCount > 0 ? `${totalPairsCount} pares monitoreados` : 'Escaneando mercado...'}</span>
              </p>
            </div>
          </div>

          {/* Mobile module switcher buttons */}
          <div className="flex md:hidden items-center gap-1.5">
            <button
              onClick={() => setActiveModule?.('dips')}
              className={`px-2 py-1 rounded-lg text-[11px] font-bold font-mono border transition ${
                activeModule === 'dips'
                  ? 'bg-rose-500/20 text-rose-300 border-rose-500/40'
                  : 'bg-slate-900 text-slate-500 border-slate-800'
              }`}
            >
              🚨 {matchingDipsCount} Caídas
            </button>
            <button
              onClick={() => setActiveModule?.('pumps')}
              className={`px-2 py-1 rounded-lg text-[11px] font-bold font-mono border transition ${
                activeModule === 'pumps'
                  ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                  : 'bg-slate-900 text-slate-500 border-slate-800'
              }`}
            >
              🚀 {matchingPumpsCount} Subidas
            </button>
          </div>
        </div>

        {/* Action Controls & Alert Status Bar */}
        <div className="flex items-center flex-wrap gap-2.5 w-full md:w-auto justify-end">
          {/* Active Counters / Quick Module Jumpers (Desktop) */}
          <div className="hidden lg:flex items-center gap-2">
            <button
              onClick={() => setActiveModule?.('dips')}
              className={`flex items-center gap-2 rounded-lg px-2.5 py-1.5 border transition cursor-pointer ${
                activeModule === 'dips'
                  ? 'bg-rose-950/40 border-rose-500/50 shadow-sm ring-1 ring-rose-500/30'
                  : 'bg-slate-900/90 border-slate-800 hover:border-slate-700 opacity-80 hover:opacity-100'
              }`}
              title="Ir al Módulo Principal de Caídas (Activa la tabla de caídas y pausa la de subidas)"
            >
              <div className="flex flex-col text-left">
                <div className="flex items-center gap-1">
                  <span className="text-[9px] text-slate-400 uppercase tracking-wider font-semibold">Módulo Caídas</span>
                  {activeModule === 'dips' ? (
                    <span className="text-[8px] px-1 rounded bg-rose-500/30 text-rose-300 font-bold">ACTIVO</span>
                  ) : (
                    <span className="text-[8px] px-1 rounded bg-slate-800 text-slate-500 font-medium">PAUSA</span>
                  )}
                </div>
                <span className={`text-xs font-bold font-mono ${matchingDipsCount > 0 ? 'text-rose-400' : 'text-slate-500'}`}>
                  {matchingDipsCount} oportunidades
                </span>
              </div>
              <div className={`w-2 h-2 rounded-full ${matchingDipsCount > 0 && activeModule === 'dips' ? 'bg-rose-500 animate-ping' : 'bg-slate-700'}`} />
            </button>

            <button
              onClick={() => setActiveModule?.('pumps')}
              className={`flex items-center gap-2 rounded-lg px-2.5 py-1.5 border transition cursor-pointer ${
                activeModule === 'pumps'
                  ? 'bg-emerald-950/40 border-emerald-500/50 shadow-sm ring-1 ring-emerald-500/30'
                  : 'bg-slate-900/90 border-slate-800 hover:border-slate-700 opacity-80 hover:opacity-100'
              }`}
              title="Ir al Módulo de Subidas (Activa la tabla de subidas y pausa la de caídas)"
            >
              <div className="flex flex-col text-left">
                <div className="flex items-center gap-1">
                  <span className="text-[9px] text-slate-400 uppercase tracking-wider font-semibold">Módulo Subidas</span>
                  {activeModule === 'pumps' ? (
                    <span className="text-[8px] px-1 rounded bg-emerald-500/30 text-emerald-300 font-bold">ACTIVO</span>
                  ) : (
                    <span className="text-[8px] px-1 rounded bg-slate-800 text-slate-500 font-medium">PAUSA</span>
                  )}
                </div>
                <span className={`text-xs font-bold font-mono ${matchingPumpsCount > 0 ? 'text-emerald-400' : 'text-slate-500'}`}>
                  {matchingPumpsCount} oportunidades
                </span>
              </div>
              <div className={`w-2 h-2 rounded-full ${matchingPumpsCount > 0 && activeModule === 'pumps' ? 'bg-emerald-500 animate-ping' : 'bg-slate-700'}`} />
            </button>
          </div>

          {/* Test Sound Alarm Button */}
          <button
            id="btn-test-alarm"
            onClick={handleTestAlarm}
            disabled={isTestingSound}
            title="Probar sonido de alarma ahora"
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-amber-500/10 hover:bg-amber-500/20 text-amber-300 border border-amber-500/30 text-xs font-medium transition cursor-pointer active:scale-95"
          >
            <Sparkles className={`w-3.5 h-3.5 ${isTestingSound ? 'animate-spin text-amber-400' : ''}`} />
            <span>{isTestingSound ? 'Sonando...' : 'Probar'}</span>
          </button>

          {/* Dual Alarm Toggles: Caída & Subida */}
          <div className="flex items-center gap-1.5 bg-slate-950 border border-slate-800 rounded-lg p-0.5">
            {/* Caída Alarm Toggle */}
            <button
              id="btn-toggle-dip-alarm"
              onClick={toggleDipAlarm}
              className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium transition cursor-pointer ${
                soundConfig.dipAlarmEnabled !== false
                  ? 'bg-rose-500/20 text-rose-300 border border-rose-500/40 shadow-sm'
                  : 'text-slate-500 hover:text-slate-400'
              }`}
              title={soundConfig.dipAlarmEnabled !== false ? 'Alarma de Caídas ACTIVA (Clic para silenciar)' : 'Alarma de Caídas SILENCIADA (Clic para activar)'}
            >
              {soundConfig.dipAlarmEnabled !== false ? (
                <>
                  <Volume2 className="w-3.5 h-3.5 text-rose-400 animate-pulse" />
                  <span>Caídas ON</span>
                </>
              ) : (
                <>
                  <VolumeX className="w-3.5 h-3.5 text-slate-500" />
                  <span>Caídas OFF</span>
                </>
              )}
            </button>

            {/* Subida Alarm Toggle */}
            <button
              id="btn-toggle-pump-alarm"
              onClick={togglePumpAlarm}
              className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium transition cursor-pointer ${
                soundConfig.pumpAlarmEnabled !== false
                  ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 shadow-sm'
                  : 'text-slate-500 hover:text-slate-400'
              }`}
              title={soundConfig.pumpAlarmEnabled !== false ? 'Alarma de Subidas ACTIVA (Clic para silenciar)' : 'Alarma de Subidas SILENCIADA (Clic para activar)'}
            >
              {soundConfig.pumpAlarmEnabled !== false ? (
                <>
                  <Volume2 className="w-3.5 h-3.5 text-emerald-400 animate-pulse" />
                  <span>Subidas ON</span>
                </>
              ) : (
                <>
                  <VolumeX className="w-3.5 h-3.5 text-slate-500" />
                  <span>Subidas OFF</span>
                </>
              )}
            </button>
          </div>

          {/* History Drawer Trigger */}
          <button
            id="btn-open-history"
            onClick={onOpenHistory}
            className="relative flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 border border-slate-800 text-slate-300 hover:bg-slate-800 hover:text-white text-xs font-medium transition cursor-pointer"
            title="Historial de alarmas registradas"
          >
            <History className="w-3.5 h-3.5 text-slate-400" />
            <span className="hidden sm:inline">Historial</span>
            {alertsHistory.length > 0 && (
              <span className="w-5 h-5 rounded-full bg-rose-500 text-[10px] font-bold text-white flex items-center justify-center">
                {alertsHistory.length > 99 ? '99+' : alertsHistory.length}
              </span>
            )}
          </button>

          {/* Order Helper / Binance Terminal Launcher */}
          <button
            id="btn-order-helper"
            onClick={onOpenOrderHelper}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-500/15 hover:bg-indigo-500/25 text-indigo-300 border border-indigo-500/30 text-xs font-medium transition cursor-pointer"
            title="Calculadora y ejecución de órdenes Binance"
          >
            <ShieldCheck className="w-3.5 h-3.5 text-indigo-400" />
            <span className="hidden sm:inline">Ejecutor de Órdenes</span>
          </button>

          {/* Settings Modal Button */}
          <button
            id="btn-open-settings"
            onClick={onOpenSettings}
            className="p-1.5 rounded-lg bg-slate-900 border border-slate-800 text-slate-300 hover:bg-slate-800 hover:text-white transition cursor-pointer"
            title="Configuración avanzada de filtros y notificaciones"
          >
            <Sliders className="w-4 h-4" />
          </button>
        </div>
      </div>
    </header>
  );
};
