// Frost Creep
// Made with the Effect Wizard in LED Studio. Open it there to change it.
var composition = {"name":"Frost Creep","shape":"cone","seconds":20,"base":"#000000","layers":[{"type":"preset-frost-creep","start":0,"end":1,"fade":0,"opacity":1,"blend":"normal","colors":{"a":"#a8d8ff","b":"#ffffff","c":"#04300e"},"p":{"ragged":6,"glitter":6}}]};
var settings = Compose.settings(composition);
var createAnimation = function (settings) { return Compose.animation(composition, settings); };
