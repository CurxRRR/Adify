// After npm run electron:renderer: npx electron scripts/primitive-chat-smoke.mjs
import { app, BrowserWindow } from 'electron';
import { mkdtempSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

app.setPath(
  'userData',
  mkdtempSync(path.join(os.tmpdir(), 'adify-sidebar-check-')),
);
const renderer = fileURLToPath(
  new URL('../dist-electron/renderer/index.html', import.meta.url),
);

// Exercise the real app, including its canvas and IndexedDB commit. Only the text provider is simulated.
async function verify() {
  function assert(ok, message) {
    if (!ok) throw Error(message);
  }
  async function until(test, message) {
    const timeout = performance.now() + 12000;
    while (!test()) {
      if (performance.now() > timeout)
        throw Error(message + ' / ' + document.body.innerText.slice(-700));
      await new Promise((resolve) => setTimeout(resolve, 30));
    }
  }
  const sidebar = () =>
    document.querySelector('aside[aria-label="Adify对话侧栏"]');
  const button = (text, root = document) =>
    [...(root?.querySelectorAll('button') || [])].find(
      (b) => b.textContent.trim() === text,
    );
  const input = () => sidebar().querySelector('textarea');
  function type(text) {
    Object.getOwnPropertyDescriptor(
      HTMLTextAreaElement.prototype,
      'value',
    ).set.call(input(), text);
    input().dispatchEvent(new Event('input', { bubbles: true }));
  }
  const requests = [],
    cancelled = [];
  let pending,
    groupProposal,
    mode = 'question';
  const fetchOriginal = window.fetch.bind(window);
  window.fetch = async (url, init) => {
    const route =
      typeof url === 'string' ? url : url instanceof URL ? url.href : url.url;
    if (route.endsWith('/api/canvas/cancel')) {
      cancelled.push(JSON.parse(init.body).requestId);
      return Response.json({ cancelled: true });
    }
    if (!route.endsWith('/api/canvas/generate'))
      return fetchOriginal(url, init);
    const body = JSON.parse(init.body);
    requests.push(body);
    const payload = JSON.parse(body.sourceText);
    const id = payload.selected[0] || payload.parts[0].id;
    const proposal = {
      type: 'proposal',
      title: '复核指定部件色彩',
      actions: [{ op: 'edit', id, values: { color: '#aa7742' } }],
    };
    const question = {
      type: 'question',
      question: '希望采用哪种色调？',
      options: ['暖铜色', '深绿色'],
    };
    const res = Response.json({
      kind: 'text',
      model: 'smoke',
      text: JSON.stringify(
        mode === 'question'
          ? question
          : mode === 'group'
            ? groupProposal
            : proposal,
      ),
    });
    if (mode === 'deferred')
      return new Promise((resolve) => {
        pending = () => resolve(res);
      });
    if (mode === 'offline')
      return Response.json({ error: '文字模型尚未配置' }, { status: 503 });
    return res;
  };
  const stored = () =>
    JSON.parse(localStorage.getItem('adify.chat-sessions.v1') || '{}');
  const readProject = (id) =>
    new Promise((resolve, reject) => {
      const open = indexedDB.open('adify-primitive-studio');
      open.onsuccess = () => {
        const db = open.result;
        const get = db
          .transaction('documents')
          .objectStore('documents')
          .get(id);
        get.onsuccess = () => {
          db.close();
          resolve(get.result.project);
        };
        get.onerror = () => {
          db.close();
          reject(get.error);
        };
      };
      open.onerror = () => reject(open.error);
    });
  const submit = async (text) => {
    type(text);
    await until(
      () => button('发送建模要求', sidebar())?.disabled === false,
      'Geometry submit',
    );
    button('发送建模要求', sidebar()).click();
  };
  const snapshotTitle = () =>
    document.querySelector('.pc-history-head button[title="演进快照"]')
      ?.textContent;
  await until(
    () =>
      sidebar()?.querySelector('textarea') &&
      !sidebar().querySelector('select[aria-label="切换会话"]')?.disabled,
    'Normal sidebar',
  );
  assert(
    !sidebar().hasAttribute('data-primitive-chat') &&
      button('提交空间指令', sidebar()),
    'Ordinary route on startup',
  );
  const originalSession = sidebar().querySelector(
    'select[aria-label="切换会话"]',
  ).value;
  type('外部建模未发送草稿');
  await until(
    () => stored().drafts?.[originalSession] === '外部建模未发送草稿',
    'Original draft saved',
  );
  button('建模向导', sidebar()).click();
  await until(
    () =>
      document.querySelector('.mw-form [aria-label="物体描述"]')?.value ===
      '外部建模未发送草稿',
    'Guide starts from the draft',
  );
  const guide = document.querySelector('.mw-form');
  button('设置范围', guide).click();
  await until(() => button('查看确认单', guide), 'Review guide scope');
  button('查看确认单', guide).click();
  await until(() => button('确认并生成', guide), 'Final review');
  assert(!requests.length, 'No remote call during planning');
  document.querySelector('.mw-dialog [aria-label="关闭"]').click();
  await until(() => !document.querySelector('dialog[open]'), 'Cancel guide');
  assert(
    !requests.length && input().value === '外部建模未发送草稿',
    'No sends or lost drafts on cancel',
  );
  const libraryToggle = document.querySelector('[aria-label="展开资产管理器"]');
  if (libraryToggle) libraryToggle.click();
  else if (!button('建模案例'))
    document.querySelector('[aria-label="切换创作画布"]')?.click();
  await until(() => button('建模案例'), 'Asset manager cases');
  button('建模案例').click();
  await until(
    () => button('打开案例', document.querySelector('dialog[open]')),
    'Case chooser',
  );
  button('打开案例', document.querySelector('dialog[open]')).click();
  await until(
    () => sidebar().hasAttribute('data-primitive-chat') && snapshotTitle(),
    'Canvas editor and original sidebar',
  );
  const projectId = sidebar().dataset.primitiveChat;
  assert(
    input().value === '' &&
      !document.querySelector('dialog[open]') &&
      !requests.length,
    'No separate window, passive request or lost ordinary draft',
  );
  document.querySelector('button[aria-label="部件组"]').click();
  await until(() => button('新建群组'), 'Group editor');
  button('新建群组').click();
  await until(
    () => document.querySelector('dialog[open] input[name="name"]'),
    'Name the group',
  );
  const groupForm = document.querySelector('dialog[open] form');
  groupForm.elements.namedItem('name').value = '撬座组件';
  for (const member of [
    ...groupForm.querySelectorAll('input[name="member"]'),
  ].slice(0, 2))
    member.click();
  button('保存群组快照', groupForm).click();
  await until(
    () =>
      sidebar().textContent.includes('撬座组件') &&
      !document.querySelector('dialog[open]'),
    'Group selection reaches existing chat',
  );
  const initialCount = (await readProject(projectId)).snapshots.length;
  await submit('调整这个部件的颜色');
  await until(() => button('暖铜色', sidebar()), 'Question in conversation');
  const selectedContext = JSON.parse(requests[0].sourceText);
  assert(
    selectedContext.selectedGroup === '撬座组件' &&
      selectedContext.selected.length === 2,
    'Group name and its selected primitives sent',
  );
  const activeGroup = selectedContext.groups.find(
    (g) => g.id === selectedContext.selectedGroupId,
  );
  assert(
    activeGroup?.name === '撬座组件' &&
      activeGroup.partIds.every((id) => selectedContext.selected.includes(id)),
    'Prompt includes the precise selected group ID and its membership',
  );
  button('暖铜色', sidebar()).click();
  await until(
    () => input().value === '暖铜色',
    'Choice populates original textarea',
  );
  assert(requests.length === 1, 'Choice must not send without user action');
  mode = 'proposal';
  button('发送建模要求', sidebar()).click();
  await until(() => button('确认方案并存快照', sidebar()), 'Review in sidebar');
  assert(
    JSON.parse(requests[1].sourceText).conversation.length === 2,
    'Prior question and user request included',
  );
  assert(
    sidebar()
      .querySelector('[data-primitive-reply="proposal"]')
      .textContent.includes('#aa7742'),
    'Field-level proposal shown',
  );
  assert(
    (await readProject(projectId)).snapshots.length === initialCount,
    'No edit before confirmation',
  );
  button('确认方案并存快照', sidebar()).click();
  await until(
    () => snapshotTitle()?.includes('复核指定部件色彩'),
    'New snapshot selected',
  );
  const updated = await readProject(projectId);
  assert(
    updated.snapshots.length === initialCount + 1 &&
      updated.snapshots.at(-1).model.parts.some((p) => p.color === '#aa7742'),
    'One real commit',
  );

  mode = 'group';
  const [lower, upper] = selectedContext.selected;
  const groupId = 'chat-review-pump';
  const groupChange = async (title, action, expectedDetail) => {
    const before = await readProject(projectId);
    groupProposal = { type: 'proposal', title, actions: [action] };
    await submit(title);
    await until(() => button('确认方案并存快照', sidebar()), 'Review ' + title);
    assert(
      sidebar()
        .querySelector('[data-primitive-reply="proposal"]')
        .textContent.includes(expectedDetail),
      'Actual group change is explained: ' + title,
    );
    assert(
      (await readProject(projectId)).snapshots.length ===
        before.snapshots.length,
      'Proposal alone is not an edit',
    );
    button('确认方案并存快照', sidebar()).click();
    await until(() => snapshotTitle()?.includes(title), 'Persist ' + title);
    const after = await readProject(projectId);
    assert(
      after.snapshots.length === before.snapshots.length + 1,
      'Exactly one snapshot for ' + title,
    );
    return after.snapshots.at(-1).model;
  };
  const created = await groupChange(
    '建立对照组',
    {
      op: 'group-add',
      id: groupId,
      values: { name: '对照组件', partIds: [lower] },
    },
    '对照组件',
  );
  assert(
    created.groups.some((g) => g.id === groupId && g.partIds.length === 1),
    'Group-only addition was saved',
  );
  const renamed = await groupChange(
    '修改对照组成员',
    {
      op: 'group-edit',
      id: groupId,
      values: { name: '整套撬座', partIds: [lower, upper] },
    },
    '加入：',
  );
  assert(
    renamed.groups.some(
      (g) =>
        g.id === groupId && g.name === '整套撬座' && g.partIds.length === 2,
    ),
    'Rename and member edit',
  );
  const moved = await groupChange(
    '沿世界 X 平移组',
    { op: 'group-move', id: groupId, values: { delta: [3, 0, 0] } },
    '联动',
  );
  const originalBase = renamed.parts.find((p) => p.id === lower),
    originalCap = renamed.parts.find((p) => p.id === upper);
  assert(
    moved.parts.find((p) => p.id === lower).position[0] ===
      originalBase.position[0] + 3 &&
      JSON.stringify(moved.parts.find((p) => p.id === upper).position) ===
        JSON.stringify(originalCap.position),
    'Nested group members inherit translation once, not twice',
  );
  const ungrouped = await groupChange(
    '解散对照组件',
    { op: 'group-remove', id: groupId },
    '解除分组：',
  );
  assert(
    !ungrouped.groups.some((g) => g.id === groupId) &&
      JSON.stringify(ungrouped.parts) === JSON.stringify(moved.parts),
    'Dissolving group preserves all geometry',
  );
  const countBeforeInvalid = (await readProject(projectId)).snapshots.length;
  groupProposal = {
    type: 'proposal',
    title: '无效字段',
    actions: [
      {
        op: 'group-remove',
        id: selectedContext.selectedGroupId,
        deleteMembers: true,
      },
    ],
  };
  await submit('测试无效群组字段');
  await until(
    () =>
      sidebar().querySelector('[role=alert]')?.textContent.includes('未知字段'),
    'Unauthorized group payload rejected',
  );
  assert(
    (await readProject(projectId)).snapshots.length === countBeforeInvalid &&
      !button('确认方案并存快照', sidebar()),
    'Invalid action has no confirmation or snapshot',
  );

  mode = 'deferred';
  await submit('主动取消的请求');
  await until(
    () => typeof pending === 'function' && button('停止请求', sidebar()),
    'Cancellation control',
  );
  button('停止请求', sidebar()).click();
  await until(
    () => cancelled.includes(requests.at(-1).requestId),
    'User cancelled the provider',
  );
  pending();
  pending = undefined;
  await new Promise((resolve) => setTimeout(resolve, 50));
  assert(!button('确认方案并存快照', sidebar()), 'Cancelled reply ignored');
  await submit('过期的请求');
  await until(
    () => pending && button('停止请求', sidebar()),
    'Request in progress',
  );
  document.querySelector('button[aria-label="上一个快照"]').click();
  await until(
    () => cancelled.includes(requests.at(-1).requestId),
    'Snapshot navigation cancelled the request',
  );
  pending();
  await new Promise((resolve) => setTimeout(resolve, 80));
  assert(!button('确认方案并存快照', sidebar()), 'Late reply ignored');
  mode = 'offline';
  await submit('网络失败草稿');
  await until(
    () =>
      sidebar()
        .querySelector('[role="alert"]')
        ?.textContent.includes('文字模型尚未配置'),
    'Configuration failure surfaced',
  );
  assert(input().value === '网络失败草稿', 'Retryable draft retained');
  const session = sidebar().querySelector(
    'select[aria-label="切换会话"]',
  ).value;
  const channel =
    'primitive/' +
    encodeURIComponent(session) +
    '/' +
    encodeURIComponent(projectId);
  await until(
    () => stored().drafts?.[channel] === '网络失败草稿',
    'Scoped draft persisted',
  );
  document.querySelector('button[aria-label="收起素体编辑器"]').click();
  await until(
    () =>
      !sidebar().hasAttribute('data-primitive-chat') &&
      button('提交空间指令', sidebar()),
    'Exiting the card restored the original route',
  );
  assert(
    input().value !== '网络失败草稿' &&
      stored().drafts[originalSession] === '外部建模未发送草稿',
    'Platform draft isolated from geometry draft',
  );
  assert(
    stored().conversations[channel].length >= 5,
    'Geometry question, reply and confirmation persisted',
  );
  const toggle = () =>
    document.querySelector('[aria-label="切换创作画布"]').click();
  toggle();
  await until(
    () =>
      sidebar().dataset.primitiveChat === projectId &&
      document.querySelector('.pw-editor .model-free-pane') &&
      document.querySelectorAll('.pw-projection canvas').length === 4 &&
      document.querySelector('.pw-dock [aria-label=主参数]'),
    'Original split views and component editor',
  );
  assert(
    input().value === '网络失败草稿',
    'Viewport resumes the same model dialogue',
  );
  const quantity = document.querySelector('.pc-top-version').textContent;
  document.querySelector('[aria-label=上一个快照]').click();
  await until(
    () => document.querySelector('.pc-top-version').textContent !== quantity,
    'Navigate to an older revision',
  );
  const older = document.querySelector('.pc-top-version').textContent;
  toggle();
  await until(
    () =>
      document.querySelector('.workflow-canvas .pc-editor') &&
      sidebar().dataset.primitiveChat === projectId,
    'Return to the same model card',
  );
  assert(
    document.querySelector('.pc-top-version').textContent === older,
    'Preserve the timeline cursor',
  );
}

app
  .whenReady()
  .then(async () => {
    const window = new BrowserWindow({
      show: false,
      width: 1500,
      height: 960,
      webPreferences: { sandbox: true, backgroundThrottling: false },
    });
    await window.loadFile(renderer);
    await window.webContents.executeJavaScript('(' + verify.toString() + ')()');
    console.log('Primitive ChatSidebar smoke: passed');
  })
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => app.exit(process.exitCode || 0));
