// Comet Chase
// Made with the Effect Wizard in LED Studio. Open it there to change it.
var composition = {"name":"Comet Chase","shape":"cone","seconds":12,"base":"#000000","layers":[{"type":"preset-comet-chase","start":0,"end":1,"fade":0,"opacity":1,"blend":"normal","colors":{"a":"#fff6d8","b":"#ff7a00"},"p":{"comets":3,"turns":3,"tail":5}}]};
var settings = Compose.settings(composition);
var createAnimation = function (settings) { return Compose.animation(composition, settings); };
