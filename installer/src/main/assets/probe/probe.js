import { Simulation } from '../sim.js';
import { PlanetScene } from '../scene.js';
import { artVersion, hasGpu } from '../planet-art.js';

const frame = () => new Promise(resolve => requestAnimationFrame(resolve));

function countLitPixels(canvas) {
  const { width, height } = canvas;
  const pixels = canvas.getContext('2d').getImageData(0, 0, width, height).data;
  let planet = 0;
  let rings = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const index = (y * width + x) * 4;
      // The unlit sky is dark blue. Both the lit globe and rings are warm.
      if (pixels[index] < 64 || pixels[index] <= pixels[index + 2]) continue;
      if (Math.abs(x - width / 2) > width * 0.25) rings++;
      else planet++;
    }
  }
  return { planet, rings };
}

async function testRenderer() {
  const sim = new Simulation('solar');
  const canvas = document.querySelector('canvas');
  const scene = new PlanetScene(canvas);
  const options = { selectedId: 'saturn', stars: false };
  try {
    // The production renderer increments artVersion when each of its initial
    // Saturn and ring textures loads. Its untextured placeholder cannot pass.
    while (artVersion < 2) await frame();
    scene.render(sim, options);
    const full = countLitPixels(canvas);
    const area = canvas.width * canvas.height;
    if (full.planet < area * 0.03 || full.rings < area * 0.003) return false;

    const originalX = sim.getBody('saturn').position[0];
    sim.step(1 / 24);
    if (sim.getBody('saturn').position[0] === originalX) return false;
    await frame();
    scene.zoom(0.65);
    scene.render(sim, options);
    const smaller = countLitPixels(canvas);
    const ratio = (smaller.planet + smaller.rings) / (full.planet + full.rings);
    return ratio > 0.2 && ratio < 0.75;
  } finally {
    scene.destroy();
  }
}

testRenderer().then(passed => SiderealProbe.complete(passed, hasGpu()))
  .catch(() => SiderealProbe.complete(false, false));
