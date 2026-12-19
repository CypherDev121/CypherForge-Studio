import './styles.css';
import type { Object3D } from 'three';
import { analyzeFiles, type AssetRecord } from './modules/assetAnalyzer';
import { forgeModules, type ModuleId } from './modules/catalog';
import { button, clearChildren, el, formatBytes } from './security/dom';
import { ForgeViewer } from './viewer/ForgeViewer';
import { RageRuntime } from './rage/RageRuntime';
import {
  assembleMlo,
  exportCatalogModel,
  getCatalogInfo,
  getRageStatus,
  pollJob,
  searchCatalog,
  startCatalogBuild,
  startRpfSearch,
  type CatalogResult,
  type RpfHit
} from './rage/rageApi';

const app = document.querySelector<HTMLDivElement>('#app');
if (!app) throw new Error('Élément #app introuvable');

type ModuleFilter = ModuleId | 'all';

const state = {
  assets: new Map<string, AssetRecord>(),
  selectedModule: 'all' as ModuleFilter,
  selectedAssetId: ''
};

clearChildren(app);
const shell = el('div', 'shell');
const header = el('header', 'topbar');
const brand = el('div', 'brand');
brand.append(el('img', 'brand-icon'), el('div', 'brand-copy'));
const icon = brand.querySelector<HTMLImageElement>('img');
if (icon) {
  icon.src = '/icon.svg';
  icon.alt = '';
}
const brandCopy = brand.querySelector<HTMLDivElement>('.brand-copy');
brandCopy?.append(el('strong', '', 'CypherForge Studio'), el('span', '', 'Pipeline local FiveM / GTA V'));

const actions = el('div', 'actions');
const openButton = button('Importer des assets', 'button primary');
const folderButton = button('Importer un dossier', 'button');
const exportButton = button('Exporter l’inventaire', 'button');
const clearButton = button('Vider la scène', 'button danger-soft');
actions.append(openButton, folderButton, exportButton, clearButton);
header.append(brand, actions);

const workspace = el('main', 'workspace');
const leftPanel = el('aside', 'panel left-panel');
const centerPanel = el('section', 'viewport-panel');
const rightPanel = el('aside', 'panel right-panel');
workspace.append(leftPanel, centerPanel, rightPanel);

const statusBar = el('footer', 'statusbar');
shell.append(header, workspace, statusBar);
app.appendChild(shell);

const fileInput = el('input') as HTMLInputElement;
fileInput.type = 'file';
fileInput.multiple = true;
fileInput.hidden = true;
document.body.appendChild(fileInput);

const folderInput = el('input') as HTMLInputElement;
folderInput.type = 'file';
folderInput.multiple = true;
folderInput.hidden = true;
folderInput.setAttribute('webkitdirectory', '');
folderInput.setAttribute('directory', '');
document.body.appendChild(folderInput);

const moduleList = el('div', 'module-list');
const assetList = el('div', 'asset-list');
const inspector = el('div', 'inspector');
const viewportHost = el('div', 'viewport-host');
const viewportHint = el('div', 'viewport-hint', 'Glissez-déposez des assets — GLB/OBJ et formats RAGE .ydr/.ydd/.yft/.ytd/.ymap/.ytyp rendus localement');
const logPanel = el('div', 'log-panel');

centerPanel.append(viewportHost, viewportHint, logPanel);
leftPanel.append(el('h2', '', 'Modules'), moduleList, el('h2', '', 'Assets'), assetList);

const gtaPanel = el('div', 'gta-panel');
const gtaStatus = el('p', 'gta-status', 'Backend GTA V non interrogé.');
const refreshRageButton = button('Détecter GTA V', 'button small');
const buildCatalogButton = button('Indexer GTA V', 'button small');
const catalogInput = el('input', 'gta-input') as HTMLInputElement;
catalogInput.placeholder = 'prop, chair, bench, weapon…';
const catalogSearchButton = button('Rechercher objets', 'button small primary');
const catalogResults = el('div', 'gta-results');
const rpfInput = el('input', 'gta-input') as HTMLInputElement;
rpfInput.placeholder = 'ex. bahama, sm_16, fib, epsom…';
const rpfSearchButton = button('Rechercher maps/MLO', 'button small');
const extractMloButton = button('Extraire + assembler', 'button small primary');
const rpfResults = el('div', 'gta-results');
const gtaActions = el('div', 'gta-actions');
gtaActions.append(refreshRageButton, buildCatalogButton);
gtaPanel.append(
  gtaStatus,
  gtaActions,
  el('h3', '', 'Objets originaux GTA V'),
  catalogInput,
  catalogSearchButton,
  catalogResults,
  el('h3', '', 'Maps / MLO dans les RPF'),
  rpfInput,
  rpfSearchButton,
  extractMloButton,
  rpfResults
);
rightPanel.append(el('h2', '', 'GTA V original'), gtaPanel, el('h2', '', 'Inspecteur'), inspector);

const viewer = new ForgeViewer(viewportHost);
const rageRuntime = new RageRuntime(() => [...state.assets.values()]);
const rageRenderableExtensions = new Set(['.ydr', '.ydd', '.yft', '.ytd', '.ymap', '.ytyp']);

function displayRageResult(result: { objects: Object3D[] }): void {
  result.objects.forEach((object, index) => viewer.addObject(object, index === 0));
  const interior = result.objects[0] ? rageRuntime.interiorFocus(result.objects[0]) : undefined;
  if (interior) viewer.focusCamera(interior, [4, -5, 1.2]);
}

function log(message: string): void {
  const line = el('div', 'log-line', `[${new Date().toLocaleTimeString()}] ${message}`);
  logPanel.prepend(line);
  while (logPanel.children.length > 8) logPanel.lastElementChild?.remove();
  statusBar.textContent = message;
}

let currentRpfHits: RpfHit[] = [];

function setGtaStatus(message: string): void {
  gtaStatus.textContent = message;
}

async function refreshRageStatus(): Promise<void> {
  refreshRageButton.disabled = true;
  try {
    const status = await getRageStatus();
    const lines = [
      status.rage.available ? `rage-cli: ${status.rage.version ?? 'disponible'}` : 'rage-cli: introuvable',
      status.game ? `GTA V ${status.game.edition}: détecté` : 'GTA V: introuvable'
    ];
    try {
      const info = await getCatalogInfo();
      const items = info.items as Record<string, { rows?: number }> | undefined;
      const count = items ? Object.values(items).reduce((sum, item) => sum + (Number(item.rows) || 0), 0) : 0;
      lines.push(`Catalogue: ${count.toLocaleString('fr-FR')} entrées`);
    } catch {
      lines.push('Catalogue: non indexé');
    }
    setGtaStatus(lines.join('\n'));
  } catch (error) {
    setGtaStatus('Backend indisponible. Lance `npm run dev:full` puis réessaie.');
    log(error instanceof Error ? error.message : 'Backend RAGE indisponible.');
  } finally {
    refreshRageButton.disabled = false;
  }
}

function resultLabel(result: CatalogResult): string {
  return result.name || result.member || `asset-${result.id}`;
}

function renderCatalogResults(results: CatalogResult[]): void {
  clearChildren(catalogResults);
  if (results.length === 0) {
    catalogResults.appendChild(el('p', 'empty-state', 'Aucun objet trouvé. Lance d’abord l’indexation si nécessaire.'));
    return;
  }
  for (const result of results) {
    const card = el('div', 'gta-result');
    const title = resultLabel(result);
    const size = result.bounds?.size?.map((value) => value.toFixed(1)).join(' × ');
    card.append(
      el('strong', '', title),
      el('span', '', `${result.kind} · ${result.triangles?.toLocaleString('fr-FR') ?? '?'} tri${size ? ` · ${size} m` : ''}`)
    );
    const loadButton = button('Exporter + afficher', 'button small primary');
    loadButton.addEventListener('click', async () => {
      loadButton.disabled = true;
      try {
        log(`Export web GLB de ${title}…`);
        const exported = await exportCatalogModel(result.key, result.id);
        const response = await fetch(exported.url);
        if (!response.ok) throw new Error(`Téléchargement GLB impossible (${response.status}).`);
        const blob = await response.blob();
        const file = new File([blob], `${title.replace(/[\\/:*?"<>|]/g, '_')}.glb`, { type: 'model/gltf-binary' });
        await importFiles([file]);
        await viewer.loadMesh(file);
        log(`${title} exporté depuis GTA V et affiché (${formatBytes(exported.bytes)}).`);
      } catch (error) {
        log(error instanceof Error ? error.message : 'Export GLB impossible.');
      } finally {
        loadButton.disabled = false;
      }
    });
    card.appendChild(loadButton);
    catalogResults.appendChild(card);
  }
}

async function runCatalogSearch(): Promise<void> {
  const query = catalogInput.value.trim();
  if (query.length < 2) {
    log('Tape au moins deux caractères pour rechercher dans le catalogue GTA V.');
    return;
  }
  catalogSearchButton.disabled = true;
  try {
    log(`Recherche catalogue GTA V: ${query}…`);
    const response = await searchCatalog(query, 20);
    renderCatalogResults(response.results ?? []);
    log(`${response.results?.length ?? 0} objet(s) GTA V trouvé(s).`);
  } catch (error) {
    renderCatalogResults([]);
    log(error instanceof Error ? error.message : 'Recherche catalogue impossible.');
  } finally {
    catalogSearchButton.disabled = false;
  }
}

function rpfHitScore(hit: RpfHit): number {
  const text = `${hit.path} ${hit.archive}`.toLowerCase();
  let score = 0;
  if (hit.name.toLowerCase().startsWith('hei_')) score += 4;
  if (text.includes('update.rpf')) score += 2;
  if (text.includes('dlc_patch')) score += 2;
  if (text.includes('patchday')) score -= 1;
  return score;
}

function dedupeRpfHits(hits: RpfHit[]): RpfHit[] {
  const chosen = new Map<string, RpfHit>();
  for (const hit of hits) {
    const key = hit.name.toLowerCase();
    const current = chosen.get(key);
    if (!current || rpfHitScore(hit) > rpfHitScore(current)) chosen.set(key, hit);
  }
  return [...chosen.values()];
}

function renderRpfResults(hits: RpfHit[]): void {
  clearChildren(rpfResults);
  if (hits.length === 0) {
    rpfResults.appendChild(el('p', 'empty-state', 'Aucun résultat RPF. Essaie un nom de zone, d’intérieur ou un préfixe comme sm_16.'));
    return;
  }
  const summary = el('p', 'gta-note', `${hits.length} fichier(s) trouvé(s); les doublons seront dédupliqués à l’extraction.`);
  rpfResults.appendChild(summary);
  for (const hit of hits.slice(0, 12)) {
    const row = el('div', 'gta-result compact');
    row.append(el('strong', '', hit.name), el('span', '', hit.path));
    rpfResults.appendChild(row);
  }
}

async function runRpfSearch(): Promise<void> {
  const query = rpfInput.value.trim();
  if (query.length < 2) {
    log('Tape au moins deux caractères pour chercher dans les archives RPF.');
    return;
  }
  rpfSearchButton.disabled = true;
  try {
    const pattern = query.includes('*') ? query : `*${query}*`;
    log(`Scan des archives GTA V pour ${pattern}…`);
    const job = await startRpfSearch(pattern, 120);
    renderRpfResults([]);
    setGtaStatus('Scan RPF en cours…');
    const finished = await pollJob<RpfHit[]>(job.id, (current) => {
      const lastLine = current.logTail.trim().split('\n').filter(Boolean).at(-1);
      setGtaStatus(`Scan RPF en cours…\n${lastLine ?? ''}`);
    });
    if (finished.status !== 'completed' || !Array.isArray(finished.result)) {
      throw new Error(finished.error || 'Scan RPF échoué.');
    }
    currentRpfHits = finished.result;
    renderRpfResults(currentRpfHits);
    setGtaStatus(`Scan RPF terminé: ${currentRpfHits.length} résultat(s).`);
    log(`${currentRpfHits.length} fichier(s) trouvé(s) dans les RPF.`);
  } catch (error) {
    currentRpfHits = [];
    renderRpfResults([]);
    setGtaStatus('Scan RPF échoué.');
    log(error instanceof Error ? error.message : 'Scan RPF impossible.');
  } finally {
    rpfSearchButton.disabled = false;
  }
}

function rageAssemblyHits(): RpfHit[] {
  const wanted = new Set(['.ydr', '.ydd', '.yft', '.ytd', '.ymap', '.ytyp', '.ymf', '.ybn']);
  const filtered = currentRpfHits.filter((hit) => wanted.has(hit.name.slice(hit.name.lastIndexOf('.')).toLowerCase()));
  return dedupeRpfHits(filtered).slice(0, 120);
}

async function extractAndAssembleRpf(): Promise<void> {
  const hits = rageAssemblyHits();
  if (hits.length === 0) {
    log('Aucun fichier RAGE exploitable dans les résultats RPF. Lance d’abord une recherche.');
    return;
  }
  extractMloButton.disabled = true;
  try {
    log(`Extraction locale de ${hits.length} fichier(s) RAGE depuis tes archives GTA V…`);
    const extracted = await assembleMlo(hits);
    log(`Backend: ${extracted.files.length} fichier(s), ${formatBytes(extracted.totalBytes ?? 0)}. Chargement navigateur…`);
    const files: File[] = [];
    let downloaded = 0;
    for (const descriptor of extracted.files.slice(0, 420)) {
      const response = await fetch(descriptor.url);
      if (!response.ok) throw new Error(`Lecture cache impossible pour ${descriptor.name}.`);
      files.push(new File([await response.blob()], descriptor.name, { type: 'application/octet-stream' }));
      downloaded += 1;
      if (downloaded % 50 === 0) log(`Chargement navigateur: ${downloaded}/${extracted.files.length} fichier(s)…`);
    }
    const records = await importFiles(files);
    log(`${files.length} fichier(s) extraits et importés. Assemblage du ymap/ytyp…`);
    const preferred = records.find((record) => record.extension === '.ymap')
      ?? records.find((record) => record.extension === '.ytyp')
      ?? records.find((record) => record.extension === '.ydr');
    if (!preferred) throw new Error('Aucun .ymap/.ytyp/.ydr exploitable dans l’extraction.');
    const rendered = await rageRuntime.renderAsset(preferred);
    displayRageResult(rendered);
    log(`Assemblage RAGE terminé depuis ${preferred.name}: ${rendered.message}`);
  } catch (error) {
    log(error instanceof Error ? error.message : 'Extraction/assemblage RPF impossible.');
  } finally {
    extractMloButton.disabled = false;
  }
}

refreshRageButton.addEventListener('click', () => void refreshRageStatus());
buildCatalogButton.addEventListener('click', async () => {
  buildCatalogButton.disabled = true;
  try {
    const job = await startCatalogBuild();
    log('Indexation complète GTA V démarrée. Première fois: plusieurs minutes.');
    setGtaStatus('Indexation GTA V en cours…');
    const finished = await pollJob(job.id, (current) => {
      const lastLine = current.logTail.trim().split('\n').filter(Boolean).at(-1);
      setGtaStatus(`Indexation GTA V en cours…\n${lastLine ?? ''}`);
    });
    if (finished.status !== 'completed') throw new Error(finished.error || 'Indexation échouée.');
    log('Catalogue GTA V construit. Les objets originaux sont maintenant recherchables.');
    await refreshRageStatus();
  } catch (error) {
    setGtaStatus('Indexation GTA V échouée.');
    log(error instanceof Error ? error.message : 'Indexation GTA V impossible.');
  } finally {
    buildCatalogButton.disabled = false;
  }
});
catalogSearchButton.addEventListener('click', () => void runCatalogSearch());
catalogInput.addEventListener('keydown', (event) => {
  if (event.key === 'Enter') void runCatalogSearch();
});
rpfSearchButton.addEventListener('click', () => void runRpfSearch());
rpfInput.addEventListener('keydown', (event) => {
  if (event.key === 'Enter') void runRpfSearch();
});
extractMloButton.addEventListener('click', () => void extractAndAssembleRpf());

function filteredAssets(): AssetRecord[] {
  const all = [...state.assets.values()];
  if (state.selectedModule === 'all') return all;
  return all.filter((asset) => asset.moduleId === state.selectedModule);
}

function renderModules(): void {
  clearChildren(moduleList);
  const allCard = button(`Tous les modules (${state.assets.size})`, 'module-card');
  if (state.selectedModule === 'all') allCard.classList.add('active');
  allCard.addEventListener('click', () => {
    state.selectedModule = 'all';
    renderModules();
    renderAssets();
  });
  moduleList.appendChild(allCard);

  for (const module of forgeModules) {
    const count = [...state.assets.values()].filter((asset) => asset.moduleId === module.id).length;
    const card = button('', 'module-card');
    if (state.selectedModule === module.id) card.classList.add('active');
    const title = el('strong', '', `${module.title} (${count})`);
    const subtitle = el('span', '', module.subtitle);
    card.append(title, subtitle);
    card.addEventListener('click', () => {
      state.selectedModule = module.id;
      renderModules();
      renderAssets();
      renderInspector(undefined);
    });
    moduleList.appendChild(card);
  }
}

function supportLabel(asset: AssetRecord): string {
  switch (asset.support) {
    case 'mesh': return 'mesh affichable';
    case 'metadata': return 'métadonnées';
    case 'rage-binary': return 'binaire RAGE';
    case 'texture': return 'texture';
    default: return 'inconnu';
  }
}

function renderAssets(): void {
  clearChildren(assetList);
  const assets = filteredAssets();
  if (assets.length === 0) {
    assetList.appendChild(el('p', 'empty-state', 'Aucun asset importé pour ce filtre.'));
    return;
  }
  for (const asset of assets) {
    const row = button('', 'asset-row');
    if (asset.id === state.selectedAssetId) row.classList.add('active');
    row.append(el('strong', '', asset.name), el('span', '', `${asset.extension || 'sans extension'} · ${formatBytes(asset.size)} · ${supportLabel(asset)}`));
    row.addEventListener('click', () => {
      state.selectedAssetId = asset.id;
      renderAssets();
      renderInspector(asset);
    });
    assetList.appendChild(row);
  }
}

function addKeyValue(parent: HTMLElement, key: string, value: string): void {
  const row = el('div', 'kv-row');
  row.append(el('span', 'kv-key', key), el('span', 'kv-value', value));
  parent.appendChild(row);
}

function renderInspector(asset: AssetRecord | undefined): void {
  clearChildren(inspector);
  if (!asset) {
    const module = forgeModules.find((item) => item.id === state.selectedModule);
    inspector.appendChild(el('h3', '', module ? module.title : 'Sélectionnez un asset'));
    if (module) {
      inspector.appendChild(el('p', '', module.subtitle));
      const list = el('ul', 'checklist');
      for (const item of module.checklist) list.appendChild(el('li', '', item));
      inspector.appendChild(list);
    } else {
      inspector.appendChild(el('p', 'empty-state', 'Importez un fichier ou choisissez un module pour voir ses contrôles qualité.'));
    }
    return;
  }

  inspector.appendChild(el('h3', '', asset.name));
  addKeyValue(inspector, 'Module', asset.moduleId);
  addKeyValue(inspector, 'Extension', asset.extension || 'aucune');
  addKeyValue(inspector, 'Taille', formatBytes(asset.size));
  addKeyValue(inspector, 'Type', supportLabel(asset));

  if (Object.keys(asset.metadata).length > 0) {
    inspector.appendChild(el('h4', '', 'Métadonnées extraites'));
    for (const [key, value] of Object.entries(asset.metadata)) addKeyValue(inspector, key, value);
  }

  if (asset.notes.length > 0) {
    inspector.appendChild(el('h4', '', 'Notes de contrôle'));
    const notes = el('ul', 'checklist');
    for (const note of asset.notes) notes.appendChild(el('li', '', note));
    inspector.appendChild(notes);
  }

  const inspectorActions = el('div', 'inspector-actions');
  if (rageRenderableExtensions.has(asset.extension)) {
    const renderRage = button(asset.extension === '.ytd' ? 'Charger ces textures RAGE' : 'Rendu RAGE réaliste', 'button primary');
    renderRage.addEventListener('click', async () => {
      renderRage.disabled = true;
      try {
        log(`Analyse/rendu RAGE de ${asset.name}…`);
        const result = await rageRuntime.renderAsset(asset);
        displayRageResult(result);
        log(result.message);
      } catch (error) {
        log(error instanceof Error ? error.message : 'Erreur pendant le rendu RAGE.');
      } finally {
        renderRage.disabled = false;
      }
    });
    inspectorActions.appendChild(renderRage);
  }
  if (asset.support === 'mesh') {
    const load = button('Charger dans la vue 3D', 'button primary');
    load.addEventListener('click', async () => {
      try {
        await viewer.loadMesh(asset.file);
        log(`${asset.name} chargé dans le viewport.`);
      } catch (error) {
        log(error instanceof Error ? error.message : 'Erreur de chargement du mesh.');
      }
    });
    inspectorActions.appendChild(load);
  }
  const proxy = button('Créer un proxy de placement', 'button');
  proxy.addEventListener('click', () => {
    viewer.addProxy(asset);
    log(`Proxy créé pour ${asset.name}.`);
  });
  inspectorActions.appendChild(proxy);
  inspector.appendChild(inspectorActions);
}

async function importFiles(files: File[]): Promise<AssetRecord[]> {
  if (files.length === 0) return [];
  const records = await analyzeFiles(files);
  for (const record of records) state.assets.set(record.id, record);
  renderModules();
  renderAssets();
  log(`${records.length} fichier(s) importé(s) et classé(s).`);
  if (records[0]) {
    state.selectedAssetId = records[0].id;
    renderAssets();
    renderInspector(records[0]);
  }
  return records;
}

function exportInventory(): void {
  const inventory = [...state.assets.values()].map(({ file: _file, ...asset }) => asset);
  const payload = {
    project: 'CypherForge Studio',
    exportedAt: new Date().toISOString(),
    count: inventory.length,
    assets: inventory
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = 'cypherforge-inventory.json';
  anchor.click();
  URL.revokeObjectURL(url);
  log('Inventaire JSON exporté.');
}

openButton.addEventListener('click', () => fileInput.click());
folderButton.addEventListener('click', () => folderInput.click());
fileInput.addEventListener('change', () => {
  void importFiles(Array.from(fileInput.files ?? []));
  fileInput.value = '';
});
folderInput.addEventListener('change', () => {
  void importFiles(Array.from(folderInput.files ?? []));
  folderInput.value = '';
});
exportButton.addEventListener('click', exportInventory);
clearButton.addEventListener('click', () => {
  viewer.clearLoaded();
  log('Scène 3D vidée.');
});

viewportHost.addEventListener('dragover', (event) => {
  event.preventDefault();
  viewportHost.classList.add('dragging');
});
viewportHost.addEventListener('dragleave', () => viewportHost.classList.remove('dragging'));
viewportHost.addEventListener('drop', (event) => {
  event.preventDefault();
  viewportHost.classList.remove('dragging');
  void importFiles(Array.from(event.dataTransfer?.files ?? []));
});

window.addEventListener('keydown', (event) => {
  if (event.key.toLowerCase() === 'w' && !event.ctrlKey && !event.altKey) {
    viewer.setWireframe(!viewer.getWireframe());
    log(`Wireframe ${viewer.getWireframe() ? 'activé' : 'désactivé'}.`);
  }
});

if (import.meta.env.DEV) {
  (window as unknown as { __cypherforge?: unknown }).__cypherforge = { viewer, rageRuntime, state };
}

renderModules();
renderAssets();
renderInspector(undefined);
void refreshRageStatus();
log('CypherForge Studio prêt. Importez des assets pour commencer.');
