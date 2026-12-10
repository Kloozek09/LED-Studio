// Polar Express
// Made with the Effect Wizard in LED Studio. Open it there to change it.
var composition = {"name":"Polar Express","shape":"cone","seconds":16,"base":"#000000","layers":[{"type":"preset-polar-express","start":0,"end":1,"fade":0,"opacity":1,"blend":"normal","colors":{"a":"#ff1420","b":"#10c838","c":"#ffb820","d":"#2868ff"},"p":{"cars":7,"turns":3}}]};
var settings = Compose.settings(composition);
var createAnimation = function (settings) { return Compose.animation(composition, settings); };
