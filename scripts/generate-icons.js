#!/usr/bin/env node
// Generates PWA icon PNGs from public/icons/icon.svg. Run via `node scripts/generate-icons.js`.
const fs = require('fs');
const path = require('path');
const sharp = require('sharp');

const SVG = path.join(__dirname, '..', 'public', 'icons', 'icon.svg');
const OUT = path.join(__dirname, '..', 'public', 'icons');

async function gen() {
    const svg = fs.readFileSync(SVG);
    const targets = [192, 512];
    for (const size of targets) {
        const outFile = path.join(OUT, `icon-${size}.png`);
        await sharp(svg).resize(size, size).png().toFile(outFile);
        console.log('Generated', outFile);
    }
}
gen().catch((err) => { console.error(err); process.exit(1); });
