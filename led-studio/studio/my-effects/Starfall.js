// Starfall
// Made with the Effect Wizard in LED Studio. Open it there to change it.
var composition = {"name":"Starfall","shape":"cone","seconds":18,"base":"#000000","layers":[{"type":"preset-starfall","start":0,"end":1,"fade":0,"opacity":1,"blend":"normal","colors":{"a":"#fff6d8","b":"#ffb020","c":"#06103c"},"p":{"comets":3,"tail":5}}]};
var settings = Compose.settings(composition);
var createAnimation = function (settings) { return Compose.animation(composition, settings); };
