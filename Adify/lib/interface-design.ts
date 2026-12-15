import type { CanvasContent } from './canvas-content';
import type { ModelingReference } from './reference-media';
import type { CanvasLayout, CanvasAnchor } from './workflow-canvas';

export const interfaceDocumentId = (sessionId: string) => `${sessionId}.interface`;
export const interfaceFields = [
  { key: 'elements', zh: 'UI 要素', en: 'UI elements' },
  { key: 'layout', zh: 'UI 布局', en: 'UI layout' },
  { key: 'purpose', zh: 'UI 目的', en: 'UI purpose' },
  { key: 'style', zh: 'UI 风格', en: 'UI style' },
] as const;
export const interfaceElements = [
  { id: 'navigation', zh: '导航栏', en: 'Navigation' }, { id: 'sidebar', zh: '侧边菜单', en: 'Sidebar' },
  { id: 'buttons', zh: '按钮', en: 'Buttons' }, { id: 'cards', zh: '内容卡片', en: 'Cards' },
  { id: 'search', zh: '搜索框', en: 'Search' }, { id: 'forms', zh: '输入表单', en: 'Forms' },
  { id: 'tabs', zh: '标签切换', en: 'Tabs' }, { id: 'dialogs', zh: '弹窗', en: 'Dialogs' },
  { id: 'charts', zh: '图表', en: 'Charts' }, { id: 'lists', zh: '列表', en: 'Lists' },
  { id: 'hud', zh: '游戏 HUD', en: 'Game HUD' }, { id: 'icons', zh: '图标', en: 'Icons' },
] as const;
export const interfaceScreens = [
  { id: 'home', zh: '首页', en: 'Home' }, { id: 'login', zh: '登录页', en: 'Login' },
  { id: 'game-start', zh: '游戏开头', en: 'Game opening' }, { id: 'main-ui', zh: '重要 UI', en: 'Main UI' },
  { id: 'settings', zh: '设置页', en: 'Settings' }, { id: 'profile', zh: '个人中心', en: 'Profile' },
  { id: 'shop', zh: '商店', en: 'Shop' }, { id: 'inventory', zh: '背包', en: 'Inventory' },
] as const;
export const interfaceSizes = {
  desktop: [{ width: 1920, height: 1080 }, { width: 1440, height: 900 }, { width: 1366, height: 768 }],
  mobile: [{ width: 390, height: 844 }, { width: 393, height: 852 }, { width: 430, height: 932 }],
};
export type InterfaceSettings = {
  version: 2; name: string; elements: string[]; elementNotes: string;
  device: 'desktop' | 'mobile'; width: number; height: number; layoutNotes: string;
  purpose: string; styleNotes: string; styleReferences: ModelingReference[];
  theme: 'light' | 'dark'; accent: string; font: 'sans' | 'serif' | 'pixel'; corners: 'square' | 'rounded' | 'pill';
  mode: 'home-variants' | 'key-screens' | 'single'; variants: number; screens: string[]; screen: string;
};
export function readInterfaceSettings(value?: unknown): InterfaceSettings {
  const source = value && typeof value === 'object' ? value as Record<string, unknown> : {};
  const text = (key: string, limit: number) => typeof source[key] === 'string' ? source[key].slice(0, limit) : '';
  const option = <T extends string>(key: string, values: readonly T[], fallback: T): T => values.includes(source[key] as T) ? source[key] as T : fallback;
  const number = (key: string, fallback: number, min: number, max: number) => typeof source[key] === 'number' && Number.isFinite(source[key]) ? Math.max(min, Math.min(max, Math.round(source[key]))) : fallback;
  const select = (key: string, options: readonly { id: string }[], fallback: string[]) => Array.isArray(source[key]) ? [...new Set((source[key] as unknown[]).filter((item): item is string => typeof item === 'string' && options.some(option => option.id === item)))] : fallback;
  const device = option('device', ['desktop', 'mobile'], 'desktop');
  const styleReferences = Array.isArray(source.styleReferences) ? source.styleReferences.filter((reference): reference is ModelingReference => reference && typeof reference.id === 'string' && reference.id.length < 100 && typeof reference.name === 'string' && reference.name.length <= 120 && reference.kind === 'image' && typeof reference.imageUrl === 'string' && reference.imageUrl.length < 2_800_000 && /^data:image\/(png|jpeg|webp);base64,/.test(reference.imageUrl)).slice(0, 4).map(reference => ({ ...reference, intent: 'material' as const })) : [];
  return {
    version: 2, name: text('name', 80), elements: select('elements', interfaceElements, ['navigation', 'buttons', 'cards', 'icons']), elementNotes: text('elementNotes', 2000),
    device, width: number('width', device === 'desktop' ? 1920 : 390, 240, 7680), height: number('height', device === 'desktop' ? 1080 : 844, 240, 7680), layoutNotes: text('layoutNotes', 2000),
    purpose: text('purpose', 2000), styleNotes: text('styleNotes', 2000), styleReferences,
    theme: option('theme', ['light', 'dark'], 'light'), accent: /^#[0-9a-f]{6}$/i.test(text('accent', 7)) ? text('accent', 7) : '#cef20d',
    font: option('font', ['sans', 'serif', 'pixel'], 'sans'), corners: option('corners', ['square', 'rounded', 'pill'], 'rounded'),
    mode: option('mode', ['home-variants', 'key-screens', 'single'], 'home-variants'), variants: number('variants', 3, 2, 6),
    screens: select('screens', interfaceScreens, ['home', 'login', 'game-start', 'main-ui']), screen: option('screen', interfaceScreens.map(screen => screen.id), 'login'),
  };
}

export function interfaceTargets(settings: InterfaceSettings, language: 'zh' | 'en') {
  const zh = language === 'zh';
  if (settings.mode === 'home-variants') return Array.from({ length: settings.variants }, (_, index) => ({ id: 'home', variant: index + 1, title: zh ? `首页 · 方案 ${index + 1}` : `Home · Option ${index + 1}` }));
  return interfaceScreens.filter(screen => settings.mode === 'single' ? screen.id === settings.screen : settings.screens.includes(screen.id)).map(screen => ({ id: screen.id, variant: 0, title: zh ? screen.zh : screen.en }));
}

export function interfaceBrief(settings: InterfaceSettings) {
  const elements = interfaceElements.filter(element => settings.elements.includes(element.id)).map(element => `${element.zh} (${element.en})`);
  return `UI suite: ${settings.name || 'Untitled interface'}
UI elements (selected): ${elements.join(', ') || 'No optional elements selected'}. Use only selected optional components; include essential controls required by the requested page.
Additional elements: ${settings.elementNotes || 'None'}
UI layout: ${settings.device === 'desktop' ? '电脑屏幕 / Desktop' : '手机屏幕 / Mobile'}, ${settings.width} × ${settings.height} px. Match this screen aspect ratio; show one complete screen, front-facing and without a device mockup.
Layout notes: ${settings.layoutNotes || 'Use clear hierarchy, consistent spacing and safe screen margins.'}
UI purpose: ${settings.purpose || 'Infer a simple user task appropriate to the requested page.'}
Shared design system: ${settings.theme} theme; accent ${settings.accent}; ${settings.font} typography; ${settings.corners} corners. Keep these tokens, navigation and component styling consistent across the entire suite.
UI style: ${settings.styleNotes || 'Clean, readable and consistent.'}
${settings.styleReferences.length ? 'Attached UI style images guide color, typography, texture and visual language. Adapt their style to the stated purpose; do not copy unrelated page content.' : 'No style images supplied.'}`;
}

export function scrollGameExample(): InterfaceSettings {
  return readInterfaceSettings({
    name: '山河入卷', elements: ['navigation', 'buttons', 'cards', 'tabs', 'dialogs', 'lists', 'hud', 'icons'],
    elementNotes: '卷轴导航、朱砂印章按钮、宣纸任务卡、玉石资源栏、山水章节入口、角色头像、背包格与剧情对话框。',
    device: 'desktop', width: 1920, height: 1080,
    layoutNotes: '横屏页游；山水长卷横向展开，中央留给风景与主要操作，左侧章节导航，右侧任务，顶部资源，底部角色与背包入口。层级清楚，留白充足。',
    purpose: '创作一款国风卷轴探索页游。玩家从登录与开卷进入山水世界，游历章节、接取任务、收集物品并推进剧情。首页大气，主要操作易于发现，整套界面唯美而易读。',
    styleNotes: '大气、国画、唯美。水墨山水结合青绿设色，远山云雾与宣纸肌理，卷轴装裱和细金线收边。米白、黛青、石绿为主，朱砂点睛；标题用书法意韵，正文用清晰宋体。装饰克制，不遮挡内容，避免现代科技感。',
    theme: 'light', accent: '#A44836', font: 'serif', corners: 'square', mode: 'home-variants', variants: 3,
    screens: ['home', 'login', 'game-start', 'main-ui'],
  });
}

export const interfaceTasks = [
  { id: 'screen', group: 'generate', zh: '页面探索', en: 'Screen exploration', output: 'image', prompt: '生成一张完整首页。以山水长卷为主体，展示游戏标题、开始游历、继续旅程和设置入口。构图大气，国画意境唯美，主要操作清晰。' },
  { id: 'components', group: 'generate', zh: '组件套件', en: 'Component kit', output: 'image', prompt: '生成一张 UI 组件设计板，包含卷轴导航、主次按钮、任务卡、标签、弹窗和资源栏。展示默认、悬停、选中、禁用状态。网格整齐、组件分离，统一宣纸、细金线与朱砂印章语言。' },
  { id: 'icons', group: 'generate', zh: '图标与道具', en: 'Icons & items', output: 'image', prompt: '生成一张 3×3 图标设计板：山河地图、任务卷轴、背包、灵玉、铜钱、信笺、角色、设置、返回。统一笔触与轮廓，兼顾小尺寸识别，干净背景，每格只放一个图标。' },
  { id: 'background', group: 'generate', zh: '场景与底图', en: 'Scene & background', output: 'image', prompt: '生成一张横向山水长卷背景：远山、云雾、溪流、楼阁与青绿山石。大气、国画、唯美。中央和边缘为 UI 留出安静区域；不绘制文字、按钮或界面控件。' },
  { id: 'copy', group: 'generate', zh: '文案与剧情', en: 'Copy & story', output: 'text', prompt: '编写首页标题与副标题、开始/继续按钮、开卷剧情、三条章节任务、空状态与错误提示。语气古雅但易懂，按钮不超过六个汉字。以「位置 / 文案 / 用途」列出可直接用于界面的文本。' },
  { id: 'flow', group: 'generate', zh: '页面与交互规划', en: 'Screens & interaction', output: 'text', prompt: '规划登录→开卷→首页→章节探索→任务→背包的页面流程。为每页列出目的、必需组件、主要操作、跳转、加载/空/错误状态和待确认的问题，给出建议的制作顺序。' },
  { id: 'layout', group: 'modify', zh: '布局重排', en: 'Recompose layout', output: 'image', prompt: '调整所选原图的布局：扩大山水主视觉与主要操作区，将任务归到右侧，资源归到顶部，减少拥挤。保留原有内容、功能和国画风格，只改变布局层级与间距。' },
  { id: 'restyle', group: 'modify', zh: '风格统一', en: 'Unify style', output: 'image', prompt: '按整套规格统一所选原图的视觉：宣纸底色、青绿山水、朱砂强调、细金线边框和宋体正文。保留原图布局、文案与功能结构，改善过度装饰和可读性。' },
  { id: 'detail', group: 'modify', zh: '组件与细节修改', en: 'Refine components', output: 'image', prompt: '只修改所选原图中的主按钮和任务面板：主按钮改为克制的朱砂印章形式，任务面板改为宣纸卷轴，提升文字对比和触达面积。其余构图、背景、文案和组件尽量保持。' },
  { id: 'responsive', group: 'modify', zh: '尺寸与端适配', en: 'Responsive adaptation', output: 'image', prompt: '将所选原图适配到当前整套规格中的设备与尺寸。重新安排导航、任务和资源栏，保证文字可读和主要操作易用；保留视觉风格、内容和功能。输出一张完整界面。' },
  { id: 'states', group: 'modify', zh: '交互状态补全', en: 'Complete UI states', output: 'image', prompt: '基于所选原图，生成一张交互状态设计板，展示主按钮的默认/悬停/按下/禁用状态，以及任务面板的加载/空/完成状态。保持组件造型、字体和配色一致，清晰分区标注。' },
  { id: 'review', group: 'modify', zh: '评审与修改清单', en: 'Review & revision list', output: 'understand', prompt: '对照整套规格检查所选原图的层级、留白、文字对比、操作入口、风格一致性和缺失状态。区分实际可见问题与推测，按优先级给出「位置 / 问题 / 修改指令」，不要编造图中没有的内容。' },
] as const;
export type InterfaceTaskType = typeof interfaceTasks[number]['id'];

export function createInterfaceTask(type: InterfaceTaskType, language: 'zh' | 'en', id: string): CanvasContent {
  const task = interfaceTasks.find(item => item.id === type)!;
  return { id, kind: 'text', title: language === 'zh' ? task.zh : task.en, interfaceTask: type, prompt: task.prompt, sourceIds: ['interface-preview'], createdAt: new Date().toISOString() };
}

export function createInterfaceTaskOutput(task: CanvasContent, settings: InterfaceSettings, cards: CanvasContent[], language: 'zh' | 'en', id: string): CanvasContent {
  const definition = interfaceTasks.find(item => item.id === task.interfaceTask);
  if (!definition) throw new Error('Unknown UI task');
  if (!task.prompt.trim()) throw new Error(language === 'zh' ? '请填写创作指令' : 'Enter a creative instruction');
  if (task.prompt.length > 7400) throw new Error(language === 'zh' ? '创作指令最多 7400 字符' : 'Use up to 7400 characters for the creative instruction');
  const sources = cards.filter(card => task.sourceIds.includes(card.id) && !card.templateRole && !card.interfaceTask);
  if (definition.group === 'modify' && !sources.some(card => card.imageUrl)) throw new Error(language === 'zh' ? '请先选择要修改或评审的原图' : 'Select an original image to revise or review');
  const snapshot = structuredClone(settings);
  const asset = ['components', 'icons', 'background', 'states'].includes(definition.id);
  // Asset boards have their own composition; screen layout rules must not add a HUD to a background.
  if (asset) snapshot.layoutNotes = `Asset composition follows the creative task. Suite screen context only: ${settings.layoutNotes}`;
  return { id, kind: definition.output === 'image' ? 'image' : 'text', operation: definition.output, title: `${settings.name ? settings.name + ' · ' : ''}${language === 'zh' ? definition.zh : definition.en}`, prompt: `${task.prompt}\n\n${definition.group === 'modify' ? 'The selected original image is the content to revise or review. Preserve unspecified content; create a separate result.' : 'Create the requested deliverable using the connected suite specifications.'}${asset ? ' This task creates an asset or component board, not a complete screen. Task-specific composition and element rules override generic screen instructions.' : ''}`, sourceIds: [task.id, 'interface-preview', ...sources.map(source => source.id)], interfaceSnapshot: snapshot, createdAt: new Date().toISOString() };
}

export function createInterfaceOutputs(settings: InterfaceSettings, language: 'zh' | 'en', id: () => string, sourceIds: string[] = []): CanvasContent[] {
  const directions = ['balanced grid and a clear hero', 'editorial hierarchy with generous whitespace', 'modular cards and compact navigation', 'strong typographic hierarchy', 'immersive content with minimal chrome', 'task-first layout with a prominent primary action'];
  return interfaceTargets(settings, language).map(target => ({
    id: id(), kind: 'image', title: `${settings.name ? `${settings.name} · ` : ''}${target.title}`, operation: 'image',
    prompt: `Create exactly one ${target.title} (${target.id}) UI screen for this suite. ${target.variant ? `This is homepage alternative ${target.variant} of ${settings.variants}: explore ${directions[target.variant - 1]}. Keep the same shared visual system while varying layout and composition.` : 'Use the shared design system for this page and its essential task.'} Design for ${settings.width} × ${settings.height} px. No collage, contact sheet, perspective, 3D objects or multiple screens in one image.`,
    sourceIds: ['interface-preview', ...sourceIds.filter(source => !source.startsWith('interface-'))], interfaceSnapshot: structuredClone(settings), createdAt: new Date().toISOString(),
  }));
}

export function createInterfaceTemplate(language: 'zh' | 'en'): CanvasContent[] {
  const createdAt = new Date().toISOString();
  return [{ id: 'interface-preview', kind: 'text', title: language === 'zh' ? '整套 UI 规格' : 'UI suite specifications', templateRole: 'preview', prompt: '', sourceIds: interfaceFields.map(field => `interface-${field.key}`), interfaceSettings: scrollGameExample(), interfaceWorkflowVersion: 1, createdAt },
    ...interfaceFields.map(field => ({ id: `interface-${field.key}`, kind: 'text' as const, title: language === 'zh' ? field.zh : field.en, templateRole: field.key, prompt: '', sourceIds: [], createdAt }))];
}

export function migrateInterfaceTemplate(cards: CanvasContent[], defaults: CanvasContent[]): CanvasContent[] {
  if (!cards.length) return defaults;
  const preview = cards.find(card => card.templateRole === 'preview');
  let migrated = readInterfaceSettings(preview?.interfaceSettings || {
    elementNotes: cards.find(card => card.templateRole === 'elements')?.text,
    layoutNotes: cards.find(card => card.templateRole === 'layout')?.text,
    purpose: cards.find(card => card.templateRole === 'purpose')?.text,
    styleNotes: cards.find(card => card.templateRole === 'style')?.text,
  });
  if (!preview?.interfaceWorkflowVersion && JSON.stringify(migrated) === JSON.stringify(readInterfaceSettings())) migrated = scrollGameExample();
  const legacyImage: CanvasContent[] = preview?.imageUrl && !preview.interfaceSettings ? [{ ...preview, id: 'interface-legacy-image', templateRole: undefined, sourceIds: ['interface-preview'], title: 'Previous UI design' }] : [];
  // Deleted specification cards stay deleted: only roles still present in the saved canvas are restored.
  const restored = [...defaults.filter(card => card.templateRole && cards.some(saved => saved.templateRole === card.templateRole)).map(card => card.templateRole === 'preview' ? { ...card, interfaceSettings: migrated } : card), ...legacyImage, ...cards.filter(card => !card.templateRole)];
  const additions = preview?.interfaceWorkflowVersion ? [] : defaults.filter(card => card.interfaceTask && !restored.some(saved => saved.id === card.id)).slice(0, Math.max(0, 60 - restored.length));
  return [...restored, ...additions];
}

export function isInterfaceStarterCard(card: CanvasContent) {
  return interfaceTasks.some(task => card.id === `interface-task-${task.id}` && card.interfaceTask === task.id);
}

export function migrateInterfaceLayout(layout: CanvasLayout): CanvasLayout {
  const positions = { ...layout.positions }, anchors = { ...layout.anchors };
  if (positions['interface-preview']) positions['interface-preview'] = { ...positions['interface-preview'], x: positions['interface-preview'].x + 504 };
  const flip = (anchor: CanvasAnchor): CanvasAnchor => ({ ...anchor, side: anchor.side === 'left' ? 'right' : anchor.side === 'right' ? 'left' : anchor.side });
  for (const field of interfaceFields) {
    const id = `interface-${field.key}`;
    if (positions[id]) positions[id] = { ...positions[id], x: positions[id].x - 448 };
    const link = JSON.stringify([id, 'interface-preview']);
    const pair = anchors[link];
    if (pair) anchors[link] = { ...(pair.source && { source: flip(pair.source) }), ...(pair.target && { target: flip(pair.target) }) };
  }
  return { ...layout, positions, anchors };
}

export function interfaceCardRect(card: CanvasContent) {
  if (card.templateRole === 'preview') return { x: 504, y: 0, width: 344, height: 880 };
  const rects = { elements: { y: 0, height: 216 }, layout: { y: 232, height: 208 }, purpose: { y: 456, height: 160 }, style: { y: 632, height: 248 } };
  const rect = card.templateRole && card.templateRole in rects ? rects[card.templateRole as keyof typeof rects] : undefined;
  if (rect) return { x: 0, width: 400, ...rect };
  const taskIndex = interfaceTasks.findIndex(task => card.id === `interface-task-${task.id}` && card.interfaceTask === task.id);
  return taskIndex >= 0 ? { x: 1040 + taskIndex % 3 * 416, y: Math.floor(taskIndex / 3) * 460, width: 384, height: 420 } : undefined;
}
