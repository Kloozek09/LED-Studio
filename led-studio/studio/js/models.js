// Lights that LED Studio has a 3D model of. The Scene Builder draws the model around the light's own sections, so
// the light looks like the thing on the wall and not only like a few dots.
//
// height: how tall the model is, in its own units. A light's map is the model's coordinates divided by this, with
// its depth turned round (a map's depth runs away from the viewer), so the model and the sections line up.

// Where each of a light's sections sits on its model is kept with the server (GOVEE_KNOWN in engine.py), because the
// Setup Wizard makes the light's map there.

export const MODELS = {
  H7076: { file: 'models/govee-h7076.glb', height: 0.26, size: 0.22, what: 'Govee up-down wall light',
    // How the lit parts of the model are filled in, so the light is drawn as the thing itself and not as dots:
    // panels   a part of the model filled with one section's color. `low` and `high`: the part is two lights, one
    //          above the other (this one's large bottom and top lights), each filled with its own section's color
    // strips   a part cut along its length into sections, bottom to top, each filled with its own color;
    //          side says which of the part's two pieces it is (-1 left, 1 right, as you face the light)
    panels: [{ part: 'MainLight', high: 0, low: 1 }],
    strips: [{ part: 'RGBStrip', side: -1, first: 2, count: 17 }, { part: 'RGBStrip', side: 1, first: 19, count: 17 }] }
};
