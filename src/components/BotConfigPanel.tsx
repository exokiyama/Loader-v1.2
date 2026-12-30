import React, { useEffect, useState } from 'react';
import { BotSession, LeakImage } from '../types';
import { api } from '../lib/api';
import {
  AlertCircle,
  CheckCircle2,
  ImageOff,
  Plus,
  Save,
  Trash2,
  X
} from 'lucide-react';

interface BotConfigPanelProps {
  session: BotSession;
}

const LeakImageThumbnail: React.FC<{ url: string; alt: string }> = ({ url, alt }) => {
  const [failed, setFailed] = useState(false);

  if (failed) {
    return (
      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-edge bg-obsidian text-zinc-500">
        <ImageOff className="h-4 w-4" />
      </div>
    );
  }

  return (
    <img
      src={url}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className="h-9 w-9 shrink-0 rounded-lg border border-edge bg-obsidian object-cover"
    />
  );
};

export const BotConfigPanel: React.FC<BotConfigPanelProps> = ({ session }) => {
  const [newText, setNewText] = useState('');
  const [newOwner, setNewOwner] = useState('');
  const [newMonitor, setNewMonitor] = useState('');
  const [newBlocked, setNewBlocked] = useState('');
  const [newMuted, setNewMuted] = useState('');
  const [newGroupJid, setNewGroupJid] = useState('');
  const [newMentUser, setNewMentUser] = useState('');
  const [newHtrTarget, setNewHtrTarget] = useState('');
  const [leakImgUrl, setLeakImgUrl] = useState('');
  const [leakImgCaption, setLeakImgCaption] = useState('');

  const [mentDelay, setMentDelay] = useState(session.delays?.ment || 10);
  const [leakDelay, setLeakDelay] = useState(session.delays?.leak || 30);
  const [haxDelay, setHaxDelay] = useState(session.delays?.hax || 12);
  const [lpcDelay, setLpcDelay] = useState(session.delays?.lpc || 10);
  const [htrDelay, setHtrDelay] = useState(session.delays?.htr || 2);
  const [tempDelay, setTempDelay] = useState(session.delays?.temp || 5);

  const [hname, setHname] = useState(session.hname || '');
  const [hrtext, setHrtext] = useState(session.hrtext || '');

  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  // Sync controlled values when switching session profiles
  useEffect(() => {
    setMentDelay(session.delays?.ment || 10);
    setLeakDelay(session.delays?.leak || 30);
    setHaxDelay(session.delays?.hax || 12);
    setLpcDelay(session.delays?.lpc || 10);
    setHtrDelay(session.delays?.htr || 2);
    setTempDelay(session.delays?.temp || 5);
    setHname(session.hname || '');
    setHrtext(session.hrtext || '');
    setFeedback(null);
  }, [session.id]);

  const updateFields = async (fields: Partial<BotSession>, successMsg?: string): Promise<boolean> => {
    setSaving(true);
    setFeedback(null);
    try {
      const { error } = await api.sessions.update(session.id, fields);
      if (error) {
        setFeedback({ type: 'error', message: error });
        return false;
      }
      if (successMsg) {
        setFeedback({ type: 'success', message: successMsg });
      }
      return true;
    } catch (err: any) {
      setFeedback({ type: 'error', message: err?.message || 'Failed to save configuration update.' });
      return false;
    } finally {
      setSaving(false);
    }
  };

  const handleAddItem = async (
    listName: keyof BotSession,
    value: string,
    setter: (val: string) => void,
    label: string
  ) => {
    const cleanValue = value.replace(/\s+/g, '').trim();
    if (!cleanValue) {
      setFeedback({ type: 'error', message: `Enter a value before adding to ${label}.` });
      return;
    }
    const currentList = (session[listName] as string[]) || [];
    if (currentList.includes(cleanValue)) {
      setFeedback({ type: 'error', message: `"${cleanValue}" is already in ${label}.` });
      return;
    }
    const ok = await updateFields({ [listName]: [...currentList, cleanValue] }, `Added entry to ${label}.`);
    if (ok) setter('');
  };

  const handleRemoveItem = async (listName: keyof BotSession, index: number, label: string) => {
    const currentList = (session[listName] as string[]) || [];
    const updated = currentList.filter((_, i) => i !== index);
    await updateFields({ [listName]: updated }, `Removed entry from ${label}.`);
  };

  const handleAddResponseText = async () => {
    const trimmed = newText.trim();
    if (!trimmed) {
      setFeedback({ type: 'error', message: 'Enter a response phrase before adding.' });
      return;
    }
    const currentList = session.responseTexts || [];
    const ok = await updateFields({ responseTexts: [...currentList, trimmed] }, 'Response phrase added.');
    if (ok) setNewText('');
  };

  const handleAddLeakImage = async () => {
    const url = leakImgUrl.trim();
    const caption = leakImgCaption.trim();
    if (!url || !caption) {
      setFeedback({ type: 'error', message: 'Both image URL and caption are required.' });
      return;
    }
    try {
      const parsed = new URL(url);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        setFeedback({ type: 'error', message: 'Image URL must start with http:// or https://.' });
        return;
      }
    } catch {
      setFeedback({ type: 'error', message: 'Enter a valid image URL starting with https://.' });
      return;
    }
    const currentList = session.leakImages || [];
    const newImage: LeakImage = {
      id: Date.now(),
      url,
      text: caption,
      added: Date.now()
    };
    const ok = await updateFields({ leakImages: [...currentList, newImage] }, 'Image entry added to pool.');
    if (ok) {
      setLeakImgUrl('');
      setLeakImgCaption('');
    }
  };

  const handleRemoveLeakImage = async (index: number) => {
    const currentList = session.leakImages || [];
    const updated = currentList.filter((_, i) => i !== index);
    await updateFields({ leakImages: updated }, 'Image entry removed.');
  };

  const handleSaveDelays = async () => {
    await updateFields(
      {
        delays: {
          ment: Number(mentDelay),
          leak: Number(leakDelay),
          hax: Number(haxDelay),
          lpc: Number(lpcDelay),
          htr: Number(htrDelay),
          temp: Number(tempDelay)
        }
      },
      'Loop delays saved and applied.'
    );
  };

  const handleSaveHtrInfo = async () => {
    await updateFields(
      {
        hname: hname.trim(),
        hrtext: hrtext.trim()
      },
      'HTR settings saved successfully.'
    );
  };

  const inputClass =
    'h-9 flex-1 min-w-0 rounded-lg border border-edge bg-obsidian px-3 text-xs text-zinc-100 placeholder:text-zinc-600 focus:border-violet-500';
  const addBtnClass =
    'h-9 shrink-0 rounded-lg border border-edge-strong bg-surface hover:border-violet-500 hover:bg-violet-600 px-3 text-xs font-semibold text-zinc-200 hover:text-white transition-colors cursor-pointer disabled:opacity-50';

  const delaysDirty =
    Number(mentDelay) !== (session.delays?.ment || 10) ||
    Number(leakDelay) !== (session.delays?.leak || 30) ||
    Number(haxDelay) !== (session.delays?.hax || 12) ||
    Number(lpcDelay) !== (session.delays?.lpc || 10) ||
    Number(htrDelay) !== (session.delays?.htr || 2) ||
    Number(tempDelay) !== (session.delays?.temp || 5);

  const htrDirty =
    hname.trim() !== (session.hname || '').trim() ||
    hrtext.trim() !== (session.hrtext || '').trim();

  const onEnter = (action: () => void) => (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && !saving) {
      e.preventDefault();
      action();
    }
  };

  const renderChipList = (
    items: string[] | undefined,
    listName: keyof BotSession,
    label: string,
    prefix = ''
  ) => (
    <div className="mt-2.5 flex flex-wrap gap-1.5 max-h-28 overflow-y-auto scrollbar-hide">
      {items?.map((item, i) => (
        <span
          key={`${item}-${i}`}
          className="inline-flex items-center gap-1.5 rounded-lg border border-edge bg-obsidian px-2.5 py-1 font-mono text-[11px] text-zinc-300"
        >
          {prefix}
          {item}
          <button
            type="button"
            aria-label={`Remove ${item} from ${label}`}
            disabled={saving}
            onClick={() => handleRemoveItem(listName, i, label)}
            className="text-zinc-500 hover:text-rose-400 cursor-pointer"
          >
            <X className="h-3 w-3" />
          </button>
        </span>
      ))}
      {(!items || items.length === 0) && (
        <p className="text-[11px] text-zinc-600">No entries added.</p>
      )}
    </div>
  );

  return (
    <div className="space-y-5">
      {/* Inline Save / Error Feedback */}
      {feedback && (
        <div
          role={feedback.type === 'error' ? 'alert' : 'status'}
          className={`flex items-start justify-between gap-2.5 rounded-xl border px-3.5 py-2.5 text-xs ${
            feedback.type === 'error'
              ? 'border-rose-500/30 bg-rose-500/10 text-rose-200'
              : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200'
          }`}
        >
          <div className="flex items-start gap-2">
            {feedback.type === 'error' ? (
              <AlertCircle className="h-4 w-4 shrink-0 text-rose-400 mt-0.5" />
            ) : (
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400 mt-0.5" />
            )}
            <span>{feedback.message}</span>
          </div>
          <button
            type="button"
            aria-label="Dismiss message"
            onClick={() => setFeedback(null)}
            className="text-zinc-400 hover:text-white cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Bot Mode & Switches */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
        <div>
          <label
            htmlFor="bot-mode-select"
            className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wider text-zinc-400"
          >
            Response Scope
          </label>
          <select
            id="bot-mode-select"
            value={session.botMode}
            disabled={saving}
            onChange={(e) =>
              updateFields({ botMode: e.target.value as BotSession['botMode'] }, 'Response scope updated.')
            }
            className="h-10 w-full rounded-lg border border-edge bg-charcoal px-3 text-xs text-zinc-100 focus:border-violet-500 disabled:opacity-50"
          >
            <option value="all">Respond Everywhere (All)</option>
            <option value="group">Groups Only</option>
            <option value="dm">Direct Messages Only</option>
          </select>
        </div>

        <div>
          <span className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
            Engine Switches
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={saving}
              onClick={() =>
                updateFields(
                  { botEnabled: !session.botEnabled },
                  !session.botEnabled ? 'Bot engine enabled.' : 'Bot engine paused.'
                )
              }
              className={`h-10 rounded-lg border px-3 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50 ${
                session.botEnabled
                  ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-300'
                  : 'border-rose-500/35 bg-rose-500/10 text-rose-300'
              }`}
            >
              {session.botEnabled ? 'Operational' : 'Paused'}
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() =>
                updateFields(
                  { processFromMe: !session.processFromMe },
                  !session.processFromMe ? 'Self-message commands enabled.' : 'Self-message commands ignored.'
                )
              }
              className={`h-10 rounded-lg border px-3 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50 ${
                session.processFromMe
                  ? 'border-violet-500/35 bg-violet-500/15 text-violet-200'
                  : 'border-edge bg-charcoal text-zinc-400'
              }`}
            >
              {session.processFromMe ? 'Process Self' : 'Ignore Self'}
            </button>
          </div>
        </div>
      </div>

      {/* Loop Delays */}
      <div className="border-t border-edge pt-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <h5 className="text-xs font-bold uppercase tracking-wider text-zinc-200">
              Dedicated Loop Timers
            </h5>
            {delaysDirty && (
              <span className="font-mono text-[10px] font-semibold uppercase tracking-wider text-amber-300">
                Unsaved
              </span>
            )}
          </div>
          <span className="font-mono text-[10px] text-zinc-500">Seconds</span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {[
            { id: 'delay-ment', label: 'Mentions Interval', val: mentDelay, set: setMentDelay, min: 5, max: 120 },
            { id: 'delay-leak', label: 'Image Leak Interval', val: leakDelay, set: setLeakDelay, min: 10, max: 300 },
            { id: 'delay-hax', label: 'Hax Loop Delay', val: haxDelay, set: setHaxDelay, min: 2, max: 60 },
            { id: 'delay-lpc', label: 'LPC Delay', val: lpcDelay, set: setLpcDelay, min: 2, max: 60 },
            { id: 'delay-htr', label: 'HTR Response Delay', val: htrDelay, set: setHtrDelay, min: 1, max: 15 },
            { id: 'delay-temp', label: 'Temp Loop Delay', val: tempDelay, set: setTempDelay, min: 1, max: 30 }
          ].map((item) => (
            <div key={item.id}>
              <div className="mb-1.5 flex items-center justify-between text-xs">
                <label htmlFor={item.id} className="text-zinc-400">
                  {item.label}
                </label>
                <span className="font-mono font-semibold text-violet-300 tabular-nums">{item.val}s</span>
              </div>
              <input
                id={item.id}
                type="range"
                min={item.min}
                max={item.max}
                disabled={saving}
                value={item.val}
                onChange={(e) => item.set(Number(e.target.value))}
                className="hx-slider w-full"
              />
            </div>
          ))}
        </div>

        <button
          type="button"
          disabled={saving}
          onClick={handleSaveDelays}
          className="h-10 w-full rounded-xl bg-violet-600 hover:bg-violet-500 text-xs font-bold text-white transition-colors flex items-center justify-center gap-1.5 disabled:opacity-50 cursor-pointer"
        >
          <Save className="h-3.5 w-3.5" /> Save Loop Delays
        </button>
      </div>

      {/* HTR Parameters */}
      <div className="border-t border-edge pt-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <h5 className="text-xs font-bold uppercase tracking-wider text-zinc-200">
              HTR Responder Settings
            </h5>
            {htrDirty && (
              <span className="font-mono text-[10px] font-semibold uppercase tracking-wider text-amber-300">
                Unsaved
              </span>
            )}
          </div>
          <button
            type="button"
            disabled={saving}
            onClick={() =>
              updateFields(
                { htrEnabled: !session.htrEnabled },
                !session.htrEnabled ? 'HTR responder activated.' : 'HTR responder disabled.'
              )
            }
            className={`rounded-lg border px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider transition-colors cursor-pointer disabled:opacity-50 ${
              session.htrEnabled
                ? 'border-rose-500/40 bg-rose-500/15 text-rose-300'
                : 'border-edge bg-charcoal text-zinc-400'
            }`}
          >
            {session.htrEnabled ? 'Active' : 'Disabled'}
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label htmlFor="htr-name" className="mb-1 block text-[10px] font-mono uppercase tracking-wider text-zinc-500">
              Display Name (hname)
            </label>
            <input
              id="htr-name"
              type="text"
              placeholder="Optional prefix name"
              value={hname}
              onChange={(e) => setHname(e.target.value)}
              className="h-9 w-full rounded-lg border border-edge bg-charcoal px-3 text-xs text-zinc-100 placeholder:text-zinc-600 focus:border-violet-500"
            />
          </div>
          <div>
            <label htmlFor="htr-text" className="mb-1 block text-[10px] font-mono uppercase tracking-wider text-zinc-500">
              Default Text (hrtext)
            </label>
            <input
              id="htr-text"
              type="text"
              placeholder="Default responder phrase"
              value={hrtext}
              onChange={(e) => setHrtext(e.target.value)}
              className="h-9 w-full rounded-lg border border-edge bg-charcoal px-3 text-xs text-zinc-100 placeholder:text-zinc-600 focus:border-violet-500"
            />
          </div>
        </div>

        <button
          type="button"
          disabled={saving}
          onClick={handleSaveHtrInfo}
          className="h-9 w-full rounded-lg border border-rose-500/30 bg-rose-500/10 hover:bg-rose-500/20 text-xs font-semibold text-rose-200 transition-colors flex items-center justify-center gap-1.5 disabled:opacity-50 cursor-pointer"
        >
          <Save className="h-3.5 w-3.5" /> Save HTR Settings
        </button>
      </div>

      {/* Response Phrases */}
      <div className="border-t border-edge pt-5">
        <label htmlFor="new-response-phrase" className="mb-2 block text-xs font-bold uppercase tracking-wider text-zinc-200 tabular-nums">
          Response Phrases ({session.responseTexts?.length || 0})
        </label>
        <div className="flex gap-2">
          <input
            id="new-response-phrase"
            type="text"
            placeholder="Enter response phrase..."
            value={newText}
            onChange={(e) => setNewText(e.target.value)}
            onKeyDown={onEnter(handleAddResponseText)}
            className={inputClass}
          />
          <button
            type="button"
            disabled={saving}
            onClick={handleAddResponseText}
            aria-label="Add response phrase"
            className={addBtnClass}
          >
            <Plus className="h-4 w-4" />
          </button>
        </div>

        <div className="hx-scrollbar mt-3 max-h-36 overflow-y-auto space-y-1.5 pr-1">
          {session.responseTexts?.map((phrase, i) => (
            <div
              key={`${phrase}-${i}`}
              className="flex items-center justify-between gap-2 rounded-lg border border-edge bg-charcoal px-3 py-2 text-xs"
            >
              <span className="text-zinc-200 line-clamp-2">
                <span className="font-mono text-zinc-500 mr-1.5">#{i + 1}</span>
                {phrase}
              </span>
              <button
                type="button"
                aria-label={`Remove phrase ${i + 1}`}
                disabled={saving}
                onClick={() => handleRemoveItem('responseTexts', i, 'Response Phrases')}
                className="shrink-0 p-1 text-zinc-500 hover:text-rose-400 cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
          {(!session.responseTexts || session.responseTexts.length === 0) && (
            <p className="text-[11px] text-zinc-600">No custom response phrases saved.</p>
          )}
        </div>
      </div>

      {/* Image Leak Pool */}
      <div className="border-t border-edge pt-5">
        <h5 className="mb-2 text-xs font-bold uppercase tracking-wider text-zinc-200 tabular-nums">
          Image Pool ({session.leakImages?.length || 0})
        </h5>
        <div className="space-y-2">
          <input
            type="url"
            aria-label="Image URL"
            placeholder="Direct image URL (https://...)"
            value={leakImgUrl}
            onChange={(e) => setLeakImgUrl(e.target.value)}
            className="h-9 w-full rounded-lg border border-edge bg-obsidian px-3 text-xs text-zinc-100 placeholder:text-zinc-600 focus:border-violet-500"
          />
          <div className="flex gap-2">
            <input
              type="text"
              aria-label="Image caption"
              placeholder="Caption text..."
              value={leakImgCaption}
              onChange={(e) => setLeakImgCaption(e.target.value)}
              onKeyDown={onEnter(handleAddLeakImage)}
              className={inputClass}
            />
            <button
              type="button"
              disabled={saving}
              onClick={handleAddLeakImage}
              className={`${addBtnClass} inline-flex items-center gap-1`}
            >
              <Plus className="h-3.5 w-3.5" /> Add
            </button>
          </div>
        </div>

        <div className="hx-scrollbar mt-3 max-h-40 overflow-y-auto space-y-2 pr-1">
          {session.leakImages?.map((img, i) => (
            <div
              key={img.id}
              className="flex items-center justify-between gap-3 rounded-lg border border-edge bg-charcoal p-2 text-xs"
            >
              <div className="flex min-w-0 items-center gap-2.5">
                <LeakImageThumbnail url={img.url} alt={img.text || 'Pool image'} />
                <div className="min-w-0">
                  <p className="truncate font-mono text-[10px] text-zinc-500">{img.url}</p>
                  <p className="truncate text-zinc-200">{img.text}</p>
                </div>
              </div>
              <button
                type="button"
                aria-label={`Remove image ${i + 1}`}
                disabled={saving}
                onClick={() => handleRemoveLeakImage(i)}
                className="shrink-0 p-1.5 text-zinc-500 hover:text-rose-400 cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
          {(!session.leakImages || session.leakImages.length === 0) && (
            <p className="text-[11px] text-zinc-600">No images configured in pool.</p>
          )}
        </div>
      </div>

      {/* Registry Lists */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-5 border-t border-edge pt-5">
        <div>
          <label htmlFor="add-ment-user" className="mb-2 block text-[11px] font-bold uppercase tracking-wider text-zinc-200 tabular-nums">
            Ment Targets ({session.mentUsers?.length || 0})
          </label>
          <div className="flex gap-2">
            <input
              id="add-ment-user"
              type="text"
              placeholder="e.g. 923001234567"
              value={newMentUser}
              onChange={(e) => setNewMentUser(e.target.value)}
              onKeyDown={onEnter(() => handleAddItem('mentUsers', newMentUser, setNewMentUser, 'Ment Targets'))}
              className={inputClass}
            />
            <button
              type="button"
              disabled={saving}
              onClick={() => handleAddItem('mentUsers', newMentUser, setNewMentUser, 'Ment Targets')}
              className={addBtnClass}
            >
              Add
            </button>
          </div>
          {renderChipList(session.mentUsers, 'mentUsers', 'Ment Targets', '+')}
        </div>

        <div>
          <label htmlFor="add-group-jid" className="mb-2 block text-[11px] font-bold uppercase tracking-wider text-zinc-200 tabular-nums">
            Allowed Groups ({session.allowedGroups?.length || 0})
          </label>
          <div className="flex gap-2">
            <input
              id="add-group-jid"
              type="text"
              placeholder="120363...@g.us"
              value={newGroupJid}
              onChange={(e) => setNewGroupJid(e.target.value)}
              onKeyDown={onEnter(() => handleAddItem('allowedGroups', newGroupJid, setNewGroupJid, 'Allowed Groups'))}
              className={inputClass}
            />
            <button
              type="button"
              disabled={saving}
              onClick={() => handleAddItem('allowedGroups', newGroupJid, setNewGroupJid, 'Allowed Groups')}
              className={addBtnClass}
            >
              Add
            </button>
          </div>
          {renderChipList(session.allowedGroups ?? undefined, 'allowedGroups', 'Allowed Groups')}
        </div>

        <div>
          <label htmlFor="add-owner" className="mb-2 block text-[11px] font-bold uppercase tracking-wider text-zinc-200 tabular-nums">
            Bot Owners ({session.owners?.length || 0})
          </label>
          <div className="flex gap-2">
            <input
              id="add-owner"
              type="text"
              placeholder="Phone number"
              value={newOwner}
              onChange={(e) => setNewOwner(e.target.value)}
              onKeyDown={onEnter(() => handleAddItem('owners', newOwner, setNewOwner, 'Bot Owners'))}
              className={inputClass}
            />
            <button
              type="button"
              disabled={saving}
              onClick={() => handleAddItem('owners', newOwner, setNewOwner, 'Bot Owners')}
              className={addBtnClass}
            >
              Add
            </button>
          </div>
          {renderChipList(session.owners, 'owners', 'Bot Owners', '+')}
        </div>

        <div>
          <label htmlFor="add-monitor" className="mb-2 block text-[11px] font-bold uppercase tracking-wider text-zinc-200 tabular-nums">
            Monitors ({session.monitors?.length || 0})
          </label>
          <div className="flex gap-2">
            <input
              id="add-monitor"
              type="text"
              placeholder="Phone number"
              value={newMonitor}
              onChange={(e) => setNewMonitor(e.target.value)}
              onKeyDown={onEnter(() => handleAddItem('monitors', newMonitor, setNewMonitor, 'Monitors'))}
              className={inputClass}
            />
            <button
              type="button"
              disabled={saving}
              onClick={() => handleAddItem('monitors', newMonitor, setNewMonitor, 'Monitors')}
              className={addBtnClass}
            >
              Add
            </button>
          </div>
          {renderChipList(session.monitors, 'monitors', 'Monitors', '+')}
        </div>

        <div>
          <label htmlFor="add-blocked" className="mb-2 block text-[11px] font-bold uppercase tracking-wider text-zinc-200 tabular-nums">
            Blocked ({session.blocked?.length || 0})
          </label>
          <div className="flex gap-2">
            <input
              id="add-blocked"
              type="text"
              placeholder="Phone number"
              value={newBlocked}
              onChange={(e) => setNewBlocked(e.target.value)}
              onKeyDown={onEnter(() => handleAddItem('blocked', newBlocked, setNewBlocked, 'Blocked Users'))}
              className={inputClass}
            />
            <button
              type="button"
              disabled={saving}
              onClick={() => handleAddItem('blocked', newBlocked, setNewBlocked, 'Blocked Users')}
              className={addBtnClass}
            >
              Add
            </button>
          </div>
          {renderChipList(session.blocked, 'blocked', 'Blocked Users', '+')}
        </div>

        <div>
          <label htmlFor="add-muted" className="mb-2 block text-[11px] font-bold uppercase tracking-wider text-zinc-200 tabular-nums">
            Muted ({session.muted?.length || 0})
          </label>
          <div className="flex gap-2">
            <input
              id="add-muted"
              type="text"
              placeholder="Phone number"
              value={newMuted}
              onChange={(e) => setNewMuted(e.target.value)}
              onKeyDown={onEnter(() => handleAddItem('muted', newMuted, setNewMuted, 'Muted Users'))}
              className={inputClass}
            />
            <button
              type="button"
              disabled={saving}
              onClick={() => handleAddItem('muted', newMuted, setNewMuted, 'Muted Users')}
              className={addBtnClass}
            >
              Add
            </button>
          </div>
          {renderChipList(session.muted, 'muted', 'Muted Users', '+')}
        </div>

        <div className="md:col-span-2 border-t border-edge pt-4">
          <label htmlFor="add-htr-target" className="mb-2 block text-[11px] font-bold uppercase tracking-wider text-rose-300 tabular-nums">
            HTR Targets ({session.htrTargets?.length || 0})
          </label>
          <div className="flex gap-2">
            <input
              id="add-htr-target"
              type="text"
              placeholder="Target phone number"
              value={newHtrTarget}
              onChange={(e) => setNewHtrTarget(e.target.value)}
              onKeyDown={onEnter(() => handleAddItem('htrTargets', newHtrTarget, setNewHtrTarget, 'HTR Targets'))}
              className={inputClass}
            />
            <button
              type="button"
              disabled={saving}
              onClick={() => handleAddItem('htrTargets', newHtrTarget, setNewHtrTarget, 'HTR Targets')}
              className={addBtnClass}
            >
              Add
            </button>
          </div>
          {renderChipList(session.htrTargets, 'htrTargets', 'HTR Targets', '+')}
        </div>
      </div>
    </div>
  );
};
