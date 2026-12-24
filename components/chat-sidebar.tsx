'use client';
import { useEffect, useRef, type ReactNode } from 'react';
import {
  Film,
  Image as ImageIcon,
  LoaderCircle,
  Paperclip,
  SendHorizontal,
  Square,
  MessageSquareText,
  Trash2,
  Workflow,
  X,
} from 'lucide-react';
import { Button } from './ui/button';
import { Textarea } from './ui/textarea';
import {
  PrimitiveChatReply,
  usePrimitiveChat,
  type ChatTurn,
} from './primitive-chat';
import {
  MAX_MODELING_REFERENCES,
  type ModelingReference,
} from '@/lib/reference-media';
import type { PrimitiveChatContext } from '@/lib/primitive-canvas-context';
import { isPatternRequest } from '@/lib/pattern-design';

type ChatSidebarProps = {
  primitiveContext: PrimitiveChatContext | null;
  onStartGuide: () => void;
  onPattern?: (input: string) => void;
  appendPrimitive: (turns: ChatTurn[]) => void;
  headerActions: ReactNode;
  sessions: { id: string; title: string }[];
  activeSessionId: string;
  onNewSession: () => void | Promise<void>;
  onSelectSession: (id: string) => void;
  onDeleteSession: (id: string) => void;
  sessionsReady: boolean;
  storageWarning: boolean;
  messages: ChatTurn[];
  prompt: string;
  setPrompt: (value: string) => void;
  sessionBusy: boolean;
  turnCount: number;
  maxTurns?: number;
  language: 'zh' | 'en';
  welcome?: ReactNode;
  platform?: {
    generationSelector: ReactNode;
    interfaceMode: boolean;
    running: boolean;
    routing: boolean;
    executionTrace: string;
    logs: { tone: string; time: string; text: string }[];
    stopJob: () => Promise<void>;
    references: ModelingReference[];
    referenceBusy: boolean;
    onAddReferences: (files: File[]) => void | Promise<void>;
    onRemoveReference: (id: string) => void;
    onSetReferenceIntent: (
      id: string,
      intent: ModelingReference['intent'],
    ) => void;
    previewOnly: boolean;
    submit: () => void;
    selectedCount: number;
    jobId: string;
  };
};

export function ChatSidebar({
  primitiveContext,
  onStartGuide,
  onPattern,
  appendPrimitive,
  headerActions,
  sessions,
  activeSessionId,
  onNewSession,
  onDeleteSession,
  onSelectSession,
  sessionsReady,
  storageWarning,
  messages,
  prompt,
  setPrompt,
  sessionBusy,
  turnCount,
  maxTurns,
  language,
  welcome,
  platform,
}: ChatSidebarProps) {
  const {
    generationSelector,
    interfaceMode = false,
    executionTrace = '',
    stopJob,
    running = false,
    routing = false,
    references = [],
    referenceBusy = false,
    onAddReferences,
    onRemoveReference,
    onSetReferenceIntent,
    previewOnly = false,
    submit,
    logs = [],
    selectedCount = 0,
    jobId = '',
  } = platform ?? {};
  const local = !platform;
  const canDesign =
    !!onPattern &&
    !interfaceMode &&
    !previewOnly &&
    !references.length &&
    !referenceBusy;
  const patternRequest =
    canDesign &&
    (isPatternRequest(prompt, !!primitiveContext) ||
      (local && !primitiveContext));
  const limitReached = !!maxTurns && turnCount >= maxTurns;
  const assistant = usePrimitiveChat(
    primitiveContext,
    activeSessionId,
    language,
    messages,
    prompt,
    setPrompt,
    appendPrimitive,
    local,
  );
  const sendRequest = () => {
    if (patternRequest && !primitiveContext?.draft) onPattern?.(prompt.trim());
    else if (primitiveContext) void assistant.send();
    else submit?.();
  };
  const selectedNames = primitiveContext?.model.parts
    .filter((p) => primitiveContext.ids.includes(p.id))
    .map((p) => p.name);
  const targetName =
    primitiveContext &&
    [
      primitiveContext.model.name,
      primitiveContext.groupName || selectedNames?.join('、'),
    ]
      .filter(Boolean)
      .join(' / ');
  const pendingReply =
    messages.at(-1)?.role === 'assistant' ? assistant.reply : undefined;
  const transcript = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (messages.length && transcript.current)
      transcript.current.scrollTop = transcript.current.scrollHeight;
  }, [pendingReply, messages.length]);
  const referenceInput = useRef<HTMLInputElement>(null);
  const lastLog = logs.at(-1);
  return (
    <aside
      id={local ? undefined : 'studio-chat'}
      className="studio-chat flex size-full min-h-0 min-w-0 flex-col overflow-hidden bg-[var(--panel)]"
      aria-label={language === 'zh' ? 'Adify对话侧栏' : 'Adify chat sidebar'}
      data-primitive-chat={primitiveContext?.projectId}
    >
      <div className="chat-title flex h-12 shrink-0 items-center justify-between gap-2 border-b border-[var(--line)] px-3">
        <h2 className="flex items-center gap-2 text-xs font-medium text-[var(--signal)]">
          <MessageSquareText size={15} aria-hidden="true" />
          {interfaceMode
            ? language === 'zh'
              ? '界面对话'
              : 'UI chat'
            : language === 'zh'
              ? '建模对话'
              : 'Modeling chat'}
          {(running || assistant.waiting || assistant.applying) && (
            <LoaderCircle className="size-3 animate-spin" />
          )}
        </h2>
        {headerActions}
      </div>

      {primitiveContext ? (
        <p
          className="chat-target truncate border-b border-[var(--line)] px-3 py-2 text-xs"
          title={targetName || ''}
        >
          <span>{language === 'zh' ? '当前模型' : 'Model'}</span> {targetName}
        </p>
      ) : (
        !interfaceMode && generationSelector
      )}
      <div className="chat-threads flex shrink-0 items-stretch border-b border-[var(--line)] p-0">
        <select
          value={activeSessionId}
          onChange={(event) => onSelectSession(event.target.value)}
          disabled={running || sessionBusy || !sessionsReady}
          aria-label={language === 'zh' ? '切换会话' : 'Switch conversation'}
          className="h-9 min-w-0 flex-1 rounded-none border-0 border-r border-[var(--line)] bg-[var(--workspace)] px-2 text-xs text-[var(--text)] disabled:opacity-50"
        >
          {sessions.map((session, index) => (
            <option key={session.id} value={session.id}>
              {session.title ||
                (language === 'zh'
                  ? `新会话 ${index + 1}`
                  : `New conversation ${index + 1}`)}
            </option>
          ))}
        </select>
        <button
          type="button"
          onClick={() => onDeleteSession(activeSessionId)}
          disabled={
            running ||
            sessionBusy ||
            assistant.waiting ||
            assistant.applying ||
            !sessionsReady
          }
          aria-label={
            language === 'zh' ? '删除当前会话' : 'Delete current conversation'
          }
          className="grid h-9 w-9 shrink-0 place-items-center rounded-none border-0 border-r border-[var(--line)] text-[var(--muted-text)] hover:text-[var(--danger)] disabled:opacity-40"
        >
          <Trash2 className="size-3.5" />
        </button>
        <button
          type="button"
          onClick={() => void onNewSession()}
          disabled={running || sessionBusy || !sessionsReady}
          className="h-9 w-24 shrink-0 rounded-none border-0 px-2 text-xs text-[var(--signal)] hover:bg-[var(--signal-soft)] disabled:opacity-50"
        >
          {sessionBusy ? (
            <LoaderCircle className="mx-auto size-3.5 animate-spin" />
          ) : language === 'zh' ? (
            '＋ 新建会话'
          ) : (
            '+ New chat'
          )}
        </button>
      </div>
      {storageWarning ? (
        <p className="px-3 pt-2 text-xs text-[var(--danger)]">
          {language === 'zh'
            ? '本地会话保存不可用，请暂勿关闭窗口。'
            : 'Local saving unavailable. Keep this window open.'}
        </p>
      ) : null}
      <div
        ref={transcript}
        className="flex min-h-0 flex-1 flex-col overflow-y-auto p-0 [&>div]:shrink-0 [&>details]:shrink-0"
        aria-live="polite"
      >
        {!messages.length && welcome}
        {(pendingReply ? messages.slice(0, -1) : messages).map(
          (message, index) => (
            <div
              key={index}
              className={`w-full whitespace-pre-wrap break-words border-b border-[var(--line)] px-3 py-2 text-sm leading-6 ${message.role === 'user' ? 'bg-[var(--signal-soft)]' : 'bg-[var(--raised)]'}`}
            >
              {message.text}
            </div>
          ),
        )}
        {pendingReply && (
          <PrimitiveChatReply
            reply={pendingReply}
            applying={assistant.applying}
            choose={setPrompt}
            confirm={() => void assistant.confirm()}
            dismiss={assistant.cancel}
            language={language}
          />
        )}
        {!primitiveContext && (executionTrace || logs.length > 2) && (
          <details
            key={activeSessionId}
            className="border-b border-[var(--line)] bg-[var(--workspace)] p-3 text-xs"
          >
            <summary className="cursor-pointer text-[var(--muted-text)]">
              {language === 'zh' ? '执行记录' : 'Activity log'}
            </summary>
            <div className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap break-all font-mono text-[11px] leading-5 text-[var(--muted-text)]">
              {logs.map((entry, index) => (
                <p
                  key={index}
                  className={
                    entry.tone === 'warn' ? 'text-[var(--danger)]' : ''
                  }
                >
                  [{entry.time}] {entry.text}
                </p>
              ))}
              {executionTrace && (
                <pre className="mt-2 whitespace-pre-wrap">{executionTrace}</pre>
              )}
            </div>
          </details>
        )}
      </div>

      <div className="chat-composer shrink-0 border-t border-[var(--line)] bg-[var(--chrome)]">
        {(primitiveContext ? assistant.error : lastLog?.tone === 'warn') && (
          <p
            role="alert"
            className="max-h-24 overflow-auto break-words border-b border-[var(--line)] px-3 py-2 text-xs text-[var(--danger)]"
          >
            {primitiveContext ? assistant.error : lastLog?.text}
          </p>
        )}
        <div className="chat-context flex items-center justify-between gap-3 border-b border-[var(--line)] px-3 py-2 text-[11px] text-[var(--muted-text)]">
          {canDesign && (
            <button
              className="chat-pattern"
              type="button"
              disabled={
                sessionBusy ||
                running ||
                routing ||
                assistant.waiting ||
                assistant.applying ||
                primitiveContext?.draft
              }
              onClick={() => onPattern?.(prompt.trim())}
            >
              {language === 'zh' ? '模式设计' : 'Design variants'}
            </button>
          )}
          {local ? (
            <button
              type="button"
              onClick={onStartGuide}
              disabled={sessionBusy}
              className="flex items-center gap-2 text-[var(--signal)]"
            >
              <Workflow size={14} />
              建模向导
            </button>
          ) : primitiveContext ? (
            <span>
              {language === 'zh'
                ? '确认后存快照'
                : 'Send part parameters · Confirm to save'}
            </span>
          ) : (
            <>
              <input
                ref={referenceInput}
                type="file"
                multiple
                accept="image/png,image/jpeg,image/webp,image/gif,video/mp4,video/webm"
                className="hidden"
                onChange={(event) => {
                  const files = [...(event.target.files || [])];
                  event.target.value = '';
                  void onAddReferences?.(files);
                }}
              />
              <button
                type="button"
                disabled={
                  running ||
                  routing ||
                  sessionBusy ||
                  previewOnly ||
                  references.length >= MAX_MODELING_REFERENCES
                }
                onClick={() => referenceInput.current?.click()}
                aria-label={
                  language === 'zh'
                    ? '添加图片或视频参考'
                    : 'Add image or video reference'
                }
                className="flex h-7 items-center gap-2 hover:text-[var(--signal)] disabled:opacity-40"
              >
                {referenceBusy ? (
                  <LoaderCircle className="size-3.5 animate-spin" />
                ) : (
                  <Paperclip className="size-3.5" />
                )}
                {language === 'zh' ? '添加图片或视频' : 'Add images or video'}
                {references.length > 0 && (
                  <span>
                    {references.length}/{MAX_MODELING_REFERENCES}
                  </span>
                )}
              </button>
              {!interfaceMode && (
                <button
                  type="button"
                  onClick={onStartGuide}
                  disabled={
                    !sessionsReady ||
                    sessionBusy ||
                    routing ||
                    running ||
                    referenceBusy ||
                    previewOnly
                  }
                  className="flex h-7 shrink-0 items-center gap-1 text-[var(--signal)] disabled:opacity-40"
                >
                  <Workflow size={13} />
                  {language === 'zh' ? '建模向导' : 'Guide'}
                </button>
              )}
            </>
          )}
          <span
            className={
              limitReached ? 'text-[var(--danger)]' : 'text-[var(--soft-text)]'
            }
          >
            {local ? turnCount : turnCount + '/' + maxTurns}{' '}
            {language === 'zh' ? '轮' : 'turns'}
          </span>
        </div>
        {!primitiveContext && references.length > 0 && (
          <div className="flex h-12 items-center gap-1.5 overflow-x-auto border-b border-[var(--line)] bg-[var(--panel)] px-2">
            {references.map((reference) => (
              <div
                key={reference.id}
                className="flex h-9 w-40 shrink-0 items-center gap-1 border border-[var(--line)] bg-[var(--workspace)] p-0.5"
              >
                <div
                  className="relative size-8 shrink-0 bg-cover bg-center"
                  style={{ backgroundImage: `url(${reference.imageUrl})` }}
                >
                  {reference.kind === 'video_frame' ? (
                    <Film className="absolute right-0 bottom-0 size-3 bg-black/70 p-0.5 text-white" />
                  ) : (
                    <ImageIcon className="absolute right-0 bottom-0 size-3 bg-black/70 p-0.5 text-white" />
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[9px] text-[var(--text)]">
                    {reference.name}
                    {reference.timeSeconds === undefined
                      ? ''
                      : ` · ${reference.timeSeconds}s`}
                  </p>
                  <select
                    value={reference.intent}
                    onChange={(event) =>
                      onSetReferenceIntent?.(
                        reference.id,
                        event.target.value as ModelingReference['intent'],
                      )
                    }
                    aria-label={
                      language === 'zh'
                        ? `参考用途 ${reference.name}`
                        : `Reference purpose ${reference.name}`
                    }
                    className="h-4 w-full border border-[var(--line)] bg-[var(--panel)] px-1 text-[9px] text-[var(--muted-text)]"
                  >
                    <option value="all">
                      {language === 'zh' ? '综合参考' : 'All'}
                    </option>
                    <option value="form">
                      {language === 'zh' ? '外形比例' : 'Form'}
                    </option>
                    <option value="material">
                      {language === 'zh' ? '材质色彩' : 'Material'}
                    </option>
                    <option value="motion">
                      {language === 'zh' ? '姿态运动' : 'Motion'}
                    </option>
                  </select>
                </div>
                <button
                  type="button"
                  onClick={() => onRemoveReference?.(reference.id)}
                  aria-label={
                    language === 'zh'
                      ? `移除参考 ${reference.name}`
                      : `Remove reference ${reference.name}`
                  }
                  className="grid size-5 shrink-0 place-items-center text-[var(--muted-text)] hover:text-[var(--danger)]"
                >
                  <X className="size-3" />
                </button>
              </div>
            ))}
          </div>
        )}
        <Textarea
          aria-label={language === 'zh' ? '建模要求' : 'Modeling request'}
          aria-keyshortcuts={
            primitiveContext ? 'Control+Enter Meta+Enter' : undefined
          }
          value={prompt}
          onChange={(event) => setPrompt(event.target.value)}
          disabled={
            (local && !primitiveContext && !canDesign) ||
            routing ||
            sessionBusy ||
            previewOnly ||
            limitReached ||
            assistant.waiting ||
            assistant.applying
          }
          onKeyDown={(event) => {
            if (
              (primitiveContext || patternRequest) &&
              !running &&
              event.key === 'Enter' &&
              (event.ctrlKey || event.metaKey) &&
              !event.nativeEvent.isComposing
            ) {
              event.preventDefault();
              sendRequest();
            }
          }}
          className="h-32 min-h-32 max-h-32 resize-none overflow-y-auto rounded-none border-0 bg-[var(--workspace)] px-4 py-3 text-sm leading-6 text-[var(--text)] shadow-none [field-sizing:fixed] focus-visible:ring-0"
          placeholder={
            local
              ? primitiveContext
                ? '描述新设计、改流程或输入参数名和目标值…'
                : '描述新的设计，或进入模型卡编辑…'
              : primitiveContext && !limitReached
                ? language === 'zh'
                  ? '描述对当前模型或所选部件的修改…'
                  : 'Describe a change to this model or its selected parts…'
                : language === 'zh'
                  ? previewOnly
                    ? '当前为只读预览，请先确认继续编辑'
                    : limitReached
                      ? `已达到 ${maxTurns} 轮上限，请新建会话`
                      : interfaceMode
                        ? '描述界面需求、使用场景或想调整的 UI…'
                        : '描述模型的形状、尺寸和材质…'
                  : previewOnly
                    ? 'Read-only preview. Confirm Continue Editing first.'
                    : limitReached
                      ? `This conversation reached ${maxTurns} turns. Start a new chat.`
                      : interfaceMode
                        ? 'Describe your interface, user goals or UI changes…'
                        : 'Describe the shape, dimensions and materials…'
          }
        />
        <div className="chat-dispatch border-t border-[var(--line)] p-0">
          {primitiveContext && !assistant.waiting && (
            <kbd>
              {navigator.platform.startsWith('Mac') ? '⌘' : 'Ctrl'} + Enter
            </kbd>
          )}
          <Button
            onClick={
              primitiveContext
                ? assistant.waiting
                  ? assistant.cancel
                  : sendRequest
                : running
                  ? () => void stopJob?.().catch(() => undefined)
                  : sendRequest
            }
            disabled={
              (local && !primitiveContext && !canDesign) ||
              (primitiveContext
                ? !assistant.waiting &&
                  (assistant.applying ||
                    !sessionsReady ||
                    sessionBusy ||
                    limitReached ||
                    !prompt.trim())
                : running
                  ? !jobId.startsWith(interfaceMode ? 'UI-' : 'JOB-')
                  : routing ||
                    sessionBusy ||
                    previewOnly ||
                    limitReached ||
                    !prompt.trim() ||
                    (!patternRequest && selectedCount === 0))
            }
            className={`h-11 w-full rounded-none text-[var(--primary-foreground)] hover:brightness-95 ${running || assistant.waiting ? 'bg-[var(--danger)]' : 'bg-[var(--primary)]'}`}
          >
            {running || assistant.waiting ? (
              <Square className="size-3 fill-current" />
            ) : (
              <SendHorizontal className="size-4" />
            )}
            {local && !primitiveContext && canDesign
              ? '预览设计方案'
              : local && !primitiveContext
                ? '等待进入模型卡'
                : primitiveContext
                  ? language === 'zh'
                    ? assistant.waiting
                      ? '停止请求'
                      : '发送建模要求'
                    : assistant.waiting
                      ? 'Stop request'
                      : 'Send model edit'
                  : interfaceMode
                    ? language === 'zh'
                      ? running
                        ? '停止生成'
                        : '发送界面需求'
                      : running
                        ? 'Stop generating'
                        : 'Send UI request'
                    : language === 'zh'
                      ? running
                        ? '停止执行（保留已建对象）'
                        : routing
                          ? 'AI 正在选择建模平台…'
                          : '提交空间指令'
                      : running
                        ? 'Stop (keep created objects)'
                        : routing
                          ? 'AI is selecting platforms…'
                          : 'Submit command'}
          </Button>
        </div>
      </div>
    </aside>
  );
}
