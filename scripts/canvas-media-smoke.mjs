import { ipcMain } from 'electron';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { canvasCapabilities, createCanvasService, generateCanvasContent } from '../bridge/canvas-ai.mjs';
import { verifyCanvasConnections } from './canvas-connections-smoke.mjs';

const environment = { LLM_BASE_URL: 'https://example.invalid/v1', LLM_API_KEY: 'offline-fixture', LLM_MODEL_GENERAL: 'test-writer', VISION_MODEL: 'test-vision', VIDEO_MODEL: 'test-video', IMAGE_MODEL: 'test-image' };
const calls = [];
let fixtureImage;
export function installCanvasAiFixtures() {
  const service = createCanvasService((input, options) => generateCanvasContent(input, { ...options, environment, request: async (url, request) => {
    const body = JSON.parse(request.body);
    calls.push({ url, body });
    const prompt = body.prompt || body.messages?.[1]?.content?.[0]?.text || '';
    if (prompt.includes('[fail]')) return new Response('fixture failure', { status: 503 });
    if (prompt.includes('[slow]')) await new Promise((_, reject) => request.signal.addEventListener('abort', () => reject(new Error('Stopped')), { once: true }));
    if (body.model === 'test-image') return Response.json({ data: [{ b64_json: fixtureImage.split(',')[1] }] });
    return Response.json({ choices: [{ finish_reason: 'stop', message: { content: body.model === 'test-writer' ? 'WEARABLE / FORM STUDY\n\nA curved modular shell wraps the wrist. Separate the soft contact band from the rigid enclosure. Add an adjustable clasp and allow clearance around the joint.\n\nKeep the contact edges rounded. Treat these as concept dimensions until wearer measurements are available.' : body.model === 'test-video' ? 'Video observations: the yellow form moves across the selected timestamps. Audio and intermediate frames were not supplied.' : 'Image observations: a pale curved enclosure with a yellow clasp and dark contact band. The hidden surfaces and true scale are uncertain.' } }] });
  } }));
  ipcMain.handle('canvas:capabilities', () => canvasCapabilities(environment));
  ipcMain.handle('canvas:generate', (_event, input) => service.generate(input));
  ipcMain.handle('canvas:cancel', (_event, id) => service.cancel(id));
}

export async function verifyCanvasMedia(window, output) {
  const execute = script => window.webContents.executeJavaScript(`(async () => { const wait = ms => new Promise(resolve => setTimeout(resolve, ms)); const check = (condition, message) => { if (!condition) throw new Error(message); }; const button = (root, ...labels) => [...root.querySelectorAll('button')].find(item => labels.includes(item.textContent.trim())); const edit = async card => { card.querySelector('.canvas-card-move-surface')?.click(); await wait(40); }; const prompt = async (card, text) => { await edit(card); if (!card.querySelector('textarea')) { card.querySelector('button[aria-expanded]').click(); await wait(50); } const input = card.querySelector('textarea'); input.value = text; input._valueTracker?.setValue(''); input.dispatchEvent(new Event('input', { bubbles: true })); }; const last = kind => [...document.querySelectorAll('[data-canvas-card="'+kind+'"]')].at(-1); ${script} })()`);
  fixtureImage = await execute(`
    const canvas = document.createElement('canvas'); canvas.width = 600; canvas.height = 400;
    const ctx = canvas.getContext('2d'); ctx.fillStyle = '#151711'; ctx.fillRect(0,0,600,400);
    ctx.strokeStyle = '#373c2c'; ctx.lineWidth = 1; for (let x=0;x<600;x+=25) { ctx.beginPath(); ctx.moveTo(x,0); ctx.lineTo(x,400); ctx.stroke(); } for (let y=0;y<400;y+=25) { ctx.beginPath(); ctx.moveTo(0,y); ctx.lineTo(600,y); ctx.stroke(); }
    ctx.strokeStyle = '#393e30'; ctx.lineWidth = 60; ctx.beginPath(); ctx.ellipse(300,220,150,95,0,0,Math.PI*2); ctx.stroke();
    ctx.strokeStyle = '#d5d6bc'; ctx.lineWidth = 38; ctx.beginPath(); ctx.ellipse(300,205,155,85,0,Math.PI,Math.PI*2); ctx.stroke();
    ctx.fillStyle = '#d6ff00'; ctx.fillRect(420,200,55,42); ctx.fillStyle = '#181a12'; ctx.fillRect(432,211,30,20);
    ctx.fillStyle = '#d5d6bc'; ctx.font = '16px monospace'; ctx.fillText('WEARABLE / FORM STUDY',34,42); ctx.font='11px monospace'; ctx.fillText('LOCAL TEST FIXTURE',34,365);
    return canvas.toDataURL('image/png');
  `);
  await writeFile(path.join(output, 'test-reference.png'), Buffer.from(fixtureImage.split(',')[1], 'base64'));
  await execute(`
    const bytes = Uint8Array.from(atob(${JSON.stringify(fixtureImage.split(',')[1])}), character => character.charCodeAt(0));
    const transfer = new DataTransfer(); transfer.items.add(new File([bytes], 'wearable-reference.png', { type: 'image/png' }));
    const file = document.querySelector('[data-testid="canvas-media-input"]'); file.files = transfer.files; file.dispatchEvent(new Event('change', { bubbles: true }));
    for(let i=0;i<100&&!last('image');i++) await wait(30);
    check(last('image')?.querySelector('img'), 'Imported image creates a real preview card');
    await wait(100);
    const imageCard = last('image'), image = imageCard.querySelector('img');
    const imageBounds = image.getBoundingClientRect(), cardBounds = imageCard.getBoundingClientRect();
    const toolbarBounds = imageCard.querySelector('.canvas-image-toolbar').getBoundingClientRect();
    check(Math.abs(cardBounds.height - imageBounds.height) < 1 && Math.abs(cardBounds.width - imageBounds.width) < 1, 'Image node has no surrounding panel or padding');
    check(Math.abs(imageBounds.width / imageBounds.height - image.naturalWidth / image.naturalHeight) < 0.01, 'Image keeps its original aspect ratio');
    check(toolbarBounds.bottom < imageBounds.top && Math.abs(toolbarBounds.right - imageBounds.right) < 1, 'Image actions sit outside the image at its top right');
    const caption = imageCard.querySelector('.canvas-image-caption').getBoundingClientRect();
    check(caption.top > imageBounds.bottom && Math.abs(caption.left - imageBounds.left) < 1 && !imageCard.querySelector('.canvas-image-tools .canvas-card-header'), 'Filename is below the image at the left, with no top title');
    await edit(imageCard);
    const nameButton = () => imageCard.querySelector('.canvas-image-name');
    const extension = nameButton().textContent.split('.').at(-1);
    const setName = async value => { const input = imageCard.querySelector('.canvas-image-caption input'); input.value = value; input._valueTracker?.setValue(''); input.dispatchEvent(new Event('input', { bubbles: true })); await wait(30); return input; };
    nameButton().click(); await wait(50); let name = await setName('wearable-shell.png'); name.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); await wait(50);
    check(nameButton().textContent === 'wearable-shell.' + extension, 'Filename commits with Enter and retains the actual image format');
    nameButton().click(); await wait(30); name = await setName('discarded.png'); name.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); await wait(30);
    check(nameButton().textContent === 'wearable-shell.' + extension, 'Escape cancels renaming');
    nameButton().click(); await wait(30); name = await setName('   '); name.dispatchEvent(new FocusEvent('focusout', { bubbles: true })); await wait(30);
    check(nameButton().textContent === 'wearable-shell.' + extension, 'Blank filename preserves the existing name');
    nameButton().click(); await wait(30); name = await setName('wrist-enclosure.png'); name.dispatchEvent(new FocusEvent('focusout', { bubbles: true })); await wait(30);
    check(nameButton().textContent === 'wrist-enclosure.' + extension, 'Blur saves filename');
    const anchorClick = HTMLAnchorElement.prototype.click; let downloaded;
    HTMLAnchorElement.prototype.click = function () { downloaded = this.download; };
    try { imageCard.querySelector('[aria-label="下载内容"],[aria-label="Download content"]').click(); } finally { HTMLAnchorElement.prototype.click = anchorClick; }
    check(downloaded === 'wrist-enclosure.' + extension, 'Download uses the edited filename');
    imageCard.querySelector('button[aria-expanded]').click(); await wait(50);
    const width = imageCard.querySelector('input[type="range"]');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(width, '540'); width.dispatchEvent(new Event('input', { bubbles: true })); await wait(100);
    check(Math.abs(parseFloat(imageCard.style.width) - 540) < 1, 'Image width can be changed from external settings');
    imageCard.querySelector('button[aria-expanded]').click(); await wait(50);
    last('image').querySelector('input[type="checkbox"]').click();
    button(document.querySelector('.canvas-add-toolbar'),'生文','Generate text').click(); await wait(100);
    const card = last('text'); await prompt(card,'Write a short wearable design concept using the reference.'); await wait(50); card.querySelector('.canvas-run').click();
    for(let i=0;i<100&&!card.querySelector('.canvas-generated-text');i++) await wait(30);
    check(card.textContent.includes('curved modular shell'), 'Text generation returns through actual bridge service');
    check(document.querySelectorAll('[data-content-link]').length === 1, 'Reference is connected to its result');
    card.querySelector('input[type="checkbox"]').click();
    button(document.querySelector('.canvas-add-toolbar'),'生图','Generate image').click(); await wait(100);
    const picture = last('image'); await prompt(picture,'A refined wearable wrist enclosure concept.'); await wait(50); picture.querySelector('.canvas-run').click();
    for(let i=0;i<100&&!picture.querySelector('img');i++) await wait(30);
    check(picture.querySelector('img')?.naturalWidth > 0, 'Image generation returns and decodes');
    check(document.querySelectorAll('[data-content-link]').length === 3, 'Image and text both feed the image result');
    await prompt(picture,'[fail]'); await wait(50); picture.querySelector('.canvas-run').click(); await wait(150);
    check(picture.querySelector('[role="alert"]')?.textContent.includes('503'), 'Provider errors are shown in card');
    check(picture.querySelector('img'), 'A failed regeneration preserves the previous output');
    await prompt(picture,'[slow]'); await wait(50); picture.querySelector('.canvas-run').click(); await wait(100); picture.querySelector('.canvas-run').click(); await wait(100);
    check(picture.querySelector('[role="alert"]')?.textContent.includes('Stopped'), 'Stop cancels an in-flight canvas task');
    await prompt(picture,'A refined wearable wrist enclosure concept.'); await wait(50); picture.querySelector('.canvas-run').click(); await wait(150);
    picture.querySelector('button[aria-expanded]').click(); await wait(50);
    document.querySelector('[aria-label="适应画布"],[aria-label="Fit canvas"]').click(); await wait(250);
  `);
  window.setSize(1920, 1080);
  const savedAnchors = await verifyCanvasConnections(window);
  await execute(`
    await wait(100); document.querySelector('[aria-label="适应画布"],[aria-label="Fit canvas"]').click(); await wait(100);
    document.querySelector('[aria-label="Open settings"],[aria-label="打开设置"]').click(); await wait(50);
    button(document,'Light','白色').click(); button(document,'English','英文').click(); await wait(50);
    document.querySelector('[aria-label="Open settings"],[aria-label="打开设置"]').click(); await wait(200);
    check(document.querySelector('.theme-light'),'Media canvas uses the light theme');
    check(button(document.querySelector('.canvas-add-toolbar'),'Generate image'),'Media toolbar is localized');
  `);
  await writeFile(path.join(output, 'canvas-media-light.png'), (await window.webContents.capturePage()).toPNG());
  await execute(`
    document.querySelector('[aria-label="Open settings"],[aria-label="打开设置"]').click(); await wait(50);
    button(document,'Dark','黑色').click(); await wait(50);
    document.querySelector('[aria-label="Open settings"],[aria-label="打开设置"]').click(); await wait(150);
    check(document.querySelector('.theme-dark'),'Media canvas uses the dark theme');
  `);
  await writeFile(path.join(output, 'canvas-media-dark.png'), (await window.webContents.capturePage()).toPNG());
  await execute(`
    const source = [...document.querySelectorAll('[data-canvas-card="image"]')][0]; await edit(source); button(source,'理解','Understand').click(); await wait(100);
    const analysis = last('text'); await edit(analysis); analysis.querySelector('.canvas-run').click(); await wait(150);
    check(analysis.textContent.includes('Image observations'), 'Standalone image understanding works');
    const generateSource = [...document.querySelectorAll('[data-canvas-card="image"]')][0];
    const generateButton = button(generateSource, '生成', 'Generate');
    check(generateButton, 'Toolbar 生成 button exists: ' + JSON.stringify([...generateSource.querySelectorAll('button')].map(item => item.textContent.trim())));
    generateButton.click(); await wait(100);
    const generated = last('image');
    check(generated && generated !== generateSource, 'Toolbar 生成 creates a separate image draft card');
    await prompt(generated, 'A rounded shell inspired by the reference.'); await wait(50); generated.querySelector('.canvas-run').click();
    for (let i = 0; i < 100 && !generated.querySelector('img'); i++) await wait(30);
    check(generated.querySelector('img')?.naturalWidth > 0, 'Toolbar 生成 runs with the image as reference');
    const canvas = document.createElement('canvas'); canvas.width=240; canvas.height=160; const ctx=canvas.getContext('2d');
    const stream = canvas.captureStream(10), chunks=[]; const recorder=new MediaRecorder(stream,{mimeType:'video/webm;codecs=vp8'});
    recorder.ondataavailable=event=>{if(event.data.size)chunks.push(event.data);};
    const stopped=new Promise(resolve=>recorder.onstop=resolve); recorder.start();
    for(let i=0;i<12;i++){ctx.fillStyle='#172017';ctx.fillRect(0,0,240,160);ctx.fillStyle='#d6ff00';ctx.fillRect(10+i*14,45,50,70);ctx.fillStyle='#ffffff';ctx.font='bold 24px sans-serif';ctx.fillText(String(i),20,30);await wait(110);}
    recorder.stop(); await stopped; stream.getTracks().forEach(track=>track.stop());
    const transfer=new DataTransfer();transfer.items.add(new File(chunks,'motion.webm',{type:'video/webm'}));
    const input=document.querySelector('[data-testid="canvas-media-input"]');input.files=transfer.files;input.dispatchEvent(new Event('change',{bubbles:true}));
    let confirm;
    for(let i=0;i<300;i++){confirm=[...document.querySelectorAll('dialog button')].find(item=>/^(Add \\d+ reference frames|加入 \\d+ 张参考帧)$/.test(item.textContent.trim())&&!item.disabled);if(confirm)break;await wait(50);}
    check(confirm,'Canvas video opens the existing frame picker');confirm.click();
    for(let i=0;i<100&&!last('video');i++)await wait(50);
    check(last('video')?.querySelectorAll('figure').length>0,'Video card retains selected timestamped frames');
    await edit(last('video')); button(last('video'),'理解','Understand').click();await wait(100);await edit(last('text'));last('text').querySelector('.canvas-run').click();await wait(150);
    check(last('text').textContent.includes('Video observations'),'Video understanding uses its dedicated route');
    window.__canvasMediaCount=document.querySelectorAll('[data-content-id]').length;
    await wait(400);
  `);
  const count = await execute('return window.__canvasMediaCount;');
  await execute(`document.querySelector('[aria-label="切换创作画布"],[aria-label="Toggle creation canvas"]').click(); await wait(80); document.querySelector('[aria-label="切换创作画布"],[aria-label="Toggle creation canvas"]').click(); await wait(200); check(document.querySelectorAll('[data-content-id]').length === ${count}, 'Media survives unmount and remount');`);
  await window.loadFile(path.join(path.dirname(path.dirname(fileURLToPath(import.meta.url))), 'dist-electron/renderer/index.html'));
  await execute(`
    await wait(700);document.querySelector('[aria-label="切换生成方式"],[aria-label="Switch generation method"]').click();await wait(50);document.querySelector('[aria-label="生成方式 BRep"],[aria-label="Generation method BRep"]').click();await wait(200);
    document.querySelector('[aria-label="切换创作画布"],[aria-label="Toggle creation canvas"]').click();await wait(250);
    check(document.querySelectorAll('[data-content-id]').length === ${count},'Media, prompts and results survive full reload');
    check(parseFloat(document.querySelector('[data-canvas-card="image"]').style.width) === 540, 'Image width survives reload');
    check(/^wrist-enclosure[.](png|jpg|webp)$/.test(document.querySelector('[data-canvas-card="image"] .canvas-image-name').textContent), 'Edited filename survives full reload');
    const expectedAnchors = ${JSON.stringify(savedAnchors)};
    for (const endpoint of ['source', 'target']) {
      const handle = [...document.querySelectorAll('.canvas-endpoint')].find(item => item.dataset.connectionId === expectedAnchors.id && item.dataset.endpoint === endpoint);
      check(handle && handle.dataset.anchorSide === expectedAnchors[endpoint].side && handle.dataset.anchorOffset === expectedAnchors[endpoint].offset, 'Connection points survive full reload');
    }
    check(last('video').querySelectorAll('img').length>0,'Video frames survive reload');
    const source=[...document.querySelectorAll('[data-content-id]')][0];await edit(source);source.querySelector('[aria-label="删除内容卡片"],[aria-label="Delete content card"]').click();await wait(80);
    check(document.querySelectorAll('[data-content-id]').length===${count-1},'Deleting an imported card removes only that card');
    check(![...document.querySelectorAll('.canvas-endpoint')].some(item => item.dataset.connectionId === expectedAnchors.id), 'Deleting a source removes its connection handles');
  `);
  if (!calls.some(call => call.body.model === 'test-video') || !calls.some(call => call.body.model === 'test-vision') || !calls.some(call => call.body.model === 'test-image') || !calls.some(call => call.body.model === 'test-writer')) throw new Error('Not all canvas model routes were exercised');
  return ['image import and preview', 'bottom-left image filename editing, cancellation, download and persistence', 'connection endpoints drag across all four edges, precise controls and independent reset', 'connection points follow moved/resized images and survive reload', 'text and image generation with selected references', 'image and timestamped video understanding', 'provider error and cancellation', 'content persistence and deletion', 'media dark/light screenshots'];
}
