// Double Helix
// Made with the Effect Wizard in LED Studio. Open it there to change it.
var composition = {"name":"Double Helix","shape":"cone","seconds":14,"base":"#000000","layers":[{"type":"preset-double-helix","start":0,"end":1,"fade":0,"opacity":1,"blend":"normal","colors":{"a":"#00c8ff","b":"#ff2da0"},"p":{"turns":2,"rungs":10}}]};
var settings = Compose.settings(composition);
var createAnimation = function (settings) { return Compose.animation(composition, settings); };
