import { spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const host = '127.0.0.1';
const port = Number(process.env.CYPHERFORGE_BRIDGE_PORT || 5174);
const dataRoot = process.env.CYPHERFORGE_DATA_DIR
  ? path.resolve(process.env.CYPHERFORGE_DATA_DIR)
  : path.join(os.homedir(), '.cypherforge-studio');
const cacheRoot = path.join(dataRoot, 'cache');
const jobs = new Map();

const allowedOrigins = new Set([
  'http://127.0.0.1:5173',
  'http://localhost:5173',
  'http://127.0.0.1:4173',
  'http://localhost:4173'
]);

function sendJson(res, status, payload, origin) {
  if (origin && allowedOrigins.has(origin)) res.setHeader('Access-Control-Allow-Origin', origin);
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.writeHead(status);
  res.end(JSON.stringify(payload));
}

function sendError(res, status, message, origin, details) {
  sendJson(res, status, { error: message, details }, origin);
}

async function readJsonBody(req) {
  let bytes = 0;
  let text = '';
  for await (const chunk of req) {
    bytes += chunk.length;
    if (bytes > 1024 * 1024) throw new Error('Requête JSON trop volumineuse.');
    text += chunk.toString('utf8');
  }
  if (!text.trim()) return {};
  return JSON.parse(text);
}

async function exists(file) {
  try {
    await fs.access(file);
    return true;
  } catch {
    return false;
  }
}

function unique(values) {
  return [...new Set(values.filter(Boolean).map((value) => path.resolve(value)))];
}

async function detectGame() {
  const candidates = unique([
    process.env.GTAV_PATH || '',
    'C:\\Program Files\\Rockstar Games\\Grand Theft Auto V Legacy',
    'C:\\Program Files\\Rockstar Games\\Grand Theft Auto V Enhanced',
    'C:\\Program Files\\Rockstar Games\\Grand Theft Auto V',
    'C:\\Program Files (x86)\\Steam\\steamapps\\common\\Grand Theft Auto V',
    'C:\\Program Files\\Epic Games\\GTAV',
    'D:\\SteamLibrary\\steamapps\\common\\Grand Theft Auto V',
    'E:\\SteamLibrary\\steamapps\\common\\Grand Theft Auto V'
  ]);

  for (const candidate of candidates) {
    const lower = candidate.toLowerCase();
    if (lower.endsWith('.exe') && await exists(candidate)) {
      return {
        root: path.dirname(candidate),
        exe: candidate,
        edition: lower.includes('enhanced') ? 'Enhanced' : 'Legacy'
      };
    }
    for (const exeName of ['GTA5.exe', 'GTA5_Enhanced.exe']) {
      const exe = path.join(candidate, exeName);
      if (await exists(exe)) {
        return {
          root: candidate,
          exe,
          edition: exeName.includes('Enhanced') || candidate.toLowerCase().includes('enhanced') ? 'Enhanced' : 'Legacy'
        };
      }
    }
  }
  return null;
}

async function resolveRageBinary() {
  const binary = process.platform === 'win32' ? 'rage.exe' : 'rage';
  const candidates = unique([
    process.env.RAGE_CLI_PATH || '',
    path.join(projectRoot, 'tools', 'bin', binary),
    path.join(os.homedir(), '.cargo', 'bin', binary)
  ]);
  for (const candidate of candidates) {
    if (await exists(candidate)) return candidate;
  }
  return binary;
}

function runProcess(command, args, options = {}) {
  const {
    env = process.env,
    timeoutMs = 30000,
    maxOutput = 4 * 1024 * 1024,
    cwd = projectRoot
  } = options;
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd,
      env,
      shell: false,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe']
    });
    let stdout = '';
    let stderr = '';
    let truncated = false;
    let finished = false;
    const append = (current, chunk) => {
      if (current.length >= maxOutput) {
        truncated = true;
        return current;
      }
      return current + chunk.toString('utf8');
    };
    const timer = setTimeout(() => {
      if (!finished) {
        truncated = true;
        child.kill();
      }
    }, timeoutMs);
    child.stdout.on('data', (chunk) => { stdout = append(stdout, chunk); });
    child.stderr.on('data', (chunk) => { stderr = append(stderr, chunk); });
    child.on('error', (error) => {
      finished = true;
      clearTimeout(timer);
      reject(error);
    });
    child.on('close', (code, signal) => {
      finished = true;
      clearTimeout(timer);
      resolve({ code, signal, stdout, stderr, truncated });
    });
  });
}

async function commandText(command, args, options = {}) {
  const result = await runProcess(command, args, options);
  if (result.code !== 0) {
    const detail = (result.stderr || result.stdout || `code ${result.code}`).trim().slice(-2000);
    const error = new Error(detail || `Commande terminée avec le code ${result.code}`);
    error.result = result;
    throw error;
  }
  return result;
}

async function rageEnvironment() {
  const game = await detectGame();
  const rage = await resolveRageBinary();
  return {
    game,
    rage,
    env: {
      ...process.env,
      ...(game ? { GTAV_PATH: game.exe } : {}),
      RAGE_NO_UPDATE_CHECK: '1',
      NO_COLOR: '1'
    }
  };
}

async function runRage(args, options = {}) {
  const { rage, env } = await rageEnvironment();
  return runProcess(rage, args, { ...options, env });
}

async function gameCacheKey(game) {
  if (!game) return 'no-game';
  try {
    const stat = await fs.stat(game.exe);
    return createHash('sha256')
      .update(`${game.exe}:${stat.size}:${Math.floor(stat.mtimeMs)}`)
      .digest('hex')
      .slice(0, 16);
  } catch {
    return createHash('sha256').update(game.exe).digest('hex').slice(0, 16);
  }
}

function assertSafeRelativePath(relative) {
  const normalized = String(relative || '').replace(/\\/g, '/');
  if (!normalized || normalized.startsWith('/') || /^[a-zA-Z]:/.test(normalized)) {
    throw new Error('Chemin interne absolu interdit.');
  }
  const parts = normalized.split('/');
  if (parts.some((part) => !part || part === '.' || part === '..' || part.includes('\0'))) {
    throw new Error('Chemin interne dangereux.');
  }
  return parts.join('/');
}

function isInside(parent, child) {
  const relative = path.relative(parent, child);
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
}

async function validateArchivePath(archivePath) {
  const { game } = await rageEnvironment();
  if (!game) throw new Error('Installation GTA V introuvable.');
  const root = path.resolve(game.root);
  const archive = path.resolve(String(archivePath || ''));
  if (!archive.toLowerCase().endsWith('.rpf')) throw new Error('Seules les archives .rpf sont autorisées.');
  if (!isInside(root, archive)) throw new Error('Archive hors du dossier GTA V détecté.');
  if (!await exists(archive)) throw new Error('Archive introuvable.');
  return archive;
}

function extractionPattern(hitPath, archivePath) {
  const safe = assertSafeRelativePath(hitPath);
  const rootName = path.basename(archivePath).replace(/\\/g, '/').toLowerCase();
  if (safe.toLowerCase().startsWith(`${rootName}/`)) {
    return safe.slice(rootName.length + 1);
  }
  return safe;
}

function validateExtractionHits(input) {
  if (!Array.isArray(input) || input.length === 0) throw new Error('Aucun fichier à extraire.');
  if (input.length > 420) throw new Error('Maximum 420 fichiers par extraction.');
  const allowed = new Set(['.ydr', '.ydd', '.yft', '.ytd', '.ymap', '.ytyp', '.ymf', '.ybn', '.ymt', '.meta', '.xml']);
  return input.map((hit) => {
    const archive = String(hit?.archive || '');
    const internalPath = String(hit?.path || '');
    const extension = path.posix.extname(internalPath.replace(/\\/g, '/')).toLowerCase();
    if (!allowed.has(extension)) throw new Error(`Type non autorisé pour l’extraction: ${extension || internalPath}`);
    return { archive, path: internalPath };
  });
}

async function extractHitsValidated(input) {
  const hits = validateExtractionHits(input);
  const validated = [];
  for (const hit of hits) {
    const archive = await validateArchivePath(hit.archive);
    const internal = extractionPattern(hit.path, archive);
    validated.push({ archive, internal });
  }

  const batchId = createHash('sha256').update(JSON.stringify(validated)).digest('hex').slice(0, 24);
  const batchRoot = path.join(cacheRoot, 'rpf', batchId);
  const manifestFile = path.join(batchRoot, 'manifest.json');
  if (await exists(manifestFile)) {
    const manifest = JSON.parse(await fs.readFile(manifestFile, 'utf8'));
    return { batchId, totalBytes: manifest.totalBytes, files: manifest.files, reused: true };
  }

  await fs.mkdir(batchRoot, { recursive: true });
  const groups = new Map();
  for (const hit of validated) {
    if (!groups.has(hit.archive)) groups.set(hit.archive, []);
    groups.get(hit.archive).push(hit.internal);
  }

  let groupIndex = 0;
  for (const [archive, patterns] of groups) {
    const output = path.join(batchRoot, `a${groupIndex}`);
    const { rage, env } = await rageEnvironment();
    await commandText(rage, ['extract', archive, ...patterns, '-o', output, '--recursive'], {
      env,
      timeoutMs: 4 * 60 * 1000,
      maxOutput: 2 * 1024 * 1024
    });
    groupIndex += 1;
  }

  const files = (await walkFiles(batchRoot))
    .filter((file) => file.relativePath !== 'manifest.json')
    .filter((file) => !/^a\d+\/manifest\.json$/i.test(file.relativePath));
  const totalBytes = files.reduce((sum, file) => sum + file.size, 0);
  if (totalBytes > 512 * 1024 * 1024) throw new Error('Extraction trop volumineuse pour le navigateur.');
  await fs.writeFile(manifestFile, JSON.stringify({ createdAt: new Date().toISOString(), totalBytes, files }, null, 2));
  return { batchId, totalBytes, files, reused: false };
}

function withExtractionUrls(result) {
  return {
    ...result,
    files: result.files.map((file) => ({ ...file, url: cacheFileUrl(result.batchId, file.relativePath) }))
  };
}

async function walkFiles(root, base = root, output = []) {
  const entries = await fs.readdir(root, { withFileTypes: true });
  for (const entry of entries) {
    const full = path.join(root, entry.name);
    if (entry.isSymbolicLink()) continue;
    if (entry.isDirectory()) {
      await walkFiles(full, base, output);
    } else if (entry.isFile()) {
      if (output.length >= 500) throw new Error('Extraction trop volumineuse: plus de 500 fichiers.');
      const stat = await fs.stat(full);
      output.push({
        name: entry.name,
        relativePath: path.relative(base, full).replace(/\\/g, '/'),
        size: stat.size
      });
    }
  }
  return output;
}

function cacheFileUrl(batchId, relativePath) {
  const encoded = relativePath.split('/').map(encodeURIComponent).join('/');
  return `/api/rage/rpf/file/${encodeURIComponent(batchId)}/${encoded}`;
}

function appendJobOutput(job, stream, chunk) {
  const text = chunk.toString('utf8');
  if (stream === 'stdout') job.stdout += text;
  else job.stderr += text;
  job.logTail = `${job.logTail}${text}`.slice(-12000);
  if (job.stdout.length > 8 * 1024 * 1024) job.stdout = job.stdout.slice(0, 8 * 1024 * 1024);
  if (job.stderr.length > 1024 * 1024) job.stderr = job.stderr.slice(-1024 * 1024);
}

async function startJob(kind, args, options = {}) {
  for (const job of jobs.values()) {
    if (job.kind === kind && job.status === 'running') return job;
  }
  const { rage, env } = await rageEnvironment();
  const job = {
    id: randomUUID(),
    kind,
    status: 'running',
    createdAt: new Date().toISOString(),
    finishedAt: null,
    stdout: '',
    stderr: '',
    logTail: '',
    result: null,
    error: null
  };
  jobs.set(job.id, job);
  const child = spawn(rage, args, {
    cwd: projectRoot,
    env,
    shell: false,
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe']
  });
  child.stdout.on('data', (chunk) => appendJobOutput(job, 'stdout', chunk));
  child.stderr.on('data', (chunk) => appendJobOutput(job, 'stderr', chunk));
  const timeout = setTimeout(() => {
    job.error = 'Délai dépassé.';
    child.kill();
  }, options.timeoutMs || 5 * 60 * 1000);
  child.on('error', (error) => {
    clearTimeout(timeout);
    job.status = 'failed';
    job.error = error.message;
    job.finishedAt = new Date().toISOString();
  });
  child.on('close', (code) => {
    clearTimeout(timeout);
    job.status = code === 0 ? 'completed' : 'failed';
    job.error = code === 0 ? job.error : (job.error || job.stderr.trim().slice(-2000) || `Code de sortie ${code}`);
    job.finishedAt = new Date().toISOString();
    if (code === 0 && options.parseJson) {
      try {
        job.result = JSON.parse(job.stdout);
      } catch (error) {
        job.status = 'failed';
        job.error = `JSON de sortie illisible: ${error instanceof Error ? error.message : String(error)}`;
      }
    }
  });
  return job;
}

function publicJob(job) {
  return {
    id: job.id,
    kind: job.kind,
    status: job.status,
    createdAt: job.createdAt,
    finishedAt: job.finishedAt,
    logTail: job.logTail.slice(-3000),
    error: job.error,
    result: job.result
  };
}

let cachedCatalogDbPath = '';

async function catalogDatabaseFile() {
  if (cachedCatalogDbPath && await exists(cachedCatalogDbPath)) return cachedCatalogDbPath;
  const { rage, env } = await rageEnvironment();
  const result = await commandText(rage, ['catalog', 'info', '--json'], { env, timeoutMs: 15000 });
  const info = JSON.parse(result.stdout);
  if (!info.db || !await exists(info.db)) throw new Error('Catalogue GTA V introuvable. Lance d’abord l’indexation.');
  cachedCatalogDbPath = info.db;
  return cachedCatalogDbPath;
}

function hashFromArchetypeName(name) {
  const text = String(name || '').trim();
  const match = text.match(/^hash_([0-9a-f]{8})$/i);
  return match ? Number.parseInt(match[1], 16) : null;
}

function hitFromCatalogParts(archivePath, nested, innerPath) {
  const parts = [path.basename(archivePath), nested, innerPath]
    .filter(Boolean)
    .join('/')
    .replace(/\\/g, '/');
  return { archive: archivePath, path: parts };
}

function hitFromItemRow(row) {
  return hitFromCatalogParts(row.archive_path, row.nested, row.inner_path);
}

function hitFromCatalogKey(gameRoot, key) {
  const parts = String(key || '').split('//');
  if (parts.length < 3) return null;
  const archiveRel = parts[0];
  const innerPath = parts[parts.length - 1].split('#')[0];
  const nested = parts.slice(1, -1).join('//');
  if (!archiveRel || !innerPath) return null;
  const archivePath = path.join(gameRoot, archiveRel);
  return hitFromCatalogParts(archivePath, nested, innerPath);
}

function addHit(map, hit) {
  if (!hit) return;
  try {
    assertSafeRelativePath(hit.path);
    const key = `${hit.archive.toLowerCase()}|${hit.path.toLowerCase()}`;
    map.set(key, hit);
  } catch {
    // Les chemins invalides ne doivent jamais sortir du backend.
  }
}

async function openCatalog() {
  const sqlite = await import('node:sqlite');
  return new sqlite.DatabaseSync(await catalogDatabaseFile(), { readOnly: true });
}

function rageJoaat(text) {
  let hash = 0;
  for (const byte of Buffer.from(String(text).toLowerCase(), 'utf8')) {
    hash = (hash + byte) >>> 0;
    hash = (hash + ((hash << 10) >>> 0)) >>> 0;
    hash = (hash ^ (hash >>> 6)) >>> 0;
  }
  hash = (hash + ((hash << 3) >>> 0)) >>> 0;
  hash = (hash ^ (hash >>> 11)) >>> 0;
  hash = (hash + ((hash << 15) >>> 0)) >>> 0;
  return hash >>> 0;
}

function hdTextureNames(stem, kind, entryName) {
  const clean = String(stem || '').trim().toLowerCase();
  if (!clean) return [];
  const bases = [clean];
  if (clean.endsWith('_hi') && clean.length > 3) bases.push(clean.slice(0, -3));
  const extension = String(entryName || '').split('.').pop()?.toLowerCase();
  const type = extension === 'yft' || kind === 'fragment'
    ? 'fragment'
    : extension === 'ydd' || kind === 'dictionary' || kind === 'dd_entry'
      ? 'dictionary'
      : 'drawable';
  const suffixes = type === 'fragment' ? ['+hifr', '+hi'] : type === 'dictionary' ? ['+hidd', '+hi'] : ['+hidr', '+hi'];
  return [...new Set(bases.flatMap((base) => suffixes.map((suffix) => `${base}${suffix}`)))];
}

function collectMloEntityNames(parsedYtyp) {
  const names = [];
  const pushEntity = (entity) => {
    const name = String(entity?.archetypeName || '').trim();
    if (name) names.push(name);
  };
  for (const archetype of Array.isArray(parsedYtyp?.archetypes) ? parsedYtyp.archetypes : []) {
    if (!String(archetype?.$type || '').includes('Mlo')) continue;
    for (const entity of Array.isArray(archetype.entities) ? archetype.entities : []) pushEntity(entity);
    for (const set of Array.isArray(archetype.entitySets) ? archetype.entitySets : []) {
      for (const entity of Array.isArray(set?.entities) ? set.entities : []) pushEntity(entity);
    }
  }
  return names;
}

async function planMloAssembly(inputHits) {
  const initial = validateExtractionHits(inputHits);
  const ymapHits = initial.filter((hit) => hit.path.toLowerCase().endsWith('.ymap'));
  if (ymapHits.length === 0) throw new Error('Aucun .ymap dans la sélection: recherche d’abord une zone ou un MLO.');

  const score = (hit) => {
    const text = `${hit.path} ${hit.archive}`.toLowerCase();
    let value = 0;
    if (hit.path.toLowerCase().includes('interior') || hit.path.toLowerCase().includes('milo')) value += 8;
    if (path.basename(hit.path).toLowerCase().startsWith('hei_')) value += 4;
    if (text.includes('update.rpf')) value += 2;
    if (text.includes('dlc_patch')) value += 2;
    return value;
  };
  const chosenYmaps = [...ymapHits].sort((a, b) => score(b) - score(a)).slice(0, 1);
  const ymapExtraction = await extractHitsValidated(chosenYmaps);
  const ymapRoot = path.join(cacheRoot, 'rpf', ymapExtraction.batchId);
  const archetypeNames = [];

  for (const file of ymapExtraction.files.filter((item) => item.name.toLowerCase().endsWith('.ymap'))) {
    const diskFile = path.join(ymapRoot, ...file.relativePath.split('/'));
    const { rage, env } = await rageEnvironment();
    const dumped = await commandText(rage, ['resource', 'dump', diskFile, '--json'], {
      env,
      timeoutMs: 20000,
      maxOutput: 6 * 1024 * 1024
    });
    const parsed = JSON.parse(dumped.stdout);
    for (const entity of Array.isArray(parsed.entities) ? parsed.entities : []) {
      if (entity?.$type === 'CMloInstanceDef' && entity.archetypeName) {
        archetypeNames.push(String(entity.archetypeName));
      }
    }
  }

  const uniqueNames = [...new Set(archetypeNames)].slice(0, 8);
  if (uniqueNames.length === 0) {
    throw new Error('Le ymap extrait ne contient aucune instance MLO (CMloInstanceDef).');
  }

  const { game } = await rageEnvironment();
  if (!game) throw new Error('Installation GTA V introuvable.');
  const db = await openCatalog();
  try {
    const archetypeByHash = db.prepare('SELECT ytyp_key, name, name_hash FROM archetypes WHERE name_hash = ? ORDER BY winner DESC, id LIMIT 1');
    const archetypeByName = db.prepare('SELECT ytyp_key, name, name_hash FROM archetypes WHERE lower(coalesce(name, \'\')) = lower(?) ORDER BY winner DESC, id LIMIT 1');
    const archetypeAssetsByHash = db.prepare('SELECT asset_name_hash, drawable_dictionary_hash, txd_hash FROM archetypes WHERE name_hash = ? ORDER BY winner DESC, id LIMIT 1');
    const archetypesInYtyp = db.prepare('SELECT name_hash, asset_name_hash, drawable_dictionary_hash, txd_hash FROM archetypes WHERE ytyp_key = ? AND winner = 1 LIMIT 500');
    const modelByHash = db.prepare(`
      SELECT i.key, i.kind, i.name, i.hash, i.entry_name, i.txd_hash, i.nested, i.inner_path, a.path AS archive_path, a.rel_path
      FROM items i JOIN archives a ON a.id = i.archive_id
      WHERE i.hash = ? AND i.winner = 1 AND i.kind IN ('drawable','fragment','dictionary','dd_entry')
      ORDER BY i.id LIMIT 2
    `);
    const txdByHash = db.prepare(`
      SELECT i.key, i.kind, i.name, i.nested, i.inner_path, a.path AS archive_path, a.rel_path
      FROM items i JOIN archives a ON a.id = i.archive_id
      WHERE i.hash = ? AND i.winner = 1 AND i.kind = 'txd'
      ORDER BY i.id LIMIT 2
    `);
    const txdParent = db.prepare('SELECT parent FROM txd_parents WHERE child = ? ORDER BY archive_id LIMIT 1');
    const txdExists = db.prepare('SELECT 1 AS present FROM items WHERE kind = \'txd\' AND hash = ? LIMIT 1');

    const planned = new Map();
    for (const hit of chosenYmaps) addHit(planned, hit);
    const ytypKeys = new Set();
    const unresolved = [];

    for (const name of uniqueNames) {
      const hash = hashFromArchetypeName(name);
      const row = hash !== null ? archetypeByHash.get(hash) : archetypeByName.get(name);
      if (row?.ytyp_key) ytypKeys.add(String(row.ytyp_key));
      else unresolved.push(name);
    }
    if (ytypKeys.size === 0) {
      throw new Error(`Aucun archetype MLO résolu dans le catalogue (${unresolved.join(', ')}).`);
    }

    const ytypSeedHits = [...ytypKeys].map((key) => hitFromCatalogKey(game.root, key)).filter(Boolean);
    const ytypSeed = await extractHitsValidated(ytypSeedHits);
    const ytypSeedRoot = path.join(cacheRoot, 'rpf', ytypSeed.batchId);
    const interiorEntityNames = [];
    for (const file of ytypSeed.files.filter((item) => item.name.toLowerCase().endsWith('.ytyp'))) {
      const diskFile = path.join(ytypSeedRoot, ...file.relativePath.split('/'));
      const { rage, env } = await rageEnvironment();
      const dumped = await commandText(rage, ['resource', 'dump', diskFile, '--json'], {
        env,
        timeoutMs: 30000,
        maxOutput: 12 * 1024 * 1024
      });
      interiorEntityNames.push(...collectMloEntityNames(JSON.parse(dumped.stdout)));
    }

    const interiorModelHashes = new Set();
    const interiorTextureHashes = new Set();
    for (const name of [...new Set(interiorEntityNames)].slice(0, 260)) {
      const hash = hashFromArchetypeName(name) ?? rageJoaat(name);
      if (!hash) continue;
      interiorModelHashes.add(hash);
      const row = archetypeAssetsByHash.get(hash);
      if (!row) continue;
      for (const value of [row.asset_name_hash, row.drawable_dictionary_hash]) {
        const assetHash = Number(value) >>> 0;
        if (assetHash) interiorModelHashes.add(assetHash);
      }
      const txd = Number(row.txd_hash) >>> 0;
      if (txd) interiorTextureHashes.add(txd);
    }

    for (const ytypKey of ytypKeys) {
      addHit(planned, hitFromCatalogKey(game.root, ytypKey));
      const rows = archetypesInYtyp.all(ytypKey);
      const modelHashes = new Set();
      const textureHashes = new Set();
      for (const row of rows) {
        for (const value of [row.asset_name_hash, row.drawable_dictionary_hash]) {
          const hash = Number(value) >>> 0;
          if (hash) modelHashes.add(hash);
        }
        const txd = Number(row.txd_hash) >>> 0;
        if (txd) textureHashes.add(txd);
      }
      for (const hash of interiorModelHashes) modelHashes.add(hash);
      for (const hash of interiorTextureHashes) textureHashes.add(hash);

      for (const hash of [...modelHashes].slice(0, 390)) {
        for (const item of modelByHash.all(hash)) {
          addHit(planned, hitFromItemRow(item));
          const directTxd = Number(item.txd_hash) >>> 0;
          if (directTxd) textureHashes.add(directTxd);
          const stem = String(item.entry_name || item.name || '').replace(/\.[^.]+$/, '').toLowerCase();
          for (const hdName of hdTextureNames(stem, item.kind, item.entry_name)) {
            const hdHash = rageJoaat(hdName);
            if (txdExists.get(hdHash)) textureHashes.add(hdHash);
          }
        }
      }

      const expandedTextures = new Set();
      for (const start of textureHashes) {
        let current = start;
        for (let depth = 0; current && depth < 64; depth += 1) {
          if (expandedTextures.has(current)) break;
          expandedTextures.add(current);
          const parent = txdParent.get(current);
          current = parent ? Number(parent.parent) >>> 0 : 0;
        }
      }
      for (const hash of [...expandedTextures].slice(0, 260)) {
        for (const item of txdByHash.all(hash)) addHit(planned, hitFromItemRow(item));
      }
    }

    const hits = [...planned.values()].slice(0, 420);
    return {
      hits,
      details: {
        mloInstances: uniqueNames,
        ytyp: [...ytypKeys],
        interiorEntities: new Set(interiorEntityNames).size,
        interiorModels: interiorModelHashes.size,
        count: hits.length,
        unresolved
      }
    };
  } finally {
    db.close();
  }
}

async function serveFile(res, file, contentType, origin) {
  if (origin && allowedOrigins.has(origin)) res.setHeader('Access-Control-Allow-Origin', origin);
  res.setHeader('Content-Type', contentType);
  res.setHeader('Cache-Control', 'private, max-age=3600');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  res.writeHead(200);
  res.end(await fs.readFile(file));
}

async function handleApi(req, res, url, origin) {
  if (url.pathname === '/api/rage/status' && req.method === 'GET') {
    const { game, rage } = await rageEnvironment();
    let version = null;
    let available = false;
    try {
      const result = await runProcess(rage, ['--version'], { timeoutMs: 10000, maxOutput: 128 * 1024 });
      available = result.code === 0;
      version = (result.stdout || result.stderr).trim().split('\n')[0] || null;
    } catch {
      available = false;
    }
    return sendJson(res, 200, {
      rage: { path: rage, available, version },
      game,
      cacheRoot,
      endpoints: { catalog: true, rpfSearch: true, rpfExtract: true }
    }, origin);
  }

  if (url.pathname === '/api/rage/catalog/info' && req.method === 'GET') {
    const result = await commandText((await rageEnvironment()).rage, ['catalog', 'info', '--json'], {
      env: (await rageEnvironment()).env,
      timeoutMs: 15000
    });
    return sendJson(res, 200, JSON.parse(result.stdout), origin);
  }

  if (url.pathname === '/api/rage/catalog/build' && req.method === 'POST') {
    const { game } = await rageEnvironment();
    if (!game) return sendError(res, 409, 'Installation GTA V introuvable.', origin);
    const job = await startJob('catalog-build', ['catalog', 'build'], { timeoutMs: 20 * 60 * 1000 });
    return sendJson(res, 202, { job: publicJob(job) }, origin);
  }

  if (url.pathname.startsWith('/api/rage/jobs/') && req.method === 'GET') {
    const id = decodeURIComponent(url.pathname.split('/').pop() || '');
    const job = jobs.get(id);
    if (!job) return sendError(res, 404, 'Job introuvable.', origin);
    return sendJson(res, 200, { job: publicJob(job) }, origin);
  }

  if (url.pathname === '/api/rage/catalog/search' && req.method === 'POST') {
    const body = await readJsonBody(req);
    const query = String(body.query || '').trim();
    if (query.length < 2 || query.length > 90 || /[\0\r\n]/.test(query)) {
      return sendError(res, 400, 'Recherche invalide (2 à 90 caractères).', origin);
    }
    const limit = Math.max(1, Math.min(Number(body.limit) || 20, 50));
    const words = query.split(/\s+/).slice(0, 8);
    const args = ['catalog', 'search', ...words, '--kind', 'model', '--limit', String(limit), '--json'];
    const result = await commandText((await rageEnvironment()).rage, args, {
      env: (await rageEnvironment()).env,
      timeoutMs: 30000,
      maxOutput: 8 * 1024 * 1024
    });
    return sendJson(res, 200, JSON.parse(result.stdout), origin);
  }

  if (url.pathname === '/api/rage/catalog/export' && req.method === 'POST') {
    const body = await readJsonBody(req);
    const key = String(body.key || '');
    const id = Number(body.id);
    if (!key || key.length > 500 || /[\0\r\n]/.test(key) || !Number.isSafeInteger(id) || id <= 0) {
      return sendError(res, 400, 'Clé ou identifiant de catalogue invalide.', origin);
    }
    const { game, rage, env } = await rageEnvironment();
    if (!game) return sendError(res, 409, 'Installation GTA V introuvable.', origin);
    const keyHash = await gameCacheKey(game);
    const output = path.join(cacheRoot, keyHash, 'models');
    await fs.mkdir(output, { recursive: true });
    const glb = path.join(output, `${id}.glb`);
    const thumb = path.join(output, `${id}.jpg`);
    if (!await exists(glb)) {
      await commandText(rage, [
        'catalog', 'model', '--key', key, '-o', output,
        '--limit', '1', '--skip-existing', '--thumb', '320', '--json'
      ], { env, timeoutMs: 180000, maxOutput: 4 * 1024 * 1024 });
    }
    if (!await exists(glb)) return sendError(res, 502, 'Le modèle GLB n’a pas été écrit par rage-cli.', origin);
    const stat = await fs.stat(glb);
    return sendJson(res, 200, {
      id,
      key,
      bytes: stat.size,
      url: `/api/rage/model/${id}.glb?build=${keyHash}`,
      thumbUrl: await exists(thumb) ? `/api/rage/model/${id}.jpg?build=${keyHash}` : null
    }, origin);
  }

  const modelMatch = url.pathname.match(/^\/api\/rage\/model\/(\d+)\.(glb|jpg)$/);
  if (modelMatch && req.method === 'GET') {
    const { game } = await rageEnvironment();
    const keyHash = url.searchParams.get('build') || await gameCacheKey(game);
    if (!/^[a-f0-9]{16}$/.test(keyHash)) return sendError(res, 400, 'Build invalide.', origin);
    const file = path.join(cacheRoot, keyHash, 'models', `${modelMatch[1]}.${modelMatch[2]}`);
    const root = path.join(cacheRoot, keyHash, 'models');
    if (!isInside(root, file) || !await exists(file)) return sendError(res, 404, 'Fichier modèle introuvable.', origin);
    return serveFile(res, file, modelMatch[2] === 'glb' ? 'model/gltf-binary' : 'image/jpeg', origin);
  }

  if (url.pathname === '/api/rage/rpf/search' && req.method === 'POST') {
    const body = await readJsonBody(req);
    const pattern = String(body.pattern || '').trim();
    if (pattern.length < 2 || pattern.length > 120 || /[\0\r\n]/.test(pattern)) {
      return sendError(res, 400, 'Motif de recherche RPF invalide.', origin);
    }
    const { game } = await rageEnvironment();
    if (!game) return sendError(res, 409, 'Installation GTA V introuvable.', origin);
    const limit = Math.max(1, Math.min(Number(body.limit) || 80, 200));
    const job = await startJob(`rpf-search:${pattern}:${limit}`, [
      'search', game.root, pattern, '--json', '--limit', String(limit)
    ], { parseJson: true, timeoutMs: 5 * 60 * 1000 });
    return sendJson(res, 202, { job: publicJob(job) }, origin);
  }

  if (url.pathname === '/api/rage/rpf/extract' && req.method === 'POST') {
    const body = await readJsonBody(req);
    try {
      return sendJson(res, 200, withExtractionUrls(await extractHitsValidated(body.hits)), origin);
    } catch (error) {
      return sendError(res, 400, error instanceof Error ? error.message : 'Extraction RPF impossible.', origin);
    }
  }

  if (url.pathname === '/api/rage/mlo/assemble' && req.method === 'POST') {
    const body = await readJsonBody(req);
    try {
      const plan = await planMloAssembly(body.hits);
      const extracted = withExtractionUrls(await extractHitsValidated(plan.hits));
      return sendJson(res, 200, { ...extracted, plan: plan.details }, origin);
    } catch (error) {
      return sendError(res, 400, error instanceof Error ? error.message : 'Assemblage MLO impossible.', origin);
    }
  }

  if (url.pathname.startsWith('/api/rage/rpf/file/') && req.method === 'GET') {
    const parts = url.pathname.split('/').slice(5);
    if (parts.length < 2) return sendError(res, 404, 'Fichier extrait introuvable.', origin);
    const batchId = decodeURIComponent(parts[0]);
    if (!/^[a-f0-9]{24}$/.test(batchId)) return sendError(res, 400, 'Batch invalide.', origin);
    let relativeParts;
    try {
      relativeParts = parts.slice(1).map((part) => decodeURIComponent(part));
    } catch {
      return sendError(res, 400, 'Chemin encodé invalide.', origin);
    }
    if (relativeParts.some((part) => !part || part === '.' || part === '..' || part.includes('/') || part.includes('\\'))) {
      return sendError(res, 400, 'Chemin extrait dangereux.', origin);
    }
    const root = path.join(cacheRoot, 'rpf', batchId);
    const file = path.resolve(root, ...relativeParts);
    if (!isInside(root, file) || !await exists(file)) return sendError(res, 404, 'Fichier extrait introuvable.', origin);
    return serveFile(res, file, 'application/octet-stream', origin);
  }

  return sendError(res, 404, 'Endpoint API introuvable.', origin);
}

const server = http.createServer(async (req, res) => {
  const origin = req.headers.origin || '';
  if (origin && !allowedOrigins.has(origin)) {
    return sendError(res, 403, 'Origine non autorisée.', origin);
  }
  if (req.method === 'OPTIONS') {
    if (origin) res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    res.setHeader('Access-Control-Max-Age', '300');
    res.writeHead(204);
    res.end();
    return;
  }
  try {
    const url = new URL(req.url || '/', `http://${host}:${port}`);
    await handleApi(req, res, url, origin);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Erreur interne du backend.';
    const details = error?.result?.stderr?.trim?.().slice(-1500);
    sendError(res, 500, message, origin, details || undefined);
  }
});

server.listen(port, host, () => {
  console.log(`[cypherforge] backend RAGE local: http://${host}:${port}`);
  console.log(`[cypherforge] cache local: ${cacheRoot}`);
});
