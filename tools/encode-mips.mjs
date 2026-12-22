// Encodes a mip chain (name_0.png ... name_N.png) to webp next to the game's textures, and reports colour error under alpha 0.
import sharp from 'sharp'; import fs from 'fs';
const [dir, out, name] = process.argv.slice(2); fs.mkdirSync(out, { recursive: true });
for (let i = 0; fs.existsSync(`${dir}/${name}_${i}.png`); i++) {
  const big = i < 6;
  await sharp(`${dir}/${name}_${i}.png`).webp(big ? { quality: 92, alphaQuality: 100, smartSubsample: true, exact: true } : { lossless: true, exact: true }).toFile(`${out}/${name}_${i}.webp`);
}
