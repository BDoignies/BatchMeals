// Converts the ANSES Ciqual XML export into the compact JSON used by the app.
//
// Usage: node scripts/build-ciqual.mjs <directory containing the Ciqual XML files> [version]
// The directory must contain alim_*.xml, alim_grp_*.xml and compo_*.xml
// (as found in the "XML" zip published by ANSES). Output: resources/ciqual.json.gz
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const dir = process.argv[2];
if (!dir) {
	console.error('Usage: node scripts/build-ciqual.mjs <ciqual-xml-dir> [version]');
	process.exit(1);
}

/** The constituents kept by the app: key, Ciqual const_code(s), French label, unit. */
export const NUTRIENTS = [
	['energy_kcal', [328, 333], 'Énergie', 'kcal'],
	['protein', [25000, 25003], 'Protéines', 'g'],
	['carbs', [31000], 'Glucides', 'g'],
	['sugars', [32000], 'dont sucres', 'g'],
	['starch', [33110], 'dont amidon', 'g'],
	['fiber', [34100], 'Fibres', 'g'],
	['fat', [40000], 'Lipides', 'g'],
	['sat_fat', [40302], 'dont AG saturés', 'g'],
	['mono_fat', [40303], 'dont AG mono-insaturés', 'g'],
	['poly_fat', [40304], 'dont AG polyinsaturés', 'g'],
	['omega3_ala', [41833], 'Oméga-3 (ALA)', 'g'],
	['omega3_epa', [42053], 'Oméga-3 (EPA)', 'g'],
	['omega3_dha', [42263], 'Oméga-3 (DHA)', 'g'],
	['salt', [10004], 'Sel', 'g'],
	['water', [400], 'Eau', 'g'],
	['alcohol', [60000], 'Alcool', 'g'],
	['cholesterol', [75100], 'Cholestérol', 'mg'],
	['sodium', [10110], 'Sodium', 'mg'],
	['potassium', [10190], 'Potassium', 'mg'],
	['calcium', [10200], 'Calcium', 'mg'],
	['magnesium', [10120], 'Magnésium', 'mg'],
	['phosphorus', [10150], 'Phosphore', 'mg'],
	['iron', [10260], 'Fer', 'mg'],
	['zinc', [10300], 'Zinc', 'mg'],
	['copper', [10290], 'Cuivre', 'mg'],
	['manganese', [10251], 'Manganèse', 'mg'],
	['selenium', [10340], 'Sélénium', 'µg'],
	['iodine', [10530], 'Iode', 'µg'],
	['retinol', [51200], 'Vitamine A (rétinol)', 'µg'],
	['beta_carotene', [51330], 'Bêta-carotène', 'µg'],
	['vit_d', [52100], 'Vitamine D', 'µg'],
	['vit_e', [53100], 'Vitamine E', 'mg'],
	['vit_k1', [54101], 'Vitamine K1', 'µg'],
	['vit_c', [55100], 'Vitamine C', 'mg'],
	['vit_b1', [56100], 'Vitamine B1', 'mg'],
	['vit_b2', [56200], 'Vitamine B2', 'mg'],
	['vit_b3', [56310], 'Vitamine B3', 'mg'],
	['vit_b5', [56400], 'Vitamine B5', 'mg'],
	['vit_b6', [56500], 'Vitamine B6', 'mg'],
	['vit_b9', [56700], 'Vitamine B9 (folates)', 'µg'],
	['vit_b12', [56600], 'Vitamine B12', 'µg']
];

function findFile(prefix) {
	const f = fs.readdirSync(dir).find((n) => n.toLowerCase().startsWith(prefix) && n.endsWith('.xml'));
	if (!f) throw new Error(`No ${prefix}*.xml in ${dir}`);
	return path.join(dir, f);
}

function read(file) {
	const buf = fs.readFileSync(file);
	const head = buf.subarray(0, 100).toString('latin1');
	const enc = /encoding="(utf-8|UTF-8)"/.test(head) ? 'utf8' : 'latin1';
	// windows-1252 ~ latin1 except a few chars (œ, €, ’); fix the common ones.
	let s = buf.toString(enc);
	if (enc === 'latin1') s = s.replace(/\x9c/g, 'œ').replace(/\x8c/g, 'Œ').replace(/\x92/g, '’').replace(/\x80/g, '€');
	return s;
}

function records(xml, tag) {
	const re = new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`, 'g');
	const out = [];
	let m;
	while ((m = re.exec(xml))) {
		const rec = {};
		const fre = /<([a-zA-Z_]+)>([\s\S]*?)<\/\1>/g;
		let f;
		while ((f = fre.exec(m[1]))) rec[f[1].toLowerCase()] = f[2].trim().replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
		out.push(rec);
	}
	return out;
}

function parseValue(v) {
	if (v === undefined || v === '' || v === '-') return null;
	if (/traces/i.test(v) || v.startsWith('<')) return 0;
	const n = Number(v.replace(',', '.'));
	return Number.isFinite(n) ? n : null;
}

const alim = records(read(findFile('alim_2') || findFile('alim')), 'ALIM');
const grp = records(read(findFile('alim_grp')), 'ALIM_GRP');
console.log(`${alim.length} foods, ${grp.length} group rows`);

const groups = {};
for (const g of grp) {
	groups[g.alim_grp_code] = g.alim_grp_nom_fr;
	groups[g.alim_ssgrp_code] = g.alim_ssgrp_nom_fr;
	if (g.alim_ssssgrp_code && g.alim_ssssgrp_code !== '000000') groups[g.alim_ssssgrp_code] = g.alim_ssssgrp_nom_fr;
}

const codeIndex = new Map();
NUTRIENTS.forEach(([, codes], i) => codes.forEach((c, prio) => codeIndex.set(c, [i, prio])));

const values = new Map(); // alim_code -> {vals, prios}
const compoXml = read(findFile('compo'));
const re = /<COMPO>\s*<alim_code>\s*(\d+)\s*<\/alim_code>\s*<const_code>\s*(\d+)\s*<\/const_code>\s*<teneur>([^<]*)<\/teneur>/g;
let m;
let count = 0;
while ((m = re.exec(compoXml))) {
	const idx = codeIndex.get(Number(m[2]));
	if (!idx) continue;
	const v = parseValue(m[3].trim());
	if (v === null) continue;
	let entry = values.get(m[1]);
	if (!entry) values.set(m[1], (entry = { vals: Array(NUTRIENTS.length).fill(null), prios: Array(NUTRIENTS.length).fill(99) }));
	if (idx[1] < entry.prios[idx[0]]) {
		entry.vals[idx[0]] = v;
		entry.prios[idx[0]] = idx[1];
	}
	count++;
}
console.log(`${count} composition values kept`);

const K = Object.fromEntries(NUTRIENTS.map(([key], i) => [key, i]));
/** Ciqual leaves energy blank for some foods: estimate it from macros (EU 1169/2011 factors). */
function fillEnergy(v) {
	if (v[K.energy_kcal] !== null) return;
	const p = v[K.protein];
	let c = v[K.carbs];
	if (c === null && v[K.sugars] !== null) c = v[K.sugars] + (v[K.starch] ?? 0);
	if (p === null || c === null) return;
	const kcal = 4 * p + 4 * c + 9 * (v[K.fat] ?? 0) + 2 * (v[K.fiber] ?? 0) + 7 * (v[K.alcohol] ?? 0);
	v[K.energy_kcal] = Math.round(kcal * 10) / 10;
}

const foods = alim
	.map((a) => {
		const code = Number(a.alim_code);
		const v = values.get(String(code))?.vals ?? Array(NUTRIENTS.length).fill(null);
		fillEnergy(v);
		return [code, a.alim_nom_fr, a.alim_grp_code, a.alim_ssgrp_code, a.alim_ssssgrp_code, v];
	})
	.sort((x, y) => x[0] - y[0]);

const out = {
	source: 'ANSES-CIQUAL',
	version: process.argv[3] || path.basename(findFile('alim_2')).replace(/^alim_|\.xml$/g, ''),
	licence: 'Licence Ouverte / Etalab',
	nutrients: NUTRIENTS.map(([key, , label, unit]) => ({ key, label, unit })),
	groups,
	foods
};
const target = path.resolve('resources/ciqual.json.gz');
fs.writeFileSync(target, zlib.gzipSync(JSON.stringify(out)));
console.log(`Wrote ${target} (${fs.statSync(target).size} bytes)`);
