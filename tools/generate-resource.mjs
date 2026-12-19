import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';

const args = new Map();
for (let index = 2; index < process.argv.length; index += 2) {
  args.set(process.argv[index], process.argv[index + 1]);
}

const type = args.get('--type');
const name = args.get('--name');
const output = args.get('--output') ?? 'generated';

const types = new Set(['mapping', 'props', 'weapons', 'clothing', 'vehicles']);
if (!types.has(type) || !name) {
  console.error('Usage: npm run create:resource -- --type <mapping|props|weapons|clothing|vehicles> --name <nom_resource> [--output dossier]');
  process.exit(1);
}

if (!/^[a-z][a-z0-9_]{2,48}$/.test(name)) {
  console.error('Nom invalide. Utiliser snake_case minuscule, 3 à 49 caractères, en commençant par une lettre.');
  process.exit(1);
}

const manifests = {
  mapping: `fx_version 'cerulean'\ngame 'gta5'\n\nthis_is_a_map 'yes'\n\ndescription '${name} - mapping/MLO généré par CypherForge Studio'\n`,
  props: `fx_version 'cerulean'\ngame 'gta5'\n\ndescription '${name} - pack de props généré par CypherForge Studio'\n`,
  weapons: `fx_version 'cerulean'\ngame 'gta5'\n\ndescription '${name} - pack d\'armes généré par CypherForge Studio'\n\nfiles {\n    'data/weapons.meta',\n    'data/weaponarchetypes.meta',\n    'data/weaponcomponents.meta'\n}\n\ndata_file 'WEAPONINFO_FILE' 'data/weapons.meta'\ndata_file 'WEAPON_METADATA_FILE' 'data/weaponarchetypes.meta'\ndata_file 'WEAPONCOMPONENTSINFO_FILE' 'data/weaponcomponents.meta'\n`,
  clothing: `fx_version 'cerulean'\ngame 'gta5'\n\ndescription '${name} - pack vêtements/chaînes généré par CypherForge Studio'\n`,
  vehicles: `fx_version 'cerulean'\ngame 'gta5'\n\ndescription '${name} - pack véhicules généré par CypherForge Studio'\n\nfiles {\n    'data/vehicles.meta',\n    'data/carvariations.meta',\n    'data/carcols.meta',\n    'data/handling.meta'\n}\n\ndata_file 'VEHICLE_METADATA_FILE' 'data/vehicles.meta'\ndata_file 'VEHICLE_VARIATION_FILE' 'data/carvariations.meta'\ndata_file 'CARCOLS_FILE' 'data/carcols.meta'\ndata_file 'HANDLING_FILE' 'data/handling.meta'\n`
};

const notes = {
  mapping: [
    'Placer les .ymap/.ytyp/.ydr/.ytd/.ybn dans stream/.',
    'Générer _manifest.ymf avec CodeWalker avant le test final.',
    'Ne pas commiter d’assets extraits de GTA V.'
  ],
  props: [
    'Nommer les objets prop_* en minuscules.',
    'Ajouter les .ydr/.ytd/.ybn dans stream/.',
    'Tester collision, LOD et poids avant publication.'
  ],
  weapons: [
    'Nommer les modèles w_* et aligner weapons.meta.',
    'Compléter data/ avec les meta finales.',
    'Vérifier les hash WEAPON_* et les composants.'
  ],
  clothing: [
    'Placer les .ydd/.ytd dans stream/.',
    'Respecter la numérotation contiguë mp_m/mp_f.',
    'Pour les chaînes, choisir explicitement accessoire ou prop.'
  ],
  vehicles: [
    'Placer les .yft/.ytd dans stream/.',
    'Compléter vehicles/carcols/carvariations/handling.',
    'Vérifier les conflits modKits et sirenSettings.'
  ]
};

const root = resolve(join(output, name));
await mkdir(join(root, 'stream'), { recursive: true });
if (type === 'weapons' || type === 'vehicles') await mkdir(join(root, 'data'), { recursive: true });

await writeFile(join(root, 'fxmanifest.lua'), manifests[type], 'utf8');
await writeFile(join(root, 'README.md'), `# ${name}\n\n${notes[type].map((note) => `- ${note}`).join('\n')}\n`, 'utf8');

if (type === 'weapons') {
  const emptyMeta = '<?xml version="1.0" encoding="UTF-8"?>\n<!-- Compléter avec les définitions finales. -->\n';
  await writeFile(join(root, 'data', 'weapons.meta'), emptyMeta, 'utf8');
  await writeFile(join(root, 'data', 'weaponarchetypes.meta'), emptyMeta, 'utf8');
  await writeFile(join(root, 'data', 'weaponcomponents.meta'), emptyMeta, 'utf8');
}

if (type === 'vehicles') {
  const emptyMeta = '<?xml version="1.0" encoding="UTF-8"?>\n<!-- Compléter avec les définitions finales. -->\n';
  for (const file of ['vehicles.meta', 'carvariations.meta', 'carcols.meta', 'handling.meta']) {
    await writeFile(join(root, 'data', file), emptyMeta, 'utf8');
  }
}

console.log(`Ressource créée: ${root}`);
