import './styles.css';
import { analyzeFiles, type AssetRecord } from './modules/assetAnalyzer';
import { forgeModules, type ModuleId } from './modules/catalog';
import { button, clearChildren, el, formatBytes } from './security/dom';
import { ForgeViewer } from './viewer/ForgeViewer';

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
const exportButton = button('Exporter l’inventaire', 'button');
const clearButton = button('Vider la scène', 'button danger-soft');
actions.append(openButton, exportButton, clearButton);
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

const moduleList = el('div', 'module-list');
const assetList = el('div', 'asset-list');
const inspector = el('div', 'inspector');
const viewportHost = el('div', 'viewport-host');
const viewportHint = el('div', 'viewport-hint', 'Glissez-déposez des fichiers ici — GLB/GLTF/OBJ affichables, formats RAGE indexés');
const logPanel = el('div', 'log-panel');

centerPanel.append(viewportHost, viewportHint, logPanel);
leftPanel.append(el('h2', '', 'Modules'), moduleList, el('h2', '', 'Assets'), assetList);
rightPanel.append(el('h2', '', 'Inspecteur'), inspector);

const viewer = new ForgeViewer(viewportHost);

function log(message: string): void {
  const line = el('div', 'log-line', `[${new Date().toLocaleTimeString()}] ${message}`);
  logPanel.prepend(line);
  while (logPanel.children.length > 8) logPanel.lastElementChild?.remove();
  statusBar.textContent = message;
}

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

async function importFiles(files: File[]): Promise<void> {
  if (files.length === 0) return;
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
fileInput.addEventListener('change', () => {
  void importFiles(Array.from(fileInput.files ?? []));
  fileInput.value = '';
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

renderModules();
renderAssets();
renderInspector(undefined);
log('CypherForge Studio prêt. Importez des assets pour commencer.');
