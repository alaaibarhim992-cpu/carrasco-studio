import { parseSongSeconds } from '../core/ai/songArranger';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bot,
  CheckCircle2,
  Cpu,
  Globe,
  Loader2,
  Redo2,
  Send,
  Settings,
  Sliders,
  Sparkles,
  Square,
  Trash2,
  Undo2,
  Wand2,
  XCircle,
} from 'lucide-react';
import { getAiClientSnapshot, subscribeAiClientState } from '../core/ai/aiClient';
import {
  OFFLINE_RULES_LABEL_AR,
  OFFLINE_RULES_LABEL_EN,
  requestStudioAssistantProposal,
  shouldAttachStructuredProposal,
  streamStudioAssistantChatTurn,
} from '../core/ai/assistantEngine';
import {
  BEAT_GENRE_DEFAULTS,
  generateBeatArrangement,
  SELECTABLE_BEAT_GENRES,
} from '../core/ai/beatGenerator';
import { buildProjectContextSnapshot } from '../core/ai/contextManager';
import {
  AIChatMessage,
  AIProposal,
  AIProviderId,
  AITask,
  BeatGenre,
  BeatMood,
} from '../core/types';
import { NOTE_NAMES, ScaleId, SCALES } from '../core/musicTheory';
import { Language, ProjectState } from '../core/types';
import { NumericDraftInput } from './NumericDraftInput';

const CHAT_STORAGE_PREFIX = 'carrasco-ai-chat-v1:';
const MAX_CHAT_HISTORY = 40;

interface AIAssistantViewProps {
  project: ProjectState;
  lang: Language;
  provider: AIProviderId;
  onOpenAiSettings?: () => void;
  canUndo?: boolean;
  canRedo?: boolean;
  onUndo?: () => void;
  onRedo?: () => void;
  tasks: AITask[];
  activeTask: AITask | null;
  onCancelTask: (id: string) => void;
  runTask: <T>(
    meta: {
      title: string;
      titleAr: string;
      category: AITask['category'];
      provider: AIProviderId;
    },
    executor: (ctx: {
      signal: AbortSignal;
      updateProgress: (pct: number) => void;
    }) => Promise<T>
  ) => Promise<
    { ok: true; data: T; taskId: string } | { ok: false; cancelled?: boolean; error: string; taskId: string }
  >;
  onApproveProposal: (proposal: AIProposal) => void;
  onOpenWorkspace: (tab: 'playlist' | 'pianoroll' | 'sequencer' | 'mixer') => void;
}

const QUICK_PROMPTS = [
  { ar: 'اصنع لي بيت أولد سكول 90 BPM', en: 'Make an old school 90 BPM beat' },
  { ar: 'اعمل لحن حزين على مقام الكرد', en: 'Compose a sad Kurd melody' },
  { ar: 'أضف كوردات عود دافئة للمشروع', en: 'Add warm chord progression' },
  { ar: 'أضف ريفيرب على المسار الرئيسي', en: 'Add studio reverb to Lead track' },
  { ar: 'حسن المكس العام والماستر', en: 'Improve mix clarity & master chain' },
  { ar: 'لماذا يتضارب الكيك مع البيس؟', en: 'Why do kick and 808 clash?' },
];

function loadChatHistory(projectId: string): AIChatMessage[] {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return [];
    const raw = window.localStorage.getItem(`${CHAT_STORAGE_PREFIX}${projectId}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (m): m is AIChatMessage =>
          Boolean(m && typeof m === 'object' && typeof m.id === 'string' && typeof m.text === 'string')
      )
      .map((m) => ({ ...m, streaming: false }))
      .slice(-MAX_CHAT_HISTORY);
  } catch {
    return [];
  }
}

function saveChatHistory(projectId: string, messages: AIChatMessage[]): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(
      `${CHAT_STORAGE_PREFIX}${projectId}`,
      JSON.stringify(messages.slice(-MAX_CHAT_HISTORY).map((m) => ({ ...m, streaming: false })))
    );
  } catch {
    // ignore quota errors
  }
}

export const AIAssistantView: React.FC<AIAssistantViewProps> = React.memo(({
  project,
  lang,
  provider,
  onOpenAiSettings,
  canUndo = false,
  canRedo = false,
  onUndo,
  onRedo,
  tasks,
  onApproveProposal,
  onOpenWorkspace,
}) => {
  const [prompt, setPrompt] = useState('');
  const [messages, setMessages] = useState<AIChatMessage[]>(() => loadChatHistory(project.id));
  const [proposals, setProposals] = useState<AIProposal[]>([]);
  const [isStreaming, setIsStreaming] = useState(false);
  const [isCreatingProposal, setIsCreatingProposal] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [aiClientSnap, setAiClientSnap] = useState(() => getAiClientSnapshot());

  const abortRef = useRef<AbortController | null>(null);
  const chatBottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => subscribeAiClientState(() => setAiClientSnap(getAiClientSnapshot())), []);

  useEffect(() => {
    setMessages(loadChatHistory(project.id));
  }, [project.id]);

  useEffect(() => {
    saveChatHistory(project.id, messages);
  }, [project.id, messages]);

  useEffect(() => {
    chatBottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [messages.length, isStreaming]);

  useEffect(() => () => abortRef.current?.abort(), []);

  const context = useMemo(() => buildProjectContextSnapshot(project), [project]);
  const scaleName = SCALES.find((s) => s.id === context.estimatedScaleId)?.name ?? context.estimatedScaleId;

  const handleStopStreaming = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setIsStreaming(false);
    setMessages((prev) =>
      prev.map((m) => (m.streaming ? { ...m, streaming: false, cancelled: true } : m))
    );
  };

  const handleCreateProposalForPrompt = async (promptText: string, linkToMessageId?: string) => {
    if (!promptText.trim() || isCreatingProposal) return;
    setIsCreatingProposal(true);
    try {
      const prop = await requestStudioAssistantProposal({
        prompt: promptText,
        messages: messages.map((m) => ({ role: m.role, text: m.text })),
        provider,
        project,
        context,
        lang,
      });
      const songSeconds = parseSongSeconds(promptText);
      for (const action of prop.actions) {
        if (action.kind === 'add-beat-arrangement') action.beat.songSeconds = songSeconds;
      }
      setProposals((prev) => [prop, ...prev]);
      if (linkToMessageId) {
        setMessages((prev) =>
          prev.map((m) => (m.id === linkToMessageId ? { ...m, proposalId: prop.id } : m))
        );
      }
    } catch (err) {
      if (!(err instanceof DOMException && err.name === 'AbortError')) {
        setErrorMsg(err instanceof Error ? err.message : 'Unable to create action proposal');
      }
    } finally {
      setIsCreatingProposal(false);
    }
  };

  const handleSubmit = async (customText?: string, forceActionProposal = false) => {
    const text = (customText ?? prompt).trim();
    if (!text || isStreaming) return;
    setErrorMsg('');

    const userMsg: AIChatMessage = {
      id: `msg-u-${Date.now().toString(36)}`,
      role: 'user',
      text,
      timestamp: Date.now(),
    };
    const assistantMsgId = `msg-a-${(Date.now() + 1).toString(36)}`;
    const placeholderAssistant: AIChatMessage = {
      id: assistantMsgId,
      role: 'assistant',
      text: '',
      timestamp: Date.now(),
      streaming: true,
    };

    const historyForTurn = [...messages, userMsg].slice(-16);
    setMessages((prev) => [...prev, userMsg, placeholderAssistant].slice(-MAX_CHAT_HISTORY));
    if (!customText) setPrompt('');

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setIsStreaming(true);

    try {
      const turnRes = await streamStudioAssistantChatTurn({
        messages: historyForTurn.map((m) => ({ role: m.role, text: m.text })),
        context,
        lang,
        signal: controller.signal,
        onToken: (token) => {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantMsgId ? { ...m, text: m.text + token } : m
            )
          );
        },
      });

      setMessages((prev) =>
        prev.map((m) =>
          m.id === assistantMsgId
            ? {
                ...m,
                text: m.text || turnRes.text,
                streaming: false,
                cancelled: turnRes.cancelled,
                source: turnRes.source,
                sourceLabel: turnRes.sourceLabel,
                modelId: turnRes.modelId,
              }
            : m
        )
      );

      if (!turnRes.cancelled && (forceActionProposal || shouldAttachStructuredProposal(text))) {
        await handleCreateProposalForPrompt(text, assistantMsgId);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Assistant request failed';
      setErrorMsg(msg);
      setMessages((prev) =>
        prev.filter((m) => !(m.id === assistantMsgId && !m.text.trim()))
      );
    } finally {
      setIsStreaming(false);
    }
  };

  const handleUpdateEditableProposal = (
    propId: string,
    patch: Partial<NonNullable<AIProposal['editableConfig']>>
  ) => {
    setProposals((prev) =>
      prev.map((p) => {
        if (p.id !== propId || !p.editableConfig) return p;
        const nextCfg = { ...p.editableConfig, ...patch };
        const beat = generateBeatArrangement(nextCfg);
        const previous = p.actions.find((a) => a.kind === 'add-beat-arrangement');
        if (previous?.kind === 'add-beat-arrangement') beat.songSeconds = previous.beat.songSeconds;
        return {
          ...p,
          editableConfig: nextCfg,
          actions: [
            { kind: 'set-bpm', bpm: nextCfg.bpm },
            { kind: 'add-beat-arrangement', beat, replaceExistingPattern: false },
          ],
        };
      })
    );
  };

  const handleUpdateProposalBpm = (propId: string, bpm: number) => {
    setProposals((prev) =>
      prev.map((p) => {
        if (p.id !== propId) return p;
        const safeBpm = Math.max(40, Math.min(300, Math.round(bpm) || 120));
        return {
          ...p,
          actions: p.actions.map((act) =>
            act.kind === 'set-bpm' ? { ...act, bpm: safeBpm } : act
          ),
        };
      })
    );
  };

  const clearChat = () => {
    abortRef.current?.abort();
    setIsStreaming(false);
    setMessages([]);
    setProposals([]);
    setErrorMsg('');
  };

  return (
    <div
      className="flex-1 h-full min-h-0 overflow-y-auto studio-scroll bg-[var(--studio-bg)] p-3 md:p-4 space-y-4"
      data-testid="ai-assistant-view"
    >
      {/* Header + Mode + Undo/Redo + Context Summary */}
      <div className="rounded-xl border border-[var(--studio-border)] bg-[var(--studio-surface)] studio-hw-card p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div>
            <h2 className="text-sm font-bold text-[var(--studio-text-strong)] flex items-center gap-2">
              <Bot className="w-4 h-4 text-[var(--studio-teal-text)]" />
              <span>
                {lang === 'ar'
                  ? 'مساعد الإنتاج الموسيقي الذكي — عربي / إنجليزي'
                  : 'AI Music Assistant — Bilingual Studio Copilot'}
              </span>
            </h2>
            <p className="text-xs text-[var(--studio-text-muted)] mt-0.5">
              {lang === 'ar'
                ? 'محادثة مباشرة متعددة الأدوار تفهم سياق مشروعك وتقترح تعديلات حقيقية بموافقتك.'
                : 'Multi-turn streaming copilot reading your DAW MIDI/FX context and proposing edits for approval.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {(onUndo || onRedo) && (
              <div className="inline-flex items-center gap-1 mr-1">
                <button
                  type="button"
                  data-testid="ai-assistant-undo"
                  disabled={!canUndo}
                  onClick={onUndo}
                  title="Undo"
                  className="h-8 px-2 rounded-md bg-[var(--studio-well-bg)] hover:bg-[var(--studio-hover)] border border-[var(--studio-border)] text-xs text-[var(--studio-text-strong)] disabled:opacity-40 flex items-center gap-1"
                >
                  <Undo2 className="w-3.5 h-3.5" />
                  <span>{lang === 'ar' ? 'تراجع' : 'Undo'}</span>
                </button>
                <button
                  type="button"
                  data-testid="ai-assistant-redo"
                  disabled={!canRedo}
                  onClick={onRedo}
                  title="Redo"
                  className="h-8 px-2 rounded-md bg-[var(--studio-well-bg)] hover:bg-[var(--studio-hover)] border border-[var(--studio-border)] text-xs text-[var(--studio-text-strong)] disabled:opacity-40 flex items-center gap-1"
                >
                  <Redo2 className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            <span
              data-testid="ai-assistant-mode-badge"
              className={`h-8 px-2.5 rounded-md border text-[11px] font-mono flex items-center gap-1.5 ${
                aiClientSnap.settings.mode === 'offline'
                  ? 'border-[var(--studio-teal-border)] bg-[var(--studio-teal-tint)] text-[var(--studio-teal-text)]'
                  : 'border-[var(--studio-accent-border)] bg-[var(--studio-violet-tint)] text-[var(--studio-violet-light)]'
              }`}
            >
              {aiClientSnap.settings.mode === 'offline' ? (
                <Cpu className="w-3.5 h-3.5" />
              ) : (
                <Globe className="w-3.5 h-3.5" />
              )}
              <span>
                {aiClientSnap.settings.mode === 'offline'
                  ? lang === 'ar'
                    ? 'Offline فقط'
                    : 'Offline only'
                  : aiClientSnap.settings.mode === 'online'
                  ? `Online · ${aiClientSnap.health.modelId}`
                  : aiClientSnap.onlineDetected
                  ? `Auto · ${aiClientSnap.health.modelId}`
                  : lang === 'ar'
                  ? 'Auto · محلي'
                  : 'Auto · Offline'}
              </span>
            </span>

            {onOpenAiSettings && (
              <button
                type="button"
                data-testid="ai-assistant-open-settings"
                onClick={onOpenAiSettings}
                className="h-8 px-2.5 rounded-md bg-[var(--studio-well-bg)] hover:bg-[var(--studio-hover)] border border-[var(--studio-border)] text-[11px] font-semibold text-[var(--studio-text-strong)] flex items-center gap-1.5"
              >
                <Settings className="w-3.5 h-3.5 text-[var(--studio-teal-text)]" />
                <span>{lang === 'ar' ? 'إعدادات AI' : 'Settings > AI'}</span>
              </button>
            )}

            {messages.length > 0 && (
              <button
                type="button"
                data-testid="ai-assistant-clear-chat"
                onClick={clearChat}
                className="h-8 px-2 rounded-md bg-[var(--studio-well-bg)] hover:bg-[var(--studio-rec-bg)] border border-[var(--studio-border)] text-[11px] text-[var(--studio-text-muted)] hover:text-[var(--studio-rec-text)] flex items-center gap-1"
                title={lang === 'ar' ? 'مسح المحادثة' : 'Clear chat'}
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Active Project Context Summary (No audio payloads) */}
        <div className="rounded-lg bg-[var(--studio-well-bg)] border border-[var(--studio-border)] p-2.5 text-[11px] font-mono text-[var(--studio-text-secondary)] flex flex-wrap items-center gap-x-4 gap-y-1">
          <span>
            BPM: <strong className="text-[var(--studio-text-strong)]">{context.bpm}</strong>
          </span>
          <span>
            Key: <strong className="text-[var(--studio-teal-text)]">{NOTE_NAMES[context.estimatedRoot]} {scaleName}</strong>
          </span>
          <span>
            Tracks: <strong className="text-[var(--studio-text-strong)]">{context.trackCount}</strong>
          </span>
          <span>
            MIDI: <strong className="text-[var(--studio-blue-text)]">{context.totalMidiNotes}</strong>
          </span>
          {context.detectedChords && context.detectedChords.length > 0 && (
            <span>
              Chords: <strong className="text-[var(--studio-violet-light)]">{context.detectedChords.slice(0, 4).join(' - ')}</strong>
            </span>
          )}
          {(context.masterEffectTypes?.length ?? 0) > 0 && (
            <span>
              Master FX: <strong className="text-[var(--studio-teal-text)]">{context.masterEffectTypes!.join(', ')}</strong>
            </span>
          )}
        </div>

        {/* Conversation Thread with Live Streaming */}
        <div
          data-testid="ai-assistant-chat-thread"
          className="rounded-xl border border-[var(--studio-border)] bg-[var(--studio-well-bg)] p-3 max-h-[280px] overflow-y-auto studio-scroll space-y-2.5"
        >
          {messages.length === 0 ? (
            <div className="py-5 text-center space-y-1.5">
              <Sparkles className="w-5 h-5 text-[var(--studio-violet-light)] mx-auto" />
              <div className="text-xs font-semibold text-[var(--studio-text-strong)]">
                {lang === 'ar'
                  ? 'اسأل عن المقامات والتوزيع والمكس، أو اطلب تعديلاً مباشراً للمشروع'
                  : 'Ask about arrangement, Maqam theory, & mixing — or request live DAW edits'}
              </div>
              <p className="text-[11px] text-[var(--studio-text-muted)]">
                {lang === 'ar'
                  ? 'المحفوظات تُخزن محلياً على هذا الجهاز ولا يُرسل أي ملف صوتي خام.'
                  : 'Chat history persists locally; only compact project MIDI/FX metadata is shared.'}
              </p>
            </div>
          ) : (
            messages.map((msg) => (
              <div
                key={msg.id}
                data-testid={msg.role === 'assistant' ? 'ai-chat-msg-assistant' : 'ai-chat-msg-user'}
                className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
              >
                <div
                  className={`max-w-[90%] rounded-xl px-3 py-2 text-xs leading-relaxed border ${
                    msg.role === 'user'
                      ? 'bg-[var(--studio-violet-tint)] border-[var(--studio-accent-border)] text-[var(--studio-text-strong)]'
                      : 'bg-[var(--studio-surface)] border-[var(--studio-border)] text-[var(--studio-text-secondary)]'
                  }`}
                >
                  {msg.role === 'assistant' && (
                    <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                      <span
                        className={`text-[10px] font-mono ${
                          msg.source === 'online-ai'
                            ? 'text-[var(--studio-violet-light)]'
                            : 'text-[var(--studio-teal-text)]'
                        }`}
                      >
                        {msg.streaming
                          ? lang === 'ar'
                            ? 'جاري الكتابة المباشرة...'
                            : 'Streaming...'
                          : msg.sourceLabel ||
                            (msg.source === 'online-ai'
                              ? `Gemini (${msg.modelId ?? 'cloud'})`
                              : lang === 'ar'
                              ? OFFLINE_RULES_LABEL_AR
                              : OFFLINE_RULES_LABEL_EN)}
                      </span>
                      {msg.cancelled && (
                        <span className="text-[10px] font-mono text-[var(--studio-amber-text)]">
                          {lang === 'ar' ? 'تم الإيقاف' : 'Stopped'}
                        </span>
                      )}
                    </div>
                  )}
                  <div dir="auto" className="whitespace-pre-wrap break-words">
                    {msg.text || (msg.streaming ? '▍' : '')}
                  </div>
                </div>
              </div>
            ))
          )}
          <div ref={chatBottomRef} />
        </div>

        {/* Prompt Form + Stop Button */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleSubmit();
          }}
          className="flex flex-col sm:flex-row gap-2"
        >
          <input
            type="text"
            dir="auto"
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder={
              lang === 'ar'
                ? 'اطلب أي شيء: اصنع لي بيت، أضف ريفيرب على التراك، أو اسأل عن الكوردات...'
                : 'Ask anything: Add reverb to Lead track, Make a 90 BPM beat, or ask music theory...'
            }
            aria-label="AI Assistant Prompt"
            data-testid="ai-assistant-input"
            className="flex-1 h-11 rounded-xl bg-[var(--studio-well-bg)] border border-[var(--studio-border)] px-3.5 text-sm text-[var(--studio-text-strong)] placeholder:text-[var(--studio-text-muted)] focus:border-[var(--studio-teal)] focus:outline-none"
          />
          {isStreaming ? (
            <button
              type="button"
              onClick={handleStopStreaming}
              data-testid="ai-assistant-stop"
              className="h-11 px-5 rounded-xl bg-[var(--studio-rec-bg)] hover:opacity-90 border border-[var(--studio-rec)]/50 text-xs font-bold text-[var(--studio-rec-text)] flex items-center justify-center gap-2 shrink-0"
            >
              <Square className="w-3.5 h-3.5 fill-current" />
              <span>{lang === 'ar' ? 'إيقاف' : 'Stop'}</span>
            </button>
          ) : (
            <div className="flex gap-1.5 shrink-0">
              <button
                type="submit"
                disabled={!prompt.trim() || isCreatingProposal}
                data-testid="ai-assistant-send"
                className="h-11 px-4 rounded-xl studio-btn-primary disabled:opacity-45 text-xs font-bold flex items-center justify-center gap-2"
              >
                {isCreatingProposal ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                <span>{lang === 'ar' ? 'إرسال' : 'Send'}</span>
              </button>
              <button
                type="button"
                disabled={!prompt.trim() || isCreatingProposal}
                data-testid="ai-assistant-propose-btn"
                onClick={() => void handleSubmit(undefined, true)}
                title={lang === 'ar' ? 'اقتراح تعديل عملي على المشروع' : 'Ask & Propose DAW Action'}
                className="h-11 px-3 rounded-xl bg-[var(--studio-elevated)] hover:bg-[var(--studio-violet-tint)] border border-[var(--studio-border)] disabled:opacity-45 text-xs font-semibold text-[var(--studio-text-strong)] flex items-center gap-1.5"
              >
                <Wand2 className="w-3.5 h-3.5 text-[var(--studio-violet-light)]" />
                <span>{lang === 'ar' ? 'اقترح تعديلاً' : 'Propose Edit'}</span>
              </button>
            </div>
          )}
        </form>

        {/* Quick Prompts */}
        <div className="flex flex-wrap gap-1.5">
          {QUICK_PROMPTS.map((qp, idx) => {
            const label = lang === 'ar' ? qp.ar : qp.en;
            return (
              <button
                key={idx}
                type="button"
                disabled={isStreaming}
                onClick={() => void handleSubmit(label)}
                className="px-2.5 py-1.5 rounded-lg bg-[var(--studio-elevated)] hover:bg-[var(--studio-violet-tint)] border border-[var(--studio-border)] text-[11px] text-[var(--studio-text-secondary)] transition-colors disabled:opacity-50"
              >
                {label}
              </button>
            );
          })}
        </div>

        {errorMsg && (
          <div
            role="alert"
            data-testid="ai-assistant-error"
            className="rounded-lg border border-[var(--studio-rec)]/50 bg-[var(--studio-rec-bg)] p-3 text-xs text-[var(--studio-rec-text)]"
          >
            {errorMsg}
          </div>
        )}
      </div>

      {/* Proposals List with Approve / Modify / Reject + Undo/Redo */}
      {proposals.length > 0 && (
        <div className="space-y-3">
          {proposals.map((prop) => {
            const hasEditableBpm = prop.actions.some((a) => a.kind === 'set-bpm') || Boolean(prop.editableConfig);
            const isEditing = editingId === prop.id && hasEditableBpm;
            const currentBpmAction = prop.actions.find((a) => a.kind === 'set-bpm');
            return (
              <div
                key={prop.id}
                data-testid="ai-proposal-card"
                className={`rounded-xl border p-4 space-y-3 studio-hw-card ${
                  prop.status === 'approved'
                    ? 'border-[var(--studio-teal-border)] bg-[var(--studio-surface)]'
                    : prop.status === 'rejected'
                    ? 'border-[var(--studio-border)] bg-[var(--studio-surface)] opacity-60'
                    : 'border-[var(--studio-accent-border)] bg-[var(--studio-surface)]'
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div
                      className={`text-[11px] font-mono ${
                        prop.source === 'online-ai'
                          ? 'text-[var(--studio-violet-light)]'
                          : 'text-[var(--studio-teal-text)]'
                      }`}
                    >
                      {prop.modelLabel}
                    </div>
                    <h3 className="text-sm font-bold text-[var(--studio-text-strong)] mt-0.5">
                      {lang === 'ar' ? prop.titleAr : prop.title}
                    </h3>
                    <p className="text-xs text-[var(--studio-text-secondary)] mt-1 leading-relaxed">
                      {lang === 'ar' ? prop.summaryAr : prop.summary}
                    </p>
                  </div>
                  <span
                    className={`px-2.5 py-1 rounded-md text-[11px] font-bold uppercase ${
                      prop.status === 'approved'
                        ? 'bg-[var(--studio-teal-tint)] text-[var(--studio-teal-text)]'
                        : prop.status === 'rejected'
                        ? 'bg-[var(--studio-elevated)] text-[var(--studio-text-muted)]'
                        : 'bg-[var(--studio-secondary-tint)] text-[var(--studio-amber-text)]'
                    }`}
                  >
                    {prop.status}
                  </span>
                </div>

                {/* Inline Modification Controls */}
                {isEditing && (
                  <div className="rounded-lg border border-[var(--studio-border)] bg-[var(--studio-well-bg)] p-3 grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    {prop.editableConfig ? (
                      <>
                        <label className="text-[11px] text-[var(--studio-text-secondary)]">
                          Genre
                          <select
                            value={prop.editableConfig.genre}
                            onChange={(e) =>
                              handleUpdateEditableProposal(prop.id, {
                                genre: e.target.value as BeatGenre,
                              })
                            }
                            className="mt-1 w-full h-8 rounded bg-[var(--studio-elevated)] border border-[var(--studio-border)] px-2 text-xs text-[var(--studio-text-strong)]"
                          >
                            {SELECTABLE_BEAT_GENRES.map((g) => (
                              <option key={g} value={g}>
                                {BEAT_GENRE_DEFAULTS[g].label}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label className="text-[11px] text-[var(--studio-text-secondary)]">
                          BPM
                          <NumericDraftInput
                            min={40}
                            max={240}
                            value={prop.editableConfig.bpm}
                            ariaLabel="Proposal BPM"
                            onCommit={(nextBpm) =>
                              handleUpdateEditableProposal(prop.id, {
                                bpm: nextBpm,
                              })
                            }
                            className="mt-1 w-full h-8 rounded bg-[var(--studio-elevated)] border border-[var(--studio-border)] px-2 font-mono text-xs text-[var(--studio-text-strong)]"
                          />
                        </label>
                        <label className="text-[11px] text-[var(--studio-text-secondary)]">
                          Scale / Maqam
                          <select
                            value={prop.editableConfig.scaleId}
                            onChange={(e) =>
                              handleUpdateEditableProposal(prop.id, {
                                scaleId: e.target.value as ScaleId,
                              })
                            }
                            className="mt-1 w-full h-8 rounded bg-[var(--studio-elevated)] border border-[var(--studio-border)] px-2 text-xs text-[var(--studio-text-strong)]"
                          >
                            {SCALES.filter((s) => s.id !== 'chromatic').map((s) => (
                              <option key={s.id} value={s.id}>
                                {lang === 'ar' ? s.nameAr : s.name}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label className="text-[11px] text-[var(--studio-text-secondary)]">
                          Mood
                          <select
                            value={prop.editableConfig.mood}
                            onChange={(e) =>
                              handleUpdateEditableProposal(prop.id, {
                                mood: e.target.value as BeatMood,
                              })
                            }
                            className="mt-1 w-full h-8 rounded bg-[var(--studio-elevated)] border border-[var(--studio-border)] px-2 text-xs text-[var(--studio-text-strong)]"
                          >
                            <option value="dark">Dark</option>
                            <option value="sad">Sad</option>
                            <option value="energetic">Energetic</option>
                            <option value="chill">Chill</option>
                            <option value="epic">Epic</option>
                          </select>
                        </label>
                      </>
                    ) : (
                      currentBpmAction &&
                      currentBpmAction.kind === 'set-bpm' && (
                        <label className="text-[11px] text-[var(--studio-text-secondary)]">
                          BPM
                          <NumericDraftInput
                            min={40}
                            max={300}
                            value={currentBpmAction.bpm}
                            ariaLabel="Proposal Set BPM"
                            onCommit={(nextBpm) => handleUpdateProposalBpm(prop.id, nextBpm)}
                            className="mt-1 w-full h-8 rounded bg-[var(--studio-elevated)] border border-[var(--studio-border)] px-2 font-mono text-xs text-[var(--studio-text-strong)]"
                          />
                        </label>
                      )
                    )}
                  </div>
                )}

                {/* Action Summary Tags */}
                <div className="flex flex-wrap gap-1.5 text-[11px] font-mono">
                  {prop.actions.map((act, idx) => (
                    <span
                      key={idx}
                      className="px-2 py-1 rounded bg-[var(--studio-well-bg)] border border-[var(--studio-border)] text-[var(--studio-text-secondary)]"
                    >
                      {act.kind === 'set-bpm' && `BPM → ${act.bpm}`}
                      {act.kind === 'add-beat-arrangement' &&
                        `Beat + MIDI (${act.beat.config.bars} bars)`}
                      {act.kind === 'add-midi-layer' &&
                        `+${act.trackName} (${act.instrument} · ${act.notes.length} notes)`}
                      {act.kind === 'update-track-effects' &&
                        `FX → ${act.trackName} (${act.effects.map((f) => f.type).join(', ')})`}
                      {act.kind === 'update-master-effects' &&
                        `Master Chain (${act.effects.length} FX)`}
                      {act.kind === 'update-mixer' &&
                        `Mixer (${act.changes.map((c) => c.trackName).join(', ')})`}
                    </span>
                  ))}
                </div>

                {/* Tips */}
                <ul className="space-y-1 text-[11px] text-[var(--studio-text-muted)] list-disc list-inside">
                  {(lang === 'ar' ? prop.tipsAr : prop.tips).map((tip, i) => (
                    <li key={i}>{tip}</li>
                  ))}
                </ul>

                {/* Approve / Modify / Reject / Undo Buttons */}
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  {prop.status === 'pending' && (
                    <>
                      <button
                        type="button"
                        data-testid="ai-proposal-approve"
                        onClick={() => {
                          onApproveProposal(prop);
                          setProposals((prev) =>
                            prev.map((p) => (p.id === prop.id ? { ...p, status: 'approved' } : p))
                          );
                        }}
                        className="h-9 px-4 rounded-lg bg-[var(--studio-teal)] hover:brightness-110 text-[var(--studio-teal-contrast)] text-xs font-bold flex items-center gap-1.5"
                      >
                        <CheckCircle2 className="w-4 h-4" />
                        <span>{lang === 'ar' ? 'موافقة وتطبيق' : 'Approve & Apply'}</span>
                      </button>

                      {hasEditableBpm && (
                        <button
                          type="button"
                          onClick={() => setEditingId(isEditing ? null : prop.id)}
                          className="h-9 px-3 rounded-lg bg-[var(--studio-elevated)] hover:bg-[var(--studio-hover)] border border-[var(--studio-border)] text-xs font-semibold text-[var(--studio-text-strong)] flex items-center gap-1.5"
                        >
                          <Sliders className="w-3.5 h-3.5 text-[var(--studio-blue-text)]" />
                          <span>{lang === 'ar' ? 'تعديل قبل التطبيق' : 'Modify'}</span>
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() =>
                          setProposals((prev) =>
                            prev.map((p) => (p.id === prop.id ? { ...p, status: 'rejected' } : p))
                          )
                        }
                        className="h-9 px-3 rounded-lg bg-[var(--studio-rec-bg)] hover:opacity-90 text-xs font-semibold text-[var(--studio-rec-text)] flex items-center gap-1.5"
                      >
                        <XCircle className="w-3.5 h-3.5" />
                        <span>{lang === 'ar' ? 'رفض' : 'Reject'}</span>
                      </button>
                    </>
                  )}

                  {prop.status === 'approved' && (
                    <>
                      <button
                        type="button"
                        onClick={() => onOpenWorkspace('pianoroll')}
                        className="h-8 px-3 rounded-lg studio-btn-primary text-xs font-semibold"
                      >
                        {lang === 'ar' ? 'تعديل في Piano Roll' : 'Open Piano Roll'}
                      </button>
                      <button
                        type="button"
                        onClick={() => onOpenWorkspace('mixer')}
                        className="h-8 px-3 rounded-lg bg-[var(--studio-elevated)] hover:bg-[var(--studio-hover)] border border-[var(--studio-border)] text-xs font-semibold text-[var(--studio-text-secondary)]"
                      >
                        {lang === 'ar' ? 'فتح الميكسر' : 'Open Mixer'}
                      </button>
                      {onUndo && (
                        <button
                          type="button"
                          disabled={!canUndo}
                          onClick={onUndo}
                          className="h-8 px-2.5 rounded-lg bg-[var(--studio-well-bg)] hover:bg-[var(--studio-hover)] border border-[var(--studio-border)] text-xs text-[var(--studio-text-strong)] disabled:opacity-40 flex items-center gap-1"
                        >
                          <Undo2 className="w-3.5 h-3.5" />
                          <span>{lang === 'ar' ? 'تراجع' : 'Undo'}</span>
                        </button>
                      )}
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Recent Task Queue Log */}
      {tasks.length > 0 && (
        <div className="rounded-xl border border-[var(--studio-border)] bg-[var(--studio-surface)] p-3 space-y-1.5">
          <div className="text-[11px] font-mono uppercase text-[var(--studio-text-muted)]">AI Task Queue Log</div>
          {tasks.slice(0, 4).map((tk) => (
            <div key={tk.id} className="flex items-center justify-between text-xs text-[var(--studio-text-secondary)]">
              <span className="truncate">{lang === 'ar' ? tk.titleAr : tk.title}</span>
              <span className="font-mono text-[11px] text-[var(--studio-teal-text)]">{tk.status}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
});
