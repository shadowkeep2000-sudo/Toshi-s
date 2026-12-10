'use strict';
const fs = require('fs');
const path = require('path');
const sharp = require('sharp');

const root = path.join(__dirname, '..');
const svg = fs.readFileSync(path.join(root, 'src', 'renderer', 'logo.svg'));
fs.mkdirSync(path.join(root, 'build'), { recursive: true });

Promise.all([
  sharp(svg, { density: 384 }).resize(512, 512).png().toFile(path.join(root, 'build', 'icon.png')),
  sharp(svg, { density: 384 }).resize(256, 256).png().toFile(path.join(root, 'src', 'renderer', 'logo.png'))
]).then(() => console.log('Icons created')).catch(e => { console.error(e); process.exit(1); });
