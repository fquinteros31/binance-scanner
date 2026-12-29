import React, { useState } from 'react';
import {
  X,
  Bell,
  Volume2,
  VolumeX,
  Sparkles,
  Smartphone,
  CheckCircle,
  Sliders,
  Radio,
  Vibrate,
  Shield,
} from 'lucide-react';
import { SoundConfig, NotificationConfig, SoundTone, ScannerModule } from '../types';
import { ALARM_PROPERTY, alarmEnabled } from '../utils/alarmSettings';
import { unusualCapabilities } from '../utils/unusual';
import { playAlertSound } from '../utils/audio';
import { requestNotificationPermission, sendPushNotification } from '../utils/notifications';

interface AlertSettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  soundConfig: SoundConfig;
  setSoundConfig: React.Dispatch<React.SetStateAction<SoundConfig>>;
  notificationConfig: NotificationConfig;
  setNotificationConfig: React.Dispatch<React.SetStateAction<NotificationConfig>>;
}

export const AlertSettingsModal: React.FC<AlertSettingsModalProps> = ({
  isOpen,
  onClose,
  soundConfig,
  setSoundConfig,
  notificationConfig,
  setNotificationConfig,
}) => {
  const [permissionStatus, setPermissionStatus] = useState<string>(
    typeof window !== 'undefined' && 'Notification' in window ? Notification.permission : 'unsupported'
  );
  const [testSent, setTestSent] = useState(false);

  if (!isOpen) return null;

  const handleRequestPush = async () => {
    const result = await requestNotificationPermission();
    setPermissionStatus(result);
    if (result === 'granted') {
      setNotificationConfig((prev) => ({ ...prev, browserPushEnabled: true }));
      sendPushNotification('🎉 Notificaciones Activadas - Binance Scanner', {
        body: 'Recibirás los avisos habilitados de confirmación técnica, movimiento rápido e inusual del módulo activo.',
      });
    }
  };

  const handleSendTestPush = () => {
    setTestSent(true);
    playAlertSound(soundConfig.tone, soundConfig.volume);
    sendPushNotification('Prueba de notificación · Binance Scanner', {
      body: 'Este es un aviso de prueba, no una señal de mercado.',
    });
    setTimeout(() => setTestSent(false), 2000);
  };
  const goToMonitor = (id: string) => {
    onClose();
    window.dispatchEvent(new Event('open-monitors'));
    setTimeout(() => {
      const target = document.getElementById(id);
      if (!target) return;
      target.scrollIntoView({ block: 'center', behavior: 'smooth' });
      target.focus({ preventScroll: true });
    }, 120);
  };

  const toneOptions: { id: SoundTone; label: string; desc: string }[] = [
    { id: 'siren', label: '🚨 Sirena de Emergencia', desc: 'Sonido potente y alternado para movimiento rápido' },
    { id: 'radar', label: '📡 Radar Sweep', desc: 'Barrido ultrasónico futurista de alta frecuencia' },
    { id: 'sonar', label: '🌊 Sonar Ping', desc: 'Ping profundo estilo submarino de alta claridad' },
    { id: 'chime', label: '🔔 Campana de Trading', desc: 'Melodía suave y armónica de confirmación' },
    { id: 'pulse', label: '⚡ Pulso Tech', desc: 'Doble chasquido digital instantáneo' },
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-md overflow-y-auto">
      <div className="relative w-full max-w-2xl bg-slate-900 border border-slate-800 rounded-3xl shadow-2xl overflow-hidden flex flex-col my-auto max-h-[92vh]">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-800 bg-slate-950/80">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-center text-amber-400">
              <Sliders className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-white">
                Configuración de Alarmas &amp; Notificaciones Push
              </h3>
              <p className="text-xs text-slate-400">
                Personaliza cómo y cuándo recibir alertas instantáneas en tu dispositivo.
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-white transition cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content */}
        <div className="p-6 space-y-6 overflow-y-auto">
          {/* SECTION 1: SOUND ALARM SETTINGS */}
          <div className="bg-slate-950/80 rounded-2xl border border-slate-800 p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Volume2 className="w-4 h-4 text-amber-400" />
                <h4 className="text-sm font-bold text-white">Alarmas Sonoras Automáticas</h4>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {([
                  ['dips', 'CAÍDAS', 'bg-rose-500/20 text-rose-300 border-rose-500/40'],
                  ['pumps', 'SUBIDAS', 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'],
                  ['bottoms', 'MÍNIMOS', 'bg-sky-500/20 text-sky-300 border-sky-500/40'],
                  ['opportunities', 'OPORTUNIDADES', 'bg-violet-500/20 text-violet-300 border-violet-500/40'],
                  ['pace', 'RITMOS', 'bg-orange-500/20 text-orange-300 border-orange-500/40'],
                ] as [ScannerModule, string, string][]).map(([module, label, activeClass]) => {
                  const on = alarmEnabled(soundConfig, module);
                  return <button
                    key={module}
                    type="button"
                    aria-pressed={on}
                    onClick={() => setSoundConfig((p) => ({ ...p, [ALARM_PROPERTY[module]]: !alarmEnabled(p, module) }))}
                    className={`px-2.5 py-1 rounded-lg text-xs font-bold font-mono transition cursor-pointer border ${on ? activeClass : 'bg-slate-900 text-slate-500 border-slate-800'}`}
                  >
                    {on ? `${label} ON` : `${label} OFF`}
                  </button>;
                })}
              </div>
            </div>

            <label className="flex gap-2 items-center text-xs text-slate-300"><input type="checkbox" checked={soundConfig.enabled} onChange={e => setSoundConfig(p => ({ ...p, enabled: e.target.checked }))} />Habilitar sonido automático</label>
            {/* Volume Slider */}
            <div className="space-y-2 pt-2">
              <div className="flex justify-between text-xs text-slate-300">
                <span>Volumen de la Alarma:</span>
                <span className="font-mono font-bold text-amber-400">{Math.round(soundConfig.volume * 100)}%</span>
              </div>
              <input
                type="range"
                min="0.1"
                max="1.0"
                step="0.05"
                value={soundConfig.volume}
                onChange={(e) => setSoundConfig((p) => ({ ...p, volume: Number(e.target.value) }))}
                className="w-full accent-amber-400 cursor-pointer h-2 bg-slate-900 rounded-lg"
              />
            </div>

            {/* Tone Selector */}
            <div className="space-y-2 pt-2">
              <label className="text-xs font-semibold text-slate-300 block">
                Tono para movimiento rápido e inusual (confirmaciones: melodía propia):
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {toneOptions.map((tone) => (
                  <div
                    key={tone.id}
                    onClick={() => {
                      setSoundConfig((p) => ({ ...p, tone: tone.id }));
                      playAlertSound(tone.id, soundConfig.volume);
                    }}
                    className={`p-3 rounded-xl border text-left transition cursor-pointer flex flex-col justify-between ${
                      soundConfig.tone === tone.id
                        ? 'bg-amber-500/10 border-amber-500/50 shadow-md'
                        : 'bg-slate-900 border-slate-800 hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-xs font-bold text-white">{tone.label}</span>
                      {soundConfig.tone === tone.id && (
                        <span className="w-2 h-2 rounded-full bg-amber-400 animate-ping" />
                      )}
                    </div>
                    <p className="text-xs text-slate-400">{tone.desc}</p>
                  </div>
                ))}
              </div>
            </div>

            {/* Multi-Threshold Alert Rule Banner */}
            <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/20 text-xs text-amber-300 flex items-start gap-2.5">
              <Sparkles className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
              <div className="space-y-2 text-xs leading-relaxed">
                <span className="font-bold text-white block">
                  Tres motivos de alarma automática del escáner
                </span>
                <p className="text-slate-300">
                  Estos tres motivos corresponden al <strong>escáner activo</strong> y se activan en los controles de la tabla:
                  {' '}<strong>señal confirmada</strong> (reglas técnicas),{' '}
                  <strong>Movimiento observado</strong> (rango observado ≥0,5% en aproximadamente 60 s) e{' '}
                  <strong>Inusual frente a su historial</strong> ({unusualCapabilities('crypto').label}, según el perfil de la tabla).
                  Los avisos del escáner exigen 10 s y otra actualización de precio; entrar al filtro, caer más o acercarse a un mínimo no produce una alarma por sí solo.
                </p>
                <p className="text-slate-300">
                  <strong>Caída rápida según tu umbral</strong> no es el escáner: es un monitor independiente con su propio umbral, ventana y aviso.{' '}
                  <button type="button" className="underline text-amber-200" onClick={() => goToMonitor('rapid-drop-crypto')}>Ir a los controles de Caídas rápidas</button>
                  {' · '}
                  <button type="button" className="underline text-amber-200" onClick={() => goToMonitor('rapid-rise-crypto')}>Subidas rápidas</button>
                  {' · '}
                  <button type="button" className="underline text-amber-200" onClick={() => goToMonitor('low-break-bstocks')}>Rompe mínimos bStocks</button>.
                  Los monitores independientes también pueden ser bajistas; no significan compra confirmada.
                </p>
              </div>
            </div>
          </div>

          {/* SECTION 2: MOBILE & BROWSER PUSH NOTIFICATIONS */}
          <div className="bg-slate-950/80 rounded-2xl border border-slate-800 p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Smartphone className="w-4 h-4 text-cyan-400" />
                <h4 className="text-sm font-bold text-white">Notificaciones Push en Dispositivo Móvil</h4>
              </div>
              <span className={`px-2 py-0.5 rounded text-xs font-mono font-bold ${
                permissionStatus === 'granted'
                  ? 'bg-emerald-500/20 text-emerald-300'
                  : 'bg-amber-500/20 text-amber-300'
              }`}>
                {permissionStatus === 'granted' ? 'PERMITIDO' : 'REQUIERE PERMISO'}
              </span>
            </div>

            <p className="text-xs text-slate-400 leading-relaxed">
              Los avisos siguen los motivos habilitados en la tabla. El navegador puede limitar las notificaciones en segundo plano; la vibración depende de tu configuración y dispositivo.
            </p>

            <div className="flex flex-wrap gap-2 pt-2">
              {permissionStatus !== 'granted' ? (
                <button
                  id="btn-request-permission"
                  onClick={handleRequestPush}
                  className="px-4 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold flex items-center gap-2 transition cursor-pointer"
                >
                  <Bell className="w-4 h-4" />
                  Activar Notificaciones Push en este Dispositivo
                </button>
              ) : (
                <button
                  id="btn-send-test-push"
                  onClick={handleSendTestPush}
                  disabled={testSent}
                  className="px-4 py-2.5 rounded-xl bg-cyan-500/20 hover:bg-cyan-500/30 text-cyan-300 border border-cyan-500/40 text-xs font-bold flex items-center gap-2 transition cursor-pointer"
                >
                  <Sparkles className="w-4 h-4" />
                  {testSent ? 'Enviando Alerta...' : 'Enviar Notificación de Prueba'}
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="p-4 sm:p-6 border-t border-slate-800 bg-slate-950 flex justify-end">
          <button
            onClick={onClose}
            className="px-6 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold transition cursor-pointer"
          >
            Guardar y Continuar
          </button>
        </div>
      </div>
    </div>
  );
};
