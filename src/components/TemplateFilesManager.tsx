import React, { useState, useEffect, useRef, useCallback } from 'react';
import { api } from '../lib/api';
import { ConfirmDialog } from './ConfirmDialog';
import {
  AlertCircle,
  CheckCircle2,
  FileText,
  HelpCircle,
  RefreshCw,
  RotateCcw,
  Save,
  Upload
} from 'lucide-react';

const TEMPLATE_FILES = ['hater.txt', 'lpc.txt', 'mon.txt', 'ment.txt', 'htr.txt'] as const;

const FILE_DESCRIPTIONS: Record<string, string> = {
  'hater.txt': 'Session template source for hater response lines (one line per entry).',
  'lpc.txt': 'Session text file managed for mention templates (one line per entry).',
  'mon.txt': 'Auto-reply watch target notification phrases (monitors).',
  'ment.txt': 'Recurring mention loop template phrases (ment start).',
  'htr.txt': 'Target responder phrases used for configured HTR targets.'
};

const EMPTY_TEMPLATES: Record<string, string> = {
  'hater.txt': '',
  'lpc.txt': '',
  'mon.txt': '',
  'ment.txt': '',
  'htr.txt': ''
};

const EMPTY_CUSTOMIZED: Record<string, boolean> = {
  'hater.txt': false,
  'lpc.txt': false,
  'mon.txt': false,
  'ment.txt': false,
  'htr.txt': false
};

interface TemplateFilesManagerProps {
  sessionId: string;
}

export const TemplateFilesManager: React.FC<TemplateFilesManagerProps> = ({ sessionId }) => {
  const [activeFile, setActiveFile] = useState<string>('hater.txt');
  const [templates, setTemplates] = useState<Record<string, string>>(EMPTY_TEMPLATES);
  const [customized, setCustomized] = useState<Record<string, boolean>>(EMPTY_CUSTOMIZED);
  const [editingContent, setEditingContent] = useState<string>('');
  const [isFetching, setIsFetching] = useState<boolean>(false);
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [isResetting, setIsResetting] = useState<boolean>(false);
  const [confirmResetOpen, setConfirmResetOpen] = useState<boolean>(false);
  const [statusMessage, setStatusMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [dragActive, setDragActive] = useState<boolean>(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const requestSeqRef = useRef<number>(0);
  const activeSessionRef = useRef<string>(sessionId);
  const activeFileRef = useRef<string>(activeFile);

  activeSessionRef.current = sessionId;
  activeFileRef.current = activeFile;

  const fetchTemplates = useCallback(async (targetSessionId: string) => {
    const seq = ++requestSeqRef.current;
    setIsFetching(true);
    setStatusMessage(null);
    try {
      const { data, error } = await api.templates.listForSession(targetSessionId);
      if (seq !== requestSeqRef.current || activeSessionRef.current !== targetSessionId) {
        return;
      }
      if (error || !data) {
        setStatusMessage({ type: 'error', text: error || 'Failed to load session templates.' });
        return;
      }
      setTemplates(data.templates);
      setCustomized({ ...EMPTY_CUSTOMIZED, ...data.customized });
      setEditingContent(data.templates[activeFileRef.current] || '');
    } catch (err: any) {
      if (seq === requestSeqRef.current && activeSessionRef.current === targetSessionId) {
        setStatusMessage({ type: 'error', text: err?.message || 'Failed to load session templates.' });
      }
    } finally {
      if (seq === requestSeqRef.current && activeSessionRef.current === targetSessionId) {
        setIsFetching(false);
      }
    }
  }, []);

  useEffect(() => {
    setConfirmResetOpen(false);
    setTemplates(EMPTY_TEMPLATES);
    setCustomized(EMPTY_CUSTOMIZED);
    setEditingContent('');
    fetchTemplates(sessionId);
  }, [sessionId, fetchTemplates]);

  useEffect(() => {
    setEditingContent(templates[activeFile] || '');
    setStatusMessage(null);
    setConfirmResetOpen(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeFile]);

  const handleDrag = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.type === 'dragenter' || e.type === 'dragover') {
      setDragActive(true);
    } else if (e.type === 'dragleave') {
      setDragActive(false);
    }
  };

  const processTxtFile = (file: File) => {
    if (file.type === 'text/plain' || file.name.toLowerCase().endsWith('.txt')) {
      const reader = new FileReader();
      reader.onload = (e) => {
        const text = String(e.target?.result ?? '');
        setEditingContent(text);
        setStatusMessage({ type: 'success', text: `Loaded "${file.name}" into editor. Click Save to persist for this session.` });
      };
      reader.onerror = () => {
        setStatusMessage({ type: 'error', text: 'Failed to read the selected file.' });
      };
      reader.readAsText(file);
    } else {
      setStatusMessage({ type: 'error', text: 'Please select a valid .txt plain text file.' });
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      processTxtFile(e.dataTransfer.files[0]);
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      processTxtFile(e.target.files[0]);
    }
  };

  const handleSave = async () => {
    const targetSessionId = sessionId;
    const targetFile = activeFile;
    setIsSaving(true);
    setStatusMessage(null);
    try {
      const { content, error } = await api.templates.uploadForSession(targetSessionId, targetFile, editingContent);
      if (activeSessionRef.current !== targetSessionId) return;
      if (error) {
        setStatusMessage({ type: 'error', text: error });
        return;
      }
      const nextContent = content !== null ? content : editingContent;
      setTemplates((prev) => ({ ...prev, [targetFile]: nextContent }));
      setCustomized((prev) => ({ ...prev, [targetFile]: true }));
      if (activeFileRef.current === targetFile) {
        setEditingContent(nextContent);
      }
      setStatusMessage({ type: 'success', text: `${targetFile} saved for this session.` });
    } catch (err: any) {
      if (activeSessionRef.current === targetSessionId) {
        setStatusMessage({ type: 'error', text: err?.message || 'Failed to save session template file.' });
      }
    } finally {
      if (activeSessionRef.current === targetSessionId) {
        setIsSaving(false);
      }
    }
  };

  const handleConfirmReset = async () => {
    const targetSessionId = sessionId;
    const targetFile = activeFile;
    setIsResetting(true);
    setStatusMessage(null);
    try {
      const { content, error } = await api.templates.removeForSession(targetSessionId, targetFile);
      if (activeSessionRef.current !== targetSessionId) return;
      if (error) {
        setStatusMessage({ type: 'error', text: error });
        return;
      }
      const restored = content ?? '';
      setTemplates((prev) => ({ ...prev, [targetFile]: restored }));
      setCustomized((prev) => ({ ...prev, [targetFile]: false }));
      if (activeFileRef.current === targetFile) {
        setEditingContent(restored);
      }
      setConfirmResetOpen(false);
      setStatusMessage({ type: 'success', text: `${targetFile} reset to read-only default.` });
    } catch (err: any) {
      if (activeSessionRef.current === targetSessionId) {
        setStatusMessage({ type: 'error', text: err?.message || 'Failed to reset session template file.' });
      }
    } finally {
      if (activeSessionRef.current === targetSessionId) {
        setIsResetting(false);
      }
    }
  };

  const isActiveCustomized = Boolean(customized[activeFile]);
  const savedActiveContent = templates[activeFile] || '';
  const isDirty = editingContent !== savedActiveContent;
  const nonEmptyLineCount = editingContent
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean).length;

  return (
    <section className="rounded-2xl border border-edge bg-charcoal p-5 sm:p-6 shadow-xl">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
        <div>
          <h2 className="flex items-center gap-2 text-base font-bold text-white">
            <FileText className="h-4.5 w-4.5 text-violet-400" />
            Template Files Manager
          </h2>
          <p className="mt-0.5 text-xs text-zinc-400">
            Customize templates for this session only. Uncustomized files use the read-only global defaults.
          </p>
        </div>

        <button
          type="button"
          onClick={() => fetchTemplates(sessionId)}
          disabled={isFetching}
          className="h-9 rounded-xl border border-edge bg-obsidian hover:border-violet-500/40 px-3.5 text-xs font-semibold text-zinc-300 hover:text-white transition-colors flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
        >
          <RefreshCw className={`h-3.5 w-3.5 text-violet-300 ${isFetching ? 'animate-spin' : ''}`} />
          Sync Templates
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Selector Sidebar */}
        <div className="lg:col-span-3 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-1 gap-2">
          {TEMPLATE_FILES.map((file) => {
            const isCustom = Boolean(customized[file]);
            return (
              <button
                key={file}
                type="button"
                onClick={() => setActiveFile(file)}
                className={`flex items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-left font-mono text-xs font-semibold transition-colors cursor-pointer ${
                  activeFile === file
                    ? 'border-violet-500/50 bg-violet-500/15 text-violet-200'
                    : 'border-edge bg-obsidian text-zinc-400 hover:border-edge-strong hover:text-zinc-200'
                }`}
              >
                <span className="truncate">{file}</span>
                <span
                  className={`shrink-0 rounded-md px-1.5 py-0.5 font-sans text-[10px] font-semibold uppercase tracking-wide ${
                    isCustom
                      ? 'bg-violet-500/20 text-violet-200 border border-violet-500/35'
                      : 'bg-zinc-800 text-zinc-400 border border-zinc-700/70'
                  }`}
                >
                  {isCustom ? 'Custom' : 'Default'}
                </span>
              </button>
            );
          })}
        </div>

        {/* Editor Area */}
        <div className="lg:col-span-9 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-edge pb-3.5">
            <div className="flex items-start gap-2.5">
              <HelpCircle className="mt-0.5 h-4 w-4 shrink-0 text-violet-400" />
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <p className="font-mono text-xs font-bold text-white">
                    {activeFile}
                  </p>
                  <span
                    className={`rounded-md px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${
                      isActiveCustomized
                        ? 'bg-violet-500/20 text-violet-200 border border-violet-500/35'
                        : 'bg-zinc-800 text-zinc-400 border border-zinc-700/70'
                    }`}
                  >
                    {isActiveCustomized ? 'Customized' : 'Default'}
                  </span>
                  {isDirty && (
                    <span className="font-mono text-[10px] font-semibold uppercase tracking-wider text-amber-300">
                      Unsaved
                    </span>
                  )}
                </div>
                <p className="mt-0.5 text-xs text-zinc-400">
                  {FILE_DESCRIPTIONS[activeFile]} One phrase per line; blank lines are ignored.
                </p>
              </div>
            </div>

            {isActiveCustomized && (
              <button
                type="button"
                onClick={() => setConfirmResetOpen(true)}
                disabled={isSaving || isResetting}
                className="h-8 rounded-lg border border-rose-500/30 bg-rose-500/10 hover:bg-rose-500/20 px-3 text-[11px] font-semibold text-rose-200 transition-colors flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
              >
                <RotateCcw className="h-3 w-3" />
                Reset to Default
              </button>
            )}
          </div>

          <div className="relative">
            <textarea
              aria-label={`Edit ${activeFile} contents`}
              value={editingContent}
              onChange={(e) => setEditingContent(e.target.value)}
              onDragEnter={handleDrag}
              onDragOver={handleDrag}
              onDragLeave={handleDrag}
              onDrop={handleDrop}
              disabled={isFetching}
              placeholder="Enter one template phrase per line..."
              rows={8}
              className="hx-scrollbar w-full resize-y rounded-xl border border-edge bg-[#06050a] p-4 font-mono text-xs leading-relaxed text-zinc-200 placeholder:text-zinc-600 focus:border-violet-500 disabled:opacity-50"
            />

            <div className="mt-1.5 flex items-center justify-between font-mono text-[10px] text-zinc-500 tabular-nums">
              <span>{nonEmptyLineCount} active {nonEmptyLineCount === 1 ? 'line' : 'lines'}</span>
              <span>{editingContent.length} characters</span>
            </div>

            <div
              onDragEnter={handleDrag}
              onDragOver={handleDrag}
              onDragLeave={handleDrag}
              onDrop={handleDrop}
              className={`absolute inset-0 bottom-5 flex flex-col items-center justify-center rounded-xl border-2 border-dashed bg-obsidian/95 p-4 transition-all ${
                dragActive
                  ? 'border-violet-400 text-violet-200 opacity-100'
                  : 'pointer-events-none border-edge text-zinc-500 opacity-0'
              }`}
            >
              <Upload className="mb-2 h-8 w-8 animate-bounce text-violet-400" />
              <p className="text-xs font-semibold">Drop your .txt file here</p>
            </div>
          </div>

          <input
            ref={fileInputRef}
            type="file"
            accept=".txt,text/plain"
            onChange={handleFileChange}
            className="hidden"
          />

          {statusMessage && (
            <div
              role={statusMessage.type === 'error' ? 'alert' : 'status'}
              className={`flex items-center gap-2 rounded-xl border px-3.5 py-2.5 text-xs ${
                statusMessage.type === 'error'
                  ? 'border-rose-500/30 bg-rose-500/10 text-rose-200'
                  : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200'
              }`}
            >
              {statusMessage.type === 'error' ? (
                <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />
              ) : (
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
              )}
              <span>{statusMessage.text}</span>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="h-10 rounded-xl border border-edge-strong bg-obsidian hover:bg-surface-elevated px-4 text-xs font-semibold text-zinc-200 transition-colors flex items-center gap-1.5 cursor-pointer"
              >
                <Upload className="h-3.5 w-3.5 text-violet-300" /> Import .txt File
              </button>

              {isDirty && (
                <button
                  type="button"
                  disabled={isSaving || isResetting}
                  onClick={() => {
                    setEditingContent(savedActiveContent);
                    setStatusMessage(null);
                  }}
                  className="h-10 rounded-xl border border-edge bg-charcoal hover:bg-surface-elevated px-3.5 text-xs font-semibold text-zinc-300 hover:text-white transition-colors cursor-pointer disabled:opacity-50"
                >
                  Discard Changes
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={handleSave}
              disabled={isSaving || isResetting || isFetching}
              className="h-10 rounded-xl bg-violet-600 hover:bg-violet-500 px-5 text-xs font-bold text-white shadow-lg shadow-violet-950/50 transition-colors flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
            >
              {isSaving ? (
                <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/30 border-t-white" />
              ) : (
                <>
                  <Save className="h-3.5 w-3.5" /> Save for Session
                </>
              )}
            </button>
          </div>
        </div>
      </div>

      <ConfirmDialog
        open={confirmResetOpen}
        title={`Reset ${activeFile}?`}
        description={`Remove this session's custom override for ${activeFile} and restore the read-only global default?`}
        confirmLabel="Reset to Default"
        destructive
        loading={isResetting}
        onConfirm={handleConfirmReset}
        onCancel={() => setConfirmResetOpen(false)}
      />
    </section>
  );
};
