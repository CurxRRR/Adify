'use client';

import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Check } from 'lucide-react';
import { cancelCanvas, generateCanvas } from '@/lib/canvas-content';
import type { PrimitiveChatContext } from '@/lib/primitive-canvas-context';
import { localReply } from '@/lib/workbench-commands';
import {
  assistantContext,
  parseAssistantReply,
  proposalInstructions,
  type AssistantReply,
} from '@/lib/primitive-proposal';

export type ChatTurn = { role: 'user' | 'assistant'; text: string };
type Language = 'zh' | 'en';
type Scope = { key: string };
type State = {
  scope: Scope | null;
  waiting?: boolean;
  applying?: boolean;
  error?: string;
  reply?: AssistantReply;
};
const channelPrefix = (sessionId: string) =>
  'primitive/' + encodeURIComponent(sessionId) + '/';
export const primitiveChannel = (sessionId: string, projectId: string) =>
  channelPrefix(sessionId) + encodeURIComponent(projectId);
export function withoutPrimitiveChannels<T>(
  data: Record<string, T>,
  sessionId: string,
) {
  const prefix = channelPrefix(sessionId);
  return Object.fromEntries(
    Object.entries(data).filter(([key]) => !key.startsWith(prefix)),
  );
}

export function usePrimitiveChat(
  context: PrimitiveChatContext | null,
  sessionId: string,
  language: Language,
  messages: ChatTurn[],
  draft: string,
  setDraft: (value: string) => void,
  append: (turns: ChatTurn[]) => void,
  local = false,
) {
  const key = context
    ? JSON.stringify([
        sessionId,
        context.projectId,
        context.snapshotId,
        context.ids,
        context.groupName,
        context.groupId,
      ])
    : '';
  const scope = useMemo(
    () => ({ key, model: context?.model }),
    [key, context?.model],
  );
  const [state, setState] = useState<State>({ scope: null });
  const request = useRef<string | null>(null);
  const activeScope = useRef<Scope | null>(null);
  const saveLock = useRef(false);
  const zh = language === 'zh';
  useLayoutEffect(() => {
    activeScope.current = scope;
    return () => {
      activeScope.current = null;
      const pending = request.current;
      request.current = null;
      if (pending) void cancelCanvas(pending).catch(() => {});
    };
  }, [scope]);
  const visible = state.scope === scope && context ? state : undefined;
  const preview =
    visible?.reply?.type === 'proposal' ? visible.reply.model : null;
  const showProposal = context?.showProposal;
  useLayoutEffect(() => {
    if (!showProposal || !preview || context?.draft) return;
    showProposal(preview);
    return () => showProposal(null);
  }, [showProposal, preview, context?.draft]);

  function cancel() {
    const pending = request.current;
    request.current = null;
    setState({ scope });
    if (pending) void cancelCanvas(pending).catch(() => {});
    if (preview)
      append([
        {
          role: 'assistant',
          text: zh ? '已取消方案，保留原快照。' : 'Proposal cancelled.',
        },
      ]);
  }
  async function send() {
    const text = draft.trim();
    if (
      !context ||
      !text ||
      activeScope.current !== scope ||
      request.current ||
      saveLock.current
    )
      return;
    if (context.draft) {
      setState({
        scope,
        error: zh
          ? '修改器中有未保存的参数，请先存快照或还原。'
          : 'Save or reset the parameter preview first.',
      });
      return;
    }
    const id = crypto.randomUUID();
    request.current = id;
    setState({ scope, waiting: true });
    try {
      const result = local
        ? null
        : await generateCanvas({
            requestId: id,
            kind: 'text',
            references: [],
            prompt:
              proposalInstructions +
              (zh
                ? ''
                : '\nUse English for your question, choices and step title.') +
              '\n本轮用户要求：' +
              text,
            sourceText: assistantContext(
              context.model,
              context.ids,
              messages,
              context.groupName,
              context.groupId,
            ),
          });
      if (request.current !== id || activeScope.current !== scope) return;
      const followUp =
        visible?.reply?.type === 'question' &&
        visible.reply.options.length === 1 &&
        visible.reply.options[0].endsWith('改为 ') &&
        /^[-+\d.]/.test(text)
          ? visible.reply.options[0] + text
          : text;
      const reply = local
        ? localReply(context, followUp)
        : parseAssistantReply(result?.text || '', context.model);
      const summary =
        reply.type === 'question'
          ? reply.question +
            (reply.options.length ? '\n' + reply.options.join(' / ') : '')
          : (reply.summary ??
            reply.title +
              '\n' +
              reply.differences
                .map(
                  (d) =>
                    d.action + '「' + d.name + '」：' + d.changes.join('；'),
                )
                .join('\n'));
      append([
        { role: 'user', text },
        { role: 'assistant', text: summary },
      ]);
      setDraft('');
      setState({ scope, reply });
    } catch (error) {
      if (request.current !== id || activeScope.current !== scope) return;
      const detail = error instanceof Error ? error.message : String(error);
      const connection =
        /failed to fetch|networkerror|fetch failed|ERR_CONNECTION/i.test(
          detail,
        );
      setState({
        scope,
        error: connection
          ? zh
            ? '未连接本机桥接服务。可直接编辑卡片，或连接服务并配置文字模型后重试。'
            : 'Local bridge unreachable. Edit the card directly, or connect the bridge and configure a text model.'
          : detail,
      });
    } finally {
      if (request.current === id) request.current = null;
    }
  }
  async function confirm() {
    const reply = visible?.reply;
    if (
      !context ||
      reply?.type !== 'proposal' ||
      activeScope.current !== scope ||
      saveLock.current
    )
      return;
    if (context.draft) {
      setState({
        scope,
        reply,
        error: zh
          ? '请先存快照或还原修改器中的参数。'
          : 'Save or reset the parameter preview first.',
      });
      return;
    }
    saveLock.current = true;
    setState({ scope, reply, applying: true });
    try {
      const description =
        reply.summary ??
        reply.differences
          .map((d) => d.action + '「' + d.name + '」：' + d.changes.join('；'))
          .join('。');
      const valid = new Set(reply.model.parts.map((p) => p.id));
      const saved = await context.apply(
        reply.model,
        reply.title,
        description,
        context.ids.filter((id) => valid.has(id)),
      );
      if (saved) {
        append([
          {
            role: 'assistant',
            text: (zh ? '已保存快照：' : 'Snapshot saved: ') + reply.title,
          },
        ]);
        if (activeScope.current === scope) setState({ scope });
      } else if (activeScope.current === scope) {
        setState({
          scope,
          reply,
          error: zh
            ? '未保存快照，请检查模型卡状态。'
            : 'Snapshot not saved. Check the model card.',
        });
      }
    } catch (error) {
      if (activeScope.current === scope)
        setState({
          scope,
          reply,
          error: error instanceof Error ? error.message : String(error),
        });
    } finally {
      saveLock.current = false;
    }
  }
  return {
    waiting: !!visible?.waiting,
    applying: !!visible?.applying,
    reply: visible?.reply,
    error: visible?.error,
    send,
    cancel,
    confirm,
  };
}

export function PrimitiveChatReply({
  reply,
  applying,
  choose,
  confirm,
  dismiss,
  language,
}: {
  reply: AssistantReply;
  applying: boolean;
  choose: (value: string) => void;
  confirm: () => void;
  dismiss?: () => void;
  language: Language;
}) {
  const zh = language === 'zh';
  const button =
    'border border-[var(--line)] px-2 py-1 text-xs text-[var(--signal)] hover:bg-[var(--signal-soft)] disabled:opacity-40';
  return (
    <div
      className="space-y-2 border-b border-[var(--line)] bg-[var(--raised)] px-3 py-2 text-sm leading-6"
      data-primitive-reply={reply.type}
    >
      {reply.type === 'question' ? (
        <>
          <p className="whitespace-pre-wrap">{reply.question}</p>
          <div className="flex flex-wrap gap-2">
            {reply.options.map((option, i) => (
              <button
                key={i}
                type="button"
                className={button}
                onClick={() => choose(option)}
              >
                {option}
              </button>
            ))}
          </div>
        </>
      ) : (
        <>
          <strong>{reply.title}</strong>
          {reply.summary && (
            <p className="text-xs leading-5">{reply.summary}</p>
          )}
          <details open={reply.differences.length < 5}>
            <summary className="cursor-pointer text-xs text-[var(--muted-text)]">
              {zh
                ? '待确认 · 查看 ' + reply.differences.length + ' 项变化'
                : reply.differences.length + ' changes · Review'}
            </summary>
            <ul className="max-h-48 overflow-y-auto text-xs">
              {reply.differences.map((diff, i) => (
                <li key={i} className="border-t border-[var(--line)] py-1.5">
                  <b>
                    {diff.action} · {diff.name}
                  </b>
                  {diff.changes.map((change, j) => (
                    <p key={j} className="break-words text-[var(--muted-text)]">
                      {change}
                    </p>
                  ))}
                </li>
              ))}
            </ul>
          </details>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className={button + ' flex items-center gap-1'}
              disabled={applying}
              onClick={confirm}
            >
              <Check size={14} />
              {zh ? '确认方案并存快照' : 'Apply and save snapshot'}
            </button>
            {dismiss && (
              <button
                type="button"
                className={button}
                onClick={dismiss}
                disabled={applying}
              >
                {zh ? '取消方案' : 'Discard'}
              </button>
            )}
          </div>
        </>
      )}
    </div>
  );
}
