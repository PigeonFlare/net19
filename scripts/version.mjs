import { readFileSync, writeFileSync } from 'node:fs';

const [version] = process.argv.slice(2);
if (!/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(version)) throw new Error('Usage: npm run version:set -- x.y.z');

const read = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8');
const files = ['manifest.json', 'package.json', 'package-lock.json'].map(name => [name, JSON.parse(read(name))]);
const previous = files[0][1].version;
const metadata = [...files.map(([, data]) => data), files[2][1].packages['']];
const policy = read('PRIVACY.md');
const notice = 'Applies to net19 ' + previous + '.';
if (!policy.includes(notice) || metadata.some(data => data.version !== previous)) throw new Error('Release versions disagree');
for (const data of metadata) data.version = version;
for (const [name, data] of files) writeFileSync(new URL('../' + name, import.meta.url), JSON.stringify(data, null, 2) + '\n');
writeFileSync(new URL('../PRIVACY.md', import.meta.url), policy.replace(notice, 'Applies to net19 ' + version + '.'));
