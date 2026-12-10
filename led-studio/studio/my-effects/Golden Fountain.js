// Golden Fountain
// Made with the Effect Wizard in LED Studio. Open it there to change it.
var composition = {"name":"Golden Fountain","shape":"cone","seconds":16,"base":"#000000","layers":[{"type":"preset-golden-fountain","start":0,"end":1,"fade":0,"opacity":1,"blend":"normal","colors":{"a":"#ffffff","b":"#ffb020","c":"#ff2800"},"p":{"sparks":6,"reach":7}}]};
var settings = Compose.settings(composition);
var createAnimation = function (settings) { return Compose.animation(composition, settings); };
