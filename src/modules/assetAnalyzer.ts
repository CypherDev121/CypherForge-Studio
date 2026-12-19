import { moduleForExtension, type ModuleId } from './catalog';

export type AssetSupport = 'mesh' | 'metadata' | 'rage-binary' | 'texture' | 'unknown';

export interface AssetRecord {
  id: string;
  file: File;
  name: string;
  extension: string;
  size: number;
  moduleId: ModuleId | 'unclassified';
  support: AssetSupport;
  notes: string[];
  metadata: Record<string, string>;
}

const meshExtensions = new Set(['.glb', '.gltf', '.obj']);
const metadataExtensions = new Set(['.meta', '.xml', '.json']);
const rageBinaryExtensions = new Set(['.ydr', '.yft', '.ydd', '.ytd', '.ybn', '.ymap', '.ytyp', '.ymf', '.ymt', '.yld', '.ycd']);
const textureExtensions = new Set(['.png', '.jpg', '.jpeg', '.webp', '.dds']);

export function extensionOf(name: string): string {
  const index = name.lastIndexOf('.');
  return index >= 0 ? name.slice(index).toLowerCase() : '';
}

function supportFor(extension: string): AssetSupport {
  if (meshExtensions.has(extension)) return 'mesh';
  if (metadataExtensions.has(extension)) return 'metadata';
  if (rageBinaryExtensions.has(extension)) return 'rage-binary';
  if (textureExtensions.has(extension)) return 'texture';
  return 'unknown';
}

function notesFor(record: Pick<AssetRecord, 'extension' | 'support' | 'name'>): string[] {
  const notes: string[] = [];
  if (record.support === 'rage-binary') {
    notes.push('Format binaire RAGE détecté. Rendu local expérimental disponible pour les modèles, textures, ymap et ytyp.');
  }
  if (record.extension === '.ymap' || record.extension === '.ytyp') {
    notes.push('Vérifier la présence du _manifest.ymf dans le pack final.');
  }
  if (record.extension === '.ydd') {
    notes.push('Vérifier la numérotation contiguë du composant freemode.');
  }
  if (record.extension === '.yft') {
    notes.push('Contrôler le poids du fragment et la présence de la version _hi si nécessaire.');
  }
  if (record.name.includes(' ')) {
    notes.push('Le nom contient des espaces : préférer snake_case pour FiveM.');
  }
  return notes;
}

function firstText(root: Document, tagNames: string[]): string {
  for (const tagName of tagNames) {
    const node = root.getElementsByTagName(tagName).item(0);
    const value = node?.textContent?.trim();
    if (value) return value;
  }
  return '';
}

async function readMetadata(file: File): Promise<Record<string, string>> {
  const extension = extensionOf(file.name);
  if (!metadataExtensions.has(extension) || file.size > 8 * 1024 * 1024) return {};
  const text = await file.text();
  if (extension === '.json') {
    try {
      const parsed = JSON.parse(text) as Record<string, unknown>;
      return Object.fromEntries(
        Object.entries(parsed)
          .filter(([, value]) => ['string', 'number', 'boolean'].includes(typeof value))
          .slice(0, 20)
          .map(([key, value]) => [key, String(value)])
      );
    } catch {
      return { erreur: 'JSON invalide' };
    }
  }

  try {
    const documentXml = new DOMParser().parseFromString(text, 'application/xml');
    if (documentXml.getElementsByTagName('parsererror').length > 0) {
      return { erreur: 'XML invalide' };
    }
    const result: Record<string, string> = {};
    const mappings: Record<string, string[]> = {
      modelName: ['modelName', 'Model'],
      textureDictionary: ['txdName'],
      handling: ['handlingId'],
      weaponName: ['Name'],
      type: ['type'],
      layout: ['layout']
    };
    for (const [key, tags] of Object.entries(mappings)) {
      const value = firstText(documentXml, tags);
      if (value) result[key] = value;
    }
    return result;
  } catch {
    return { erreur: 'Lecture XML impossible' };
  }
}

export async function analyzeFiles(files: File[]): Promise<AssetRecord[]> {
  const records = await Promise.all(files.map(async (file, index) => {
    const extension = extensionOf(file.name);
    const support = supportFor(extension);
    const module = moduleForExtension(extension);
    const partial = { extension, support, name: file.name };
    return {
      id: `${Date.now()}-${index}-${file.name}`,
      file,
      name: file.name,
      extension,
      size: file.size,
      moduleId: module?.id ?? 'unclassified',
      support,
      notes: notesFor(partial),
      metadata: await readMetadata(file)
    } satisfies AssetRecord;
  }));
  return records.sort((a, b) => a.name.localeCompare(b.name));
}
