import { useEffect, useMemo, useState } from 'react';
import { ArrowUpRight, ChevronsRight } from 'lucide-react';
import { ChatSidebar } from '@/components/chat-sidebar';
import type { ChatTurn } from '@/components/primitive-chat';
import type { PrimitiveChatContext } from '@/lib/primitive-canvas-context';
import { suggestions } from '@/lib/workbench-commands';

type Thread = {
  id: string;
  title: string;
  messages: ChatTurn[];
  draft: string;
};
const newThread = (): Thread => ({
  id: crypto.randomUUID(),
  title: '',
  messages: [],
  draft: '',
});
function restore(key: string) {
  try {
    const raw = JSON.parse(localStorage.getItem(key) ?? 'null');
    if (
      raw &&
      Array.isArray(raw.threads) &&
      raw.threads.length &&
      raw.threads.every(
        (t: Thread) =>
          t &&
          typeof t.id === 'string' &&
          typeof t.draft === 'string' &&
          typeof t.title === 'string' &&
          Array.isArray(t.messages) &&
          t.messages.every(
            (m) =>
              m &&
              typeof m.text === 'string' &&
              (m.role === 'user' || m.role === 'assistant'),
          ),
      )
    )
      return {
        threads: raw.threads as Thread[],
        current: raw.current as string,
      };
  } catch {
    /* A damaged transcript must not prevent opening the geometry. */
  }
  const first = newThread();
  return { threads: [first], current: first.id };
}

export function ModelChat({
  projectId,
  context,
  busy,
  onGuide,
  onPattern,
  onCollapse,
  onFocus,
}: {
  projectId: string;
  context: PrimitiveChatContext | null;
  busy: boolean;
  onGuide: () => void;
  onPattern: (input: string) => void;
  onCollapse: () => void;
  onFocus: () => void;
}) {
  const key = 'adify.web.conversations.v1.' + projectId;
  const [state, setState] = useState(() => restore(key));
  const [warning, setWarning] = useState(false);
  const thread =
    state.threads.find((t) => t.id === state.current) ?? state.threads[0];
  const prompts = useMemo(
    () => (context ? suggestions(context) : []),
    [context],
  );
  useEffect(() => {
    try {
      localStorage.setItem(key, JSON.stringify(state));
    } catch {
      queueMicrotask(() => setWarning(true));
    }
  }, [state, key]);
  const change = (update: (t: Thread) => Thread) =>
    setState((s) => ({
      ...s,
      threads: s.threads.map((t) => (t.id === thread.id ? update(t) : t)),
    }));
  const setPrompt = (draft: string) => change((t) => ({ ...t, draft }));
  function create() {
    const entry = newThread();
    setState((s) => ({ threads: [entry, ...s.threads], current: entry.id }));
  }
  function remove(id: string) {
    if (!window.confirm('只删除当前对话，模型与快照会保留。确定删除吗？'))
      return;
    const threads = state.threads.filter((t) => t.id !== id);
    if (!threads.length) threads.push(newThread());
    setState({ threads, current: threads[0].id });
  }
  return (
    <ChatSidebar
      language="zh"
      primitiveContext={context}
      onStartGuide={onGuide}
      onPattern={onPattern}
      sessionBusy={busy}
      appendPrimitive={(turns) =>
        change((t) => ({
          ...t,
          title:
            t.title ||
            turns.find((v) => v.role === 'user')?.text.slice(0, 28) ||
            '',
          messages: [...t.messages, ...turns],
        }))
      }
      messages={thread.messages}
      sessions={state.threads}
      sessionsReady
      storageWarning={warning}
      activeSessionId={thread.id}
      onSelectSession={(id) => setState((s) => ({ ...s, current: id }))}
      onNewSession={create}
      onDeleteSession={remove}
      prompt={thread.draft}
      setPrompt={setPrompt}
      turnCount={thread.messages.filter((m) => m.role === 'user').length}
      headerActions={
        <div className="aw-chat-actions">
          <span title="本地指令使用模型的参数求解器，不调用云端。自由对话请使用已配置的桌面版。">
            本地指令
          </span>
          <button
            type="button"
            aria-label="收起建模对话"
            title="收起建模对话"
            onClick={onCollapse}
          >
            <ChevronsRight size={15} />
          </button>
        </div>
      }
      welcome={
        <div className="aw-chat-welcome">
          {context ? (
            <>
              <header>
                <strong>
                  {context.ids.length ? '调整所选部件' : '你想怎样设计？'}
                </strong>
                <p>
                  描述一个新物体，或输入“加装铭牌”“给我同类方案”。发送后先预览，确认再保存。
                </p>
              </header>
              {[...prompts, '参数列表'].map((t) => (
                <button type="button" key={t} onClick={() => setPrompt(t)}>
                  {t}
                  <ArrowUpRight size={13} />
                </button>
              ))}
              <small>
                本地模式可改参数与流程。库外物品可在桌面版用 GPT 自定义。
              </small>
            </>
          ) : (
            <button type="button" onClick={onFocus}>
              进入模型卡继续编辑
              <ArrowUpRight size={13} />
            </button>
          )}
        </div>
      }
    />
  );
}
