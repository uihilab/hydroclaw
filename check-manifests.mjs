import { readFileSync } from 'fs';
const skills = ['hydro-resample','hydro-mann-kendall','hydro-plot-timeseries','hydro-water-balance','hydro-percentile-rank'];
for (const s of skills) {
  const p = `compute/skills/${s}/skill.json`;
  try {
    const raw = readFileSync(p, 'utf8');
    const parsed = JSON.parse(raw);
    console.log(`${s}: id=${parsed.id} runtime=${parsed.runtime} match=${parsed.id === s}`);
  } catch(e) {
    try {
      const raw = readFileSync(p, 'utf8');
      console.log(`${s} FAIL: ${e.message.slice(0,100)}`);
      console.log(`  bytes[0..3]: ${Buffer.from(raw,'utf8').slice(0,4).toString('hex')}`);
      console.log(`  first chars: ${raw.slice(0,60)}`);
    } catch(e2) { console.log(`${s} READ ERROR: ${e2.message}`); }
  }
}
