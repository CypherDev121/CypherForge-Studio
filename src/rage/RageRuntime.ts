import * as THREE from 'three';
import type { AssetRecord } from '../modules/assetAnalyzer';
import { parseYdr, parseYdd } from '../vendor/gta-preview/formats/drawable';
import { parseYft } from '../vendor/gta-preview/formats/yft';
import { parseYtd } from '../vendor/gta-preview/formats/ytd';
import { parseYmap } from '../vendor/gta-preview/formats/ymap';
import { parseYtyp } from '../vendor/gta-preview/formats/ytyp';
import type { ArchetypeData, DrawableData, EntityData } from '../vendor/gta-preview/shared/model';
import { availableLod, boxHelper, buildDrawable, TextureStore, type RenderOptions } from '../vendor/gta-preview/webview/scene';

const TEXTURE_SIZE_SINGLE = 1024;
const TEXTURE_SIZE_SCENE = 512;
const MAX_SCENE_ENTITIES = 700;

export interface RageBuildResult {
  objects: THREE.Object3D[];
  message: string;
}

interface ResolvedDrawable {
  drawable: DrawableData;
  source: string;
}

function normalizeName(name: string): string {
  return name.toLowerCase().replace(/\.(ydr|ydd|yft|ytd|ytyp|ymap|ybn)$/i, '').trim();
}

function baseName(fileName: string): string {
  const leaf = fileName.split(/[\\/]/).pop() ?? fileName;
  return normalizeName(leaf);
}

async function bytesOf(file: File): Promise<Uint8Array> {
  return new Uint8Array(await file.arrayBuffer());
}

/** Entity transform. CEntityDef stores the inverse rotation, so conjugate it. */
function entityMatrix(entity: EntityData): THREE.Matrix4 {
  const [x, y, z, w] = entity.rotation;
  const rotation = new THREE.Quaternion(-x, -y, -z, w).normalize();
  return new THREE.Matrix4().compose(
    new THREE.Vector3(...entity.position),
    rotation,
    new THREE.Vector3(...entity.scale)
  );
}

export class RageRuntime {
  readonly textureStore = new TextureStore();
  private readonly renderOptions: RenderOptions = {
    textures: true,
    wireframe: false,
    vertexColors: false,
    doubleSided: true
  };
  private readonly buildCache = new Map<object, unknown>();
  private readonly drawableCache = new Map<string, Promise<DrawableData[]>>();
  private readonly parsedTextureFiles = new Set<string>();
  private readonly archetypes = new Map<string, ArchetypeData>();

  constructor(private readonly getAssets: () => AssetRecord[]) {}

  async renderAsset(asset: AssetRecord): Promise<RageBuildResult> {
    switch (asset.extension) {
      case '.ydr':
      case '.ydd':
      case '.yft':
        return this.renderDrawableAsset(asset);
      case '.ytd':
        return this.loadTextureFile(asset, TEXTURE_SIZE_SINGLE, true);
      case '.ymap':
        return this.buildYmapScene(asset);
      case '.ytyp':
        return this.buildYtypScene(asset);
      default:
        throw new Error(`Le rendu RAGE n'est pas encore implémenté pour ${asset.extension || 'ce format'}.`);
    }
  }

  private async renderDrawableAsset(asset: AssetRecord): Promise<RageBuildResult> {
    const drawables = await this.loadDrawableFile(asset);
    await this.ensureTextures(drawables, TEXTURE_SIZE_SINGLE);
    const objects = drawables.map((drawable, index) => {
      const object = this.buildDrawableObject(drawable);
      if (drawables.length > 1) object.position.x = index * Math.max(drawable.radius * 2.4, 2);
      return object;
    });
    const external = drawables.filter((drawable) => drawable.hasExternalTextures).length;
    return {
      objects,
      message: `${drawables.length} drawable(s) RAGE rendu(s). ${external ? `${external} utilise(nt) des textures externes.` : 'Textures embarquées ou absence de texture détectée.'}`
    };
  }

  private buildDrawableObject(drawable: DrawableData): THREE.Group {
    this.textureStore.add(drawable.textures, 'embedded');
    return buildDrawable(drawable, availableLod(drawable, 'high'), this.textureStore, this.renderOptions, this.buildCache);
  }

  private async loadDrawableFile(asset: AssetRecord, maxSize = TEXTURE_SIZE_SINGLE): Promise<DrawableData[]> {
    let cached = this.drawableCache.get(asset.id);
    if (!cached) {
      cached = (async () => {
        const bytes = await bytesOf(asset.file);
        if (asset.extension === '.ydr') return [parseYdr(bytes, { maxSize })];
        if (asset.extension === '.ydd') return parseYdd(bytes, { maxSize });
        if (asset.extension === '.yft') return parseYft(bytes, { maxSize });
        throw new Error(`${asset.name} n'est pas un drawable RAGE.`);
      })();
      this.drawableCache.set(asset.id, cached);
    }
    return cached;
  }

  private async loadTextureFile(asset: AssetRecord, maxSize: number, force = false): Promise<RageBuildResult> {
    if (this.parsedTextureFiles.has(asset.id) && !force) {
      return { objects: [], message: `${asset.name} est déjà chargé dans la bibliothèque de textures.` };
    }
    const textures = parseYtd(await bytesOf(asset.file), { maxSize });
    this.textureStore.add(textures, asset.name);
    this.parsedTextureFiles.add(asset.id);
    return { objects: [], message: `${textures.length} texture(s) chargée(s) depuis ${asset.name}.` };
  }

  private async ensureTextures(drawables: DrawableData[], maxSize: number, hints: string[] = []): Promise<void> {
    for (const drawable of drawables) this.textureStore.add(drawable.textures, 'embedded');
    const wanted = new Set(
      drawables.flatMap((drawable) => drawable.shaders.flatMap((shader) => shader.textures.map((texture) => texture.texture.toLowerCase())))
    );
    if (wanted.size === 0) return;

    const hintSet = new Set(hints.map(normalizeName).filter(Boolean));
    const records = this.getAssets()
      .filter((asset) => asset.extension === '.ytd')
      .sort((a, b) => Number(hintSet.has(baseName(b.name))) - Number(hintSet.has(baseName(a.name))));

    for (const record of records) {
      if ([...wanted].every((name) => this.textureStore.has(name))) break;
      if (this.parsedTextureFiles.has(record.id)) continue;
      try {
        await this.loadTextureFile(record, maxSize);
      } catch {
        // Une texture corrompue ne doit pas empêcher le rendu du reste de la scène.
      }
    }
  }

  private knownNames(): string[] {
    const names = new Set<string>();
    for (const asset of this.getAssets()) {
      names.add(baseName(asset.name));
      names.add(asset.name);
    }
    return [...names];
  }

  private async refreshArchetypes(): Promise<void> {
    for (const asset of this.getAssets().filter((item) => item.extension === '.ytyp')) {
      try {
        const ytyp = parseYtyp(await bytesOf(asset.file), { knownNames: this.knownNames() });
        for (const archetype of ytyp.archetypes) {
          if (archetype.name) this.archetypes.set(normalizeName(archetype.name), archetype);
          if (archetype.assetName) this.archetypes.set(normalizeName(archetype.assetName), archetype);
        }
      } catch {
        // Le message précis sera visible si l'utilisateur ouvre directement le .ytyp.
      }
    }
  }

  private async resolveDrawable(name: string): Promise<ResolvedDrawable | undefined> {
    const key = normalizeName(name);
    if (!key) return undefined;

    const archetype = this.archetypes.get(key);
    const candidateNames = [
      key,
      archetype?.assetName ? normalizeName(archetype.assetName) : '',
      archetype?.drawableDictionary ? normalizeName(archetype.drawableDictionary) : ''
    ].filter(Boolean);

    for (const candidate of candidateNames) {
      const record = this.getAssets().find((asset) =>
        ['.ydr', '.ydd', '.yft'].includes(asset.extension) && baseName(asset.name) === candidate
      );
      if (!record) continue;
      try {
        const drawables = await this.loadDrawableFile(record, TEXTURE_SIZE_SCENE);
        const exact = drawables.find((drawable) => normalizeName(drawable.name) === candidate || normalizeName(drawable.name) === key);
        return { drawable: exact ?? drawables[0], source: record.name };
      } catch {
        continue;
      }
    }
    return undefined;
  }

  private placeholder(entity: EntityData): THREE.Object3D {
    const archetype = this.archetypes.get(normalizeName(entity.archetype));
    const hasBounds = archetype && archetype.bbMax.some((value, index) => value > archetype.bbMin[index]);
    const helper = hasBounds
      ? boxHelper(archetype.bbMin, archetype.bbMax, entity.isMloInstance ? 0xf0abfc : 0x8a8f98)
      : boxHelper([-0.25, -0.25, 0], [0.25, 0.25, 0.5], entity.isMloInstance ? 0xf0abfc : 0x8a8f98);
    helper.userData.placeholder = true;
    return helper;
  }

  private async buildEntity(entity: EntityData, depth: number, stats: { loaded: number; missing: number; mlo: number }): Promise<THREE.Group> {
    const group = new THREE.Group();
    group.name = entity.archetype || 'entity';
    group.matrixAutoUpdate = false;
    group.matrix.copy(entityMatrix(entity));

    if (entity.isMloInstance && depth < 4) {
      stats.mlo += 1;
      const archetype = this.archetypes.get(normalizeName(entity.archetype));
      if (archetype?.mlo) {
        for (const child of archetype.mlo.entities) {
          group.add(await this.buildEntity(child, depth + 1, stats));
        }
        return group;
      }
    }

    const resolved = await this.resolveDrawable(entity.archetype);
    if (resolved) {
      stats.loaded += 1;
      group.add(this.buildDrawableObject(resolved.drawable));
    } else {
      stats.missing += 1;
      group.add(this.placeholder(entity));
    }
    return group;
  }

  interiorFocus(root: THREE.Object3D): THREE.Vector3 | undefined {
    const entry = [...this.archetypes.entries()].find(([, archetype]) => archetype.mlo?.rooms.length);
    if (!entry) return undefined;
    const [key, archetype] = entry;
    let instance: THREE.Object3D | undefined;
    root.traverse((object) => {
      if (!instance && normalizeName(object.name) === key) instance = object;
    });
    if (!instance) return undefined;
    const rooms = archetype.mlo?.rooms.filter((room) => room.name && room.name.toLowerCase() !== 'limbo') ?? [];
    const room = rooms.sort((a, b) => {
      const volumeA = Math.max(0.1, a.bbMax[0] - a.bbMin[0]) * Math.max(0.1, a.bbMax[1] - a.bbMin[1]) * Math.max(0.1, a.bbMax[2] - a.bbMin[2]);
      const volumeB = Math.max(0.1, b.bbMax[0] - b.bbMin[0]) * Math.max(0.1, b.bbMax[1] - b.bbMin[1]) * Math.max(0.1, b.bbMax[2] - b.bbMin[2]);
      return volumeB - volumeA;
    })[0];
    if (!room) return undefined;
    const local = new THREE.Vector3(
      (room.bbMin[0] + room.bbMax[0]) / 2,
      (room.bbMin[1] + room.bbMax[1]) / 2,
      room.bbMin[2] + 1.6
    );
    instance.updateWorldMatrix(true, false);
    return local.applyMatrix4(instance.matrixWorld);
  }

  private async buildYmapScene(asset: AssetRecord): Promise<RageBuildResult> {
    await this.refreshArchetypes();
    const ymap = parseYmap(await bytesOf(asset.file), { knownNames: this.knownNames() });
    const entities = ymap.entities.slice(0, MAX_SCENE_ENTITIES);
    const root = new THREE.Group();
    root.name = ymap.name || asset.name;
    const stats = { loaded: 0, missing: 0, mlo: 0 };
    const drawablesForTextures: DrawableData[] = [];

    for (const entity of entities) {
      root.add(await this.buildEntity(entity, 0, stats));
    }

    const allDrawables = [...this.drawableCache.values()];
    const resolvedDrawables = (await Promise.allSettled(allDrawables)).flatMap((result) => result.status === 'fulfilled' ? result.value : []);
    drawablesForTextures.push(...resolvedDrawables);
    const textureHints = [...this.archetypes.values()].map((archetype) => archetype.textureDictionary).filter(Boolean);
    await this.ensureTextures(drawablesForTextures, TEXTURE_SIZE_SCENE, textureHints);
    this.textureStore.refresh();

    const truncated = ymap.entities.length > entities.length ? ` Limité à ${MAX_SCENE_ENTITIES} entités sur ${ymap.entities.length}.` : '';
    return {
      objects: [root],
      message: `YMAP assemblé: ${entities.length} entités, ${stats.loaded} modèles trouvés, ${stats.missing} placeholders, ${stats.mlo} MLO.${truncated}`
    };
  }

  private async buildYtypScene(asset: AssetRecord): Promise<RageBuildResult> {
    const ytyp = parseYtyp(await bytesOf(asset.file), { knownNames: this.knownNames() });
    for (const archetype of ytyp.archetypes) {
      if (archetype.name) this.archetypes.set(normalizeName(archetype.name), archetype);
      if (archetype.assetName) this.archetypes.set(normalizeName(archetype.assetName), archetype);
    }

    const root = new THREE.Group();
    root.name = ytyp.name || asset.name;
    const stats = { loaded: 0, missing: 0, mlo: 0 };
    const visibleArchetypes = ytyp.archetypes.slice(0, 80);
    let offset = 0;

    for (const archetype of visibleArchetypes) {
      const local = new THREE.Group();
      local.name = archetype.name || archetype.assetName || 'archetype';
      if (archetype.mlo) {
        stats.mlo += 1;
        for (const entity of archetype.mlo.entities) {
          local.add(await this.buildEntity(entity, 1, stats));
        }
      } else {
        const resolved = await this.resolveDrawable(archetype.name || archetype.assetName);
        if (resolved) {
          stats.loaded += 1;
          local.add(this.buildDrawableObject(resolved.drawable));
        } else {
          stats.missing += 1;
          local.add(boxHelper(archetype.bbMin, archetype.bbMax, 0x8a8f98));
        }
      }
      local.position.x = offset;
      offset += Math.max(archetype.bsRadius * 2.5, 6);
      root.add(local);
    }

    const resolvedDrawables = (await Promise.allSettled([...this.drawableCache.values()])).flatMap((result) => result.status === 'fulfilled' ? result.value : []);
    await this.ensureTextures(resolvedDrawables, TEXTURE_SIZE_SCENE, ytyp.archetypes.map((archetype) => archetype.textureDictionary).filter(Boolean));
    this.textureStore.refresh();

    const truncated = ytyp.archetypes.length > visibleArchetypes.length ? ` Limité à 80 archétypes sur ${ytyp.archetypes.length}.` : '';
    return {
      objects: [root],
      message: `YTYP assemblé: ${visibleArchetypes.length} archétypes, ${stats.loaded} modèles trouvés, ${stats.missing} placeholders, ${stats.mlo} MLO.${truncated}`
    };
  }
}
