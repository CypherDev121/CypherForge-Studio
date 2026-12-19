import { readdir, readFile, stat } from 'node:fs/promises';
import { join, extname } from 'node:path';

const roots = ['src', 'index.html'];
const scannedExtensions = new Set(['.ts', '.tsx', '.js', '.jsx', '.html']);
const findings = [];

const rules = [
  {
    id: 'XSS001',
    pattern: /\.innerHTML\s*=/,
    message: 'innerHTML détecté : utiliser textContent, replaceChildren ou un sanitizer explicite.'
  },
  {
    id: 'XSS002',
    pattern: /insertAdjacentHTML\s*\(/,
    message: 'insertAdjacentHTML détecté : injection HTML potentiellement dangereuse.'
  },
  {
    id: 'XSS003',
    pattern: /\beval\s*\(/,
    message: 'eval détecté : équivalent exécution de code non fiable.'
  },
  {
    id: 'XSS004',
    pattern: /new\s+Function\s*\(/,
    message: 'new Function détecté : équivalent eval.'
  },
  {
    id: 'XSS005',
    pattern: /document\.write\s*\(/,
    message: 'document.write détecté.'
  },
  {
    id: 'XSS006',
    pattern: /dangerouslySetInnerHTML/,
    message: 'Injection HTML React dangereuse détectée.'
  },
  {
    id: 'XSS007',
    pattern: /['"`]javascript:/i,
    message: 'URL javascript: détectée.'
  }
];

async function collect(path) {
  const info = await stat(path);
  if (info.isDirectory()) {
    const entries = await readdir(path);
    const nested = await Promise.all(entries.map((entry) => collect(join(path, entry))));
    return nested.flat();
  }
  return scannedExtensions.has(extname(path)) ? [path] : [];
}

for (const root of roots) {
  const files = await collect(root);
  for (const file of files) {
    const content = await readFile(file, 'utf8');
    const lines = content.split(/\r?\n/);
    lines.forEach((line, index) => {
      for (const rule of rules) {
        if (rule.pattern.test(line)) {
          findings.push({ file, line: index + 1, rule: rule.id, message: rule.message, source: line.trim() });
        }
      }
    });
  }
}

if (findings.length > 0) {
  console.error('Audit XSS : violations détectées');
  for (const finding of findings) {
    console.error(`${finding.file}:${finding.line} ${finding.rule} ${finding.message}`);
    console.error(`  ${finding.source}`);
  }
  process.exit(1);
}

console.log('Audit XSS : aucune injection HTML dangereuse détectée.');
