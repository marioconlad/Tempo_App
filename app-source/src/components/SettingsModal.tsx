import React, { useState, useEffect } from 'react';
import { MindTags } from './MindTags';
import { CalendarSettings } from './CalendarSettings';
import { createPortal } from 'react-dom';
import {
  Settings as SettingsIcon,
  X,
  Key,
  Eye,
  EyeOff,
  Check,
  ShieldCheck,
  ExternalLink,
  Download,
  Trash2,
  Sparkles,
} from '../lib/icons';
import { getMainKey, setAgentApiKey, clearAgentApiKey, getClaudeBackupKey, setClaudeBackupKey } from '../agent/apiKey';
import { alertsEnabled, setAlertsEnabled } from '../lib/deadlineAlerts';
import { notificationService } from '../lib/notifications';
import { getAgentLogs, exportAgentLogs, clearAgentLogs } from '../agent/log';
import { useApp } from '../context/AppContext';
import { loadProfile, saveProfile, type Profile } from '../lib/profile';

type Tab = 'profile' | 'mind' | 'general' | 'ai' | 'calendar' | 'alerts' | 'data';
const TABS: [Tab, string][] = [['profile', 'Profile'], ['mind', 'Mind'], ['general', 'General'], ['ai', 'AI key'], ['calendar', 'Calendar'], ['alerts', 'Alerts'], ['data', 'Logs']];

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({ isOpen, onClose }) => {
  const [apiKey, setApiKey] = useState('');
  const [claudeKey, setClaudeKey] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [logCount, setLogCount] = useState(0);
  const [alertsOn, setAlertsOn] = useState(true);
  const [perm, setPerm] = useState<string>('default');
  const [tab, setTab] = useState<Tab>('profile');
  const [prof, setProf] = useState<Profile>(loadProfile);
  const [profSaved, setProfSaved] = useState(false);
  const { theme, setTheme } = useApp();

  useEffect(() => {
    if (isOpen) {
      setApiKey(getMainKey());
      setClaudeKey(getClaudeBackupKey());
      setSaveSuccess(false);
      setLogCount(getAgentLogs().length);
      setAlertsOn(alertsEnabled());
      setPerm(notificationService.getPermissionStatus());
      setProf(loadProfile());
    }
  }, [isOpen]);

  if (!isOpen || typeof document === 'undefined') return null;

  const handleSaveKey = (e: React.FormEvent) => {
    e.preventDefault();
    // Fields can be filled either way round: put each key where it belongs
    let main = apiKey.trim();
    let backup = claudeKey.trim();
    if (/^sk-ant-/i.test(backup) && !main) {
      main = backup; // only a Claude key: it becomes the main key
      backup = '';
    } else if (/^sk-ant-/i.test(main) && backup && !/^sk-ant-/i.test(backup)) {
      [main, backup] = [backup, main]; // Gemini key typed in the second field
    }
    setAgentApiKey(main);
    setClaudeBackupKey(backup);
    setApiKey(main);
    setClaudeKey(backup);
    setSaveSuccess(true);
    setTimeout(() => setSaveSuccess(false), 2500);
  };

  const handleClearKey = () => {
    clearAgentApiKey();
    setApiKey('');
    setClaudeKey('');
    setSaveSuccess(true);
    setTimeout(() => setSaveSuccess(false), 2500);
  };

  const handleClearLogs = () => {
    if (window.confirm('Are you sure you want to clear all agent run logs?')) {
      clearAgentLogs();
      setLogCount(0);
    }
  };

  const field = (label: string, key: keyof Profile, ph = '', area = false) => (
    <label className="block">
      <span className="block text-[11px] text-[#8E8E93] mb-0.5">{label}</span>
      {area ? (
        <textarea rows={2} value={prof[key]} onChange={(e) => setProf({ ...prof, [key]: e.target.value })} placeholder={ph} className="w-full text-[14px] bg-transparent border-b border-[rgba(120,120,128,.28)] focus:border-[#8E8E93] focus:outline-none py-1 resize-none" />
      ) : (
        <input value={prof[key]} onChange={(e) => setProf({ ...prof, [key]: e.target.value })} placeholder={ph} className="w-full text-[14px] bg-transparent border-b border-[rgba(120,120,128,.28)] focus:border-[#8E8E93] focus:outline-none py-1" />
      )}
    </label>
  );
  const sec = 'text-[15px] font-bold pb-1.5 mb-3 border-b-[1.5px] border-[rgba(60,60,67,.28)]';

  return createPortal(
    <div className="tm fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-sm animate-fadeIn" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="set-modal apple-panel border border-black/10 dark:border-white/10 rounded-2xl shadow-2xl relative flex overflow-hidden animate-scaleUp">
        <button onClick={onClose} className="absolute top-3 right-3 p-1.5 rounded-md text-[#6E6E73] hover:text-[#1C1C1E] dark:hover:text-[#F5F5F7] hover:bg-black/5 dark:hover:bg-white/10 transition cursor-pointer z-10" aria-label="Close">
          <X className="w-4 h-4" />
        </button>

        <nav className="set-nav shrink-0 w-[168px] border-r border-black/10 dark:border-white/10 py-4 px-2 flex flex-col gap-0.5 overflow-y-auto">
          <div className="px-3 pb-3 text-[15px] font-bold flex items-center gap-2"><SettingsIcon className="w-4 h-4" />Settings</div>
          {TABS.map(([k, l]) => (
            <button key={k} type="button" onClick={() => setTab(k)} className={`text-left px-3 py-1.5 rounded-lg text-[13px] cursor-pointer ${tab === k ? 'bg-black/[0.07] dark:bg-white/10 font-semibold' : 'text-[#6E6E73] dark:text-[#A1A1A6] hover:bg-black/[0.04] dark:hover:bg-white/5'}`}>{l}</button>
          ))}
        </nav>

        <div className="flex-1 min-w-0 overflow-y-auto px-6 py-5 space-y-5">
          {tab === 'mind' && (
            <div>
              <div className={sec}>Mind tags</div>
              <MindTags />
            </div>
          )}
          {tab === 'profile' && (
            <div className="space-y-4">
              <div className={sec}>Profile</div>
              <div className="flex items-center gap-4">
                <input value={prof.emoji} onChange={(e) => setProf({ ...prof, emoji: Array.from(e.target.value).slice(-1).join('') })} title="Your emoji" className="w-14 h-14 text-center text-[28px] rounded-full bg-black/[0.05] dark:bg-white/10 focus:outline-none" placeholder="🙂" />
                <div className="flex-1">{field('Name Tempo greets you with', 'name', '')}</div>
              </div>
              {field('Full name', 'fullName', '')}
              {field('Role or programme', 'role', '')}
              <div className="grid grid-cols-2 gap-4">{field('City', 'city', '')}{field('Languages', 'languages', '')}</div>
              {field('What are you working towards?', 'goals', '', true)}
              {field('Notes about you', 'about', '', true)}
              <div className="flex items-center gap-3 pt-1">
                <button type="button" onClick={() => { saveProfile(prof); setProfSaved(true); setTimeout(() => setProfSaved(false), 2000); }} className="px-3 py-1.5 rounded-lg bg-[#0A84FF] text-white text-xs font-medium cursor-pointer">{profSaved ? 'Saved' : 'Save profile'}</button>
                <span className="text-[11px] text-[#8E8E93]">Stays on this Mac. Only your name is used (in the greeting on Home).</span>
              </div>
            </div>
          )}

          {tab === 'general' && (
            <div className="space-y-5">
              <div className={sec}>General</div>
              <div>
                <div className="text-[12px] text-[#8E8E93] mb-1.5">Appearance</div>
                <div className="flex gap-2">
                  {(['light', 'dark', 'system'] as const).map((m) => (
                    <button key={m} type="button" onClick={() => setTheme(m)} className={`px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer capitalize ${theme === m ? 'bg-[#1C1C1E] text-white dark:bg-[#F5F5F7] dark:text-[#111]' : 'bg-black/5 dark:bg-white/10'}`}>{m}</button>
                  ))}
                </div>
              </div>
              <div>
                <div className="text-[12px] text-[#8E8E93] mb-1.5">Layout</div>
                <div className="flex gap-2">
                  {([['new', 'New'], ['classic', 'Classic']] as const).map(([k, l]) => {
                    const cur = (() => { try { return localStorage.getItem('tempo_layout') === 'classic' ? 'classic' : 'new'; } catch { return 'new'; } })();
                    return <button key={k} type="button" onClick={() => { if (cur === k) return; try { localStorage.setItem('tempo_layout', k); } catch { /* ignore */ } window.location.reload(); }} className={`px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer ${cur === k ? 'bg-[#1C1C1E] text-white dark:bg-[#F5F5F7] dark:text-[#111]' : 'bg-black/5 dark:bg-white/10'}`}>{l}</button>;
                  })}
                </div>
              </div>
              <div>
                <div className="text-[12px] text-[#8E8E93] mb-1.5">Gantt: hours a day on one task</div>
                <input type="number" min={0.5} max={12} step={0.5} defaultValue={(() => { try { return Number(localStorage.getItem('tempo_gantt_hpd')) || 2; } catch { return 2; } })()} onChange={(e) => { try { localStorage.setItem('tempo_gantt_hpd', String(Math.max(0.5, Number(e.target.value) || 2))); } catch { /* ignore */ } }} className="w-20 text-[14px] bg-transparent border-b border-[rgba(120,120,128,.28)] focus:outline-none py-1" />
                <span className="text-[11px] text-[#8E8E93] ml-2">Applies the next time you open the Gantt.</span>
              </div>
            </div>
          )}

          {tab === 'ai' && (<div><div className={sec}>AI key</div>        <div className="p-4 rounded-xl apple-subpanel space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Key className="w-4 h-4 text-blue-500" />
              <span className="text-xs font-semibold text-[#1C1C1E] dark:text-[#F5F5F7]">
                Gemini / Claude API Key
              </span>
            </div>
            {apiKey ? (
              <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center gap-1">
                <Check className="w-3 h-3" /> Configured
              </span>
            ) : (
              <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-amber-500/10 text-amber-600 dark:text-amber-400">
                Not Set
              </span>
            )}
          </div>


          <form onSubmit={handleSaveKey} className="space-y-2">
            <div className="relative flex items-center">
              <input
                type={showKey ? 'text' : 'password'}
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                placeholder="API key"
                autoComplete="off"
                spellCheck={false}
                className="w-full pl-3 pr-20 py-2 text-xs rounded-xl bg-white/70 dark:bg-black/20 border border-[rgba(60,60,67,0.15)] dark:border-white/10 text-[#1C1C1E] dark:text-[#F5F5F7] focus:outline-none focus:border-[#0A84FF] font-mono"
              />
              <div className="absolute right-2 flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setShowKey(!showKey)}
                  title={showKey ? 'Hide key' : 'Show key'}
                  className="p-1 text-[#6E6E73] hover:text-[#1C1C1E] dark:hover:text-[#F5F5F7] cursor-pointer"
                >
                  {showKey ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                </button>
              </div>
            </div>

            <div className="relative flex items-center">
              <input
                type={showKey ? 'text' : 'password'}
                value={claudeKey}
                onChange={(e) => setClaudeKey(e.target.value)}
                placeholder="Claude key"
                autoComplete="off"
                spellCheck={false}
                className="w-full pl-3 pr-3 py-2 text-xs rounded-xl bg-white/70 dark:bg-black/20 border border-[rgba(60,60,67,0.15)] dark:border-white/10 text-[#1C1C1E] dark:text-[#F5F5F7] focus:outline-none focus:border-[#0A84FF] font-mono"
              />
            </div>

            <div className="flex items-center justify-between pt-1">
              <a
                href="https://aistudio.google.com/app/apikey"
                target="_blank"
                rel="noreferrer"
                className="text-[11px] text-[#0A84FF] hover:underline flex items-center gap-1"
              >
                <span>Get a free API key</span>
                <ExternalLink className="w-3 h-3" />
              </a>

              <div className="flex items-center gap-2">
                {apiKey && (
                  <button
                    type="button"
                    onClick={handleClearKey}
                    className="px-2.5 py-1 text-xs text-red-500 hover:bg-red-500/10 rounded-lg transition cursor-pointer"
                  >
                    Remove
                  </button>
                )}
                <button
                  type="submit"
                  className="px-3 py-1.5 rounded-lg bg-[#0A84FF] text-white text-xs font-medium hover:bg-[#0071E3] transition cursor-pointer flex items-center gap-1"
                >
                  {saveSuccess && <Check className="w-3 h-3" />}
                  <span>{saveSuccess ? 'Saved' : 'Save Key'}</span>
                </button>
              </div>
            </div>
          </form>
        </div>

</div>)}

          {tab === 'calendar' && (<div><div className={sec}>Calendar</div><CalendarSettings /></div>)}

          {tab === 'alerts' && (<div><div className={sec}>Alerts</div>        <div className="p-4 rounded-xl apple-subpanel space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[#1C1C1E] dark:text-[#F5F5F7]">Deadline and event alerts</span>
            <label className="flex items-center gap-1.5 text-[11px] text-[#6E6E73] dark:text-[#A1A1A6] cursor-pointer">
              <input
                type="checkbox"
                checked={alertsOn}
                onChange={(e) => {
                  setAlertsOn(e.target.checked);
                  setAlertsEnabled(e.target.checked);
                }}
              />
              On
            </label>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={async () => setPerm(await notificationService.requestPermission())}
              disabled={perm === 'granted'}
              className="px-3 py-1.5 rounded-lg bg-black/5 dark:bg-white/10 text-xs font-medium text-[#1C1C1E] dark:text-[#F5F5F7] hover:bg-black/10 cursor-pointer disabled:opacity-50"
            >
              {perm === 'granted' ? 'macOS notifications allowed' : 'Allow macOS notifications'}
            </button>
            <button
              type="button"
              onClick={() => notificationService.notify('Tempo test', 'If you see this, alerts work.')}
              className="px-3 py-1.5 rounded-lg bg-black/5 dark:bg-white/10 text-xs font-medium text-[#1C1C1E] dark:text-[#F5F5F7] hover:bg-black/10 cursor-pointer"
            >
              Send test
            </button>
            {perm === 'denied' && <span className="text-[11px] text-red-500">Blocked in system settings</span>}
          </div>
        </div>

</div>)}

          {tab === 'data' && (<div><div className={sec}>Logs</div>        <div className="p-4 rounded-xl apple-subpanel space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[#1C1C1E] dark:text-[#F5F5F7]">
              Agent Audit Logs
            </span>
            <span className="text-[11px] text-[#6E6E73] dark:text-[#A1A1A6]">
              {logCount} {logCount === 1 ? 'run recorded' : 'runs recorded'}
            </span>
          </div>


          <div className="flex items-center gap-2 pt-1">
            <button
              type="button"
              onClick={exportAgentLogs}
              disabled={logCount === 0}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border border-black/10 dark:border-white/10 transition cursor-pointer ${
                logCount > 0
                  ? 'bg-black/5 dark:bg-white/10 text-[#1C1C1E] dark:text-[#F5F5F7] hover:bg-black/10'
                  : 'text-[#8E8E93]/50 cursor-not-allowed'
              }`}
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export Log (JSON)</span>
            </button>

            {logCount > 0 && (
              <button
                type="button"
                onClick={handleClearLogs}
                className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs text-[#8E8E93] hover:text-red-500 hover:bg-red-500/10 transition cursor-pointer"
              >
                <Trash2 className="w-3 h-3" />
                <span>Clear</span>
              </button>
            )}
          </div>
        </div>

</div>)}
        </div>
      </div>
    </div>,
    document.body
  );
};
