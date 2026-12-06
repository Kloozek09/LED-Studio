// Lights that LED Studio has a 3D model of. The Scene Builder draws the model around the light's own sections, so
// the light looks like the thing on the wall and not only like a few dots.
//
// height: how tall the model is, in its own units. A light's map is the model's coordinates divided by this, with
// its depth turned round (a map's depth runs away from the viewer), so the model and the sections line up.

// Where each of a light's sections sits on its model is kept with the server (GOVEE_KNOWN in engine.py), because the
// Setup Wizard makes the light's map there.

export const MODELS = {
  H7076: { file: 'models/govee-h7076.glb', height: 0.26, size: 0.16, what: 'Govee up-down wall light' }
};
