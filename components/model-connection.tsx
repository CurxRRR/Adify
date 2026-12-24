'use client';

import { useState } from 'react';

export function ModelConnection({ language }: { language: 'zh' | 'en' }) {
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const api = window.modelingDesktop;
  const t = (zh: string, en: string) => (language === 'zh' ? zh : en);
  if (!api?.connectGpt63) return null;
  async function connect() {
    if (busy || !api?.connectGpt63) return;
    setBusy(true);
    setNotice('');
    try {
      const result = await api.connectGpt63();
      if (result.ok) {
        setNotice(
          t(
            '工具调用已通过，本次启用 ',
            'Verified and enabled for this session: ',
          ) + result.reported,
        );
        return;
      }
      const errors = {
        model: t(
          '接口未确认 GPT-6.3 Astra，未启用其他模型。',
          'Could not verify GPT-6.3 Astra. No other model was enabled.',
        ),
        key: t(
          '请先在本机配置 LLM_API_KEY。',
          'Configure LLM_API_KEY on this computer.',
        ),
        network: t(
          '请求失败。请检查网络和接口地址。',
          'Request failed. Check the network and endpoint.',
        ),
        tool: t('接口没有返回有效的工具调用。', 'No valid tool call returned.'),
        http:
          'HTTP ' +
          result.status +
          (result.status === 401
            ? t('：密钥认证失败。', ': authentication failed.')
            : t(
                '：请检查接口、模型权限和配额。',
                ': check endpoint, access and quota.',
              )),
      };
      setNotice(errors[result.reason]);
    } catch {
      setNotice(
        t(
          '连接失败，请检查本机配置。',
          'Connection failed. Check the local configuration.',
        ),
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="mt-4 space-y-2 border-t border-[var(--line)] pt-3 text-xs">
      <div className="flex items-center justify-between">
        <b>GPT-6.3 Astra</b>
        <button
          type="button"
          className="text-[var(--signal)]"
          onClick={async () => {
            if (!(await api.locateConfig?.().catch(() => false)))
              setNotice(
                t('无法打开配置文件目录。', 'Cannot locate configuration.'),
              );
          }}
        >
          {t('定位配置文件', 'Show config file')}
        </button>
      </div>
      <p className="text-[11px] leading-4 text-[var(--muted-text)]">
        {t(
          '用已配置的接口发送一次工具测试，不发送工程。通过后仅本次切换文字与建模模型。',
          'Tests tool use without project data. Switches text and modeling for this session only on success.',
        )}
      </p>
      <button
        type="button"
        disabled={busy}
        className="h-8 w-full border border-[var(--line)] hover:bg-[var(--signal-soft)]"
        onClick={connect}
      >
        {busy
          ? t('测试中…', 'Testing…')
          : t('测试并启用 GPT-6.3 Astra', 'Test and enable GPT-6.3 Astra')}
      </button>
      <output className="block break-words text-[11px]">
        {notice}
      </output>
    </section>
  );
}
