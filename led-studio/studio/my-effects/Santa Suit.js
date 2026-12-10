// Santa Suit
// Made with the Effect Wizard in LED Studio. Open it there to change it.
var composition = {"name":"Santa Suit","shape":"cone","seconds":16,"base":"#000000","layers":[{"type":"preset-santa-suit","start":0,"end":1,"fade":0,"opacity":1,"blend":"normal","colors":{"a":"#e00018","b":"#ffffff","c":"#ffc030"},"p":{"turns":1,"fur":6}}]};
var settings = Compose.settings(composition);
var createAnimation = function (settings) { return Compose.animation(composition, settings); };
