import { carvedHeight as terr } from './js/terrain.js';
// station pad flatness
for (const [x,z] of [[2.3,752],[0,748],[7,745],[-3,760],[2.3,740],[2.3,764],[20,752],[-15,752],[2.3,730],[2.3,775]]) {
  console.log(`(${x},${z}) h=${terr(x,z).toFixed(2)}`);
}
