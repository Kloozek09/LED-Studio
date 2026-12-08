// Liquid Rainbow
// Made with the Effect Wizard in LED Studio. Open it there to change it.
var composition = {"name":"Liquid Rainbow","shape":"cone","seconds":28,"base":"#000000","layers":[{"type":"prism","start":0,"end":1,"fade":0.04,"opacity":1,"blend":"normal","colors":{},"p":{"spread":1,"flow":7,"speed":2,"pastel":1}}]};
var settings = Compose.settings(composition);
var createAnimation = function (settings) { return Compose.animation(composition, settings); };
