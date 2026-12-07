// Lights that LED Studio has a 3D model of. The Scene Builder draws the model around the light's own sections, so
// the light looks like the thing on the wall and not only like a few dots.
//
// height: how tall the model is, in its own units. A light's map is the model's coordinates divided by this, with
// its depth turned round (a map's depth runs away from the viewer), so the model and the sections line up.

// Where each of a light's sections sits on its model is kept with the server (GOVEE_KNOWN in engine.py), because the
// Setup Wizard makes the light's map there.

export const MODELS = {
  // twins: a section that is two lights on the real thing. The large top and bottom lights of this one are a single
  // section (they always show the same color), and its map puts that section on the top light; the picture shows a
  // second dot on the bottom light, in the same color. Each is [which section, where the other light is in the map].
  H7076: { file: 'models/govee-h7076.glb', height: 0.26, size: 0.22, what: 'Govee up-down wall light', twins: [[0, [0, 0.01, 0]]],
    // How the lit parts of the model are filled in, so the light is drawn as the thing itself and not as dots:
    // panels   a part of the model that is one section, filled with that section's color (both large lights)
    // strips   a part cut along its length into sections, bottom to top, each filled with its own color;
    //          side says which of the part's two pieces it is (-1 left, 1 right, as you face the light)
    panels: [{ part: 'MainLight', section: 0 }],
    strips: [{ part: 'RGBStrip', side: -1, first: 1, count: 17 }, { part: 'RGBStrip', side: 1, first: 18, count: 17 }] }
};
