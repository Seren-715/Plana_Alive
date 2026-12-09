// Palette variation only. Every animation method and timing comes from the
// latest reconstruction, including its extended secondary light.
import { BlueArchiveClickEffect } from './click-effect.js';

export class PlanaClickEffect extends BlueArchiveClickEffect {
  static palette = {
    impact: '#fff9fd', disk: '#c5b5e7',
    halo: [.93,.85,1], ring: [1,.95,.99], triangle: [.97,.91,1],
    light: [[223,201,255],[223,201,255],[240,215,255],[248,229,255]]
  };
}
