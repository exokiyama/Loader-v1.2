import React, { useState, useEffect, useRef } from 'react';
import { api } from '../lib/api';
import {
  AlertCircle,
  CheckCircle2,
  FileText,
  HelpCircle,
  RefreshCw,
  Save,
  Upload
} from 'lucide-react';

const TEMPLATE_FILES = ['hater.txt', 'lpc.txt', 'mon.txt', 'ment.txt', 'htr.txt'] as const;

const FILE_DESCRIPTIONS: Record<string, string> = {
  'hater.txt': 'Legacy template source for hater response lines (one line per entry).',
  'lpc.txt': 'Reference text file managed for mention templates (one line per entry).',
  'mon.txt': 'Auto-reply watch target notification phrases (monitors).',
  'ment.txt': 'Recurring mention loop template phrases (ment start).',
  'htr.txt': 'Target responder phrases used for configured HTR targets.'
};

const FILE_LABELS: Record<string, string> = {
  'hater.txt': 'hater.txt',
  'lpc.txt': 'lpc.txt',
  'mon.txt': 'mon.txt',
  'ment.txt': 'ment.txt',
  'htr.txt': 'htr.txt'
};

export const TemplateFilesManager: React.FC = () => {
  const [activeFile, setActiveFile] = useState<string>('hater.txt');
  const [templates, setTemplates] = useState<Record<string, string>>({
    'hater.txt': '',
    'lpc.txt': '',
    'mon.txt': '',
    'ment.txt': '',
    'htr.txt': ''
  });
  const [editingContent, setEditingContent] = useState<string>('');
  const [isFetching, setIsFetching] = useState<boolean>(false);
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [statusMessage, setStatusMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [dragActive, setDragActive] = useState<boolean>(false);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const fetchTemplates = async () => {
    setIsFetching(true);
    setStatusMessage(null);
    try {
      const { data, error } = await api.templates.list();
      if (error || !data) {
        setStatusMessage({ type: 'error', text: error || 'Failed to load templates.' });
        return;
      }
      setTemplates(data);
      setEditingContent(data[activeFile] || '');
    } catch (err: any) {
      setStatusMessage({ type: 'error', text: err?.message || 'Failed to load templates.' });
    } finally {
      setIsFetching(false);
    }
  };

  useEffect(() => {
    fetchTemplates();
  }, []);

  useEffect(() => {
    setEditingContent(templates[activeFile] || '');
    setStatusMessage(null);
  }, [activeFile, templates]);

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
        setStatusMessage({ type: 'success', text: `Loaded "${file.name}" into editor. Click Save to persist.` });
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
    setIsSaving(true);
    setStatusMessage(null);
    try {
      const { error } = await api.templates.upload(activeFile, editingContent);
      if (error) {
        setStatusMessage({ type: 'error', text: error });
        return;
      }
      setTemplates((prev) => ({ ...prev, [activeFile]: editingContent }));
      setStatusMessage({ type: 'success', text: `${activeFile} saved successfully.` });
    } catch (err: any) {
      setStatusMessage({ type: 'error', text: err?.message || 'Failed to save template file.' });
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <section className="rounded-2xl border border-edge bg-charcoal p-5 sm:p-6 shadow-xl">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
        <div>
          <h2 className="flex items-center gap-2 text-base font-bold text-white">
            <FileText className="h-4.5 w-4.5 text-violet-400" />
            Template Files Manager
          </h2>
          <p className="mt-0.5 text-xs text-zinc-400">
            Select a template file, edit lines or import a .txt file, and save changes.
          </p>
        </div>

        <button
          type="button"
          onClick={fetchTemplates}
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
          {TEMPLATE_FILES.map((file) => (
            <button
              key={file}
              type="button"
              onClick={() => setActiveFile(file)}
              className={`flex items-center justify-between rounded-xl border px-3.5 py-2.5 text-left font-mono text-xs font-semibold transition-all cursor-pointer ${
                activeFile === file
                  ? 'border-violet-500/50 bg-violet-500/15 text-violet-200'
                  : 'border-edge bg-obsidian text-zinc-400 hover:border-edge-strong hover:text-zinc-200'
              }`}
            >
              <span className="truncate">{FILE_LABELS[file]}</span>
              <FileText className="ml-2 h-3.5 w-3.5 shrink-0 opacity-75" />
            </button>
          ))}
        </div>

        {/* Editor Area */}
        <div className="lg:col-span-9 space-y-4">
          <div className="flex items-start gap-2.5 rounded-xl border border-edge bg-obsidian p-3.5">
            <HelpCircle className="mt-0.5 h-4 w-4 shrink-0 text-violet-400" />
            <div>
              <p className="font-mono text-[10px] font-bold uppercase tracking-wider text-zinc-400">
                {activeFile}
              </p>
              <p className="mt-0.5 text-xs text-zinc-400">
                {FILE_DESCRIPTIONS[activeFile]} One phrase per line; blank lines are ignored.
              </p>
            </div>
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
              placeholder="Enter one template phrase per line..."
              rows={8}
              className="hx-scrollbar w-full resize-y rounded-xl border border-edge bg-[#06050a] p-4 font-mono text-xs leading-relaxed text-zinc-200 placeholder:text-zinc-600 focus:border-violet-500"
            />

            <div
              onDragEnter={handleDrag}
              onDragOver={handleDrag}
              onDragLeave={handleDrag}
              onDrop={handleDrop}
              className={`absolute inset-0 flex flex-col items-center justify-center rounded-xl border-2 border-dashed bg-obsidian/95 p-4 transition-all ${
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
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="h-10 rounded-xl border border-edge-strong bg-obsidian hover:bg-surface-elevated px-4 text-xs font-semibold text-zinc-200 transition-colors flex items-center gap-1.5 cursor-pointer"
            >
              <Upload className="h-3.5 w-3.5 text-violet-300" /> Import .txt File
            </button>

            <button
              type="button"
              onClick={handleSave}
              disabled={isSaving}
              className="h-10 rounded-xl bg-violet-600 hover:bg-violet-500 px-5 text-xs font-bold text-white shadow-lg shadow-violet-950/50 transition-all flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
            >
              {isSaving ? (
                <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/30 border-t-white" />
              ) : (
                <>
                  <Save className="h-3.5 w-3.5" /> Save Changes
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </section>
  );
};
