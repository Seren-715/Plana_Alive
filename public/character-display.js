// The cloud has one active speaker. Idle projections are local and never write controls.
export function projectCharacter(state, catalog, profile) {
  if (!profile) return state;
  const character = profile.fixedCharacter || state.character;
  const local = { ...state, character, zoom: profile.zoom, x: profile.x, y: profile.y };
  if (character === state.character) return local;
  return { ...local, emotion: 'neutral', expression: '00', halo: 'normal', intensity: .4,
    mouth: 0, mouthMode: 'original', closedMouth: catalog[character].closed, openMouth: catalog[character].open,
    speechPhase: 'idle', subtitle: '', blush: 0, sweat: 0, tears: 0, headTilt: 0, bodyLean: 0,
    haloLift: 0, haloRotation: 0, gazeX: 0, gazeY: 0 };
}
