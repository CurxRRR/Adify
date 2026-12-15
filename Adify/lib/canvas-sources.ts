import { imageReference, type ModelingReference } from './reference-media';
import { interfaceBrief, readInterfaceSettings } from './interface-design';
import type { CanvasContent } from './canvas-content';

export async function collectCardSources(card: CanvasContent, cards: CanvasContent[]) {
  const references: ModelingReference[] = [];
  const sourceText: string[] = [];
  if (card.interfaceSnapshot) {
    const settings = readInterfaceSettings(card.interfaceSnapshot);
    references.push(...settings.styleReferences);
    sourceText.push(interfaceBrief(settings));
  }
  for (const source of cards.filter(item => card.sourceIds.includes(item.id))) {
    if (source.interfaceSettings) {
      if (card.interfaceSnapshot) continue;
      const settings = readInterfaceSettings(source.interfaceSettings);
      references.push(...settings.styleReferences);
      sourceText.push(interfaceBrief(settings));
    } else if (source.kind === 'video') {
      references.push(...(source.frames || []).map(frame => ({ ...frame, id: crypto.randomUUID() })));
    } else if (source.imageUrl) {
      const [header, base64] = source.imageUrl.split(',');
      const bytes = Uint8Array.from(atob(base64), character => character.charCodeAt(0));
      references.push(await imageReference(new File([bytes], source.title.slice(0, 120), { type: header.slice(5, header.indexOf(';')) })));
    } else if (source.text) sourceText.push(`${source.title}\n${source.text}`);
  }
  return { references, sourceText };
}
