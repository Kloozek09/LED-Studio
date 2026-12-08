// Opal
// Made with the Effect Wizard in LED Studio. Open it there to change it.
var composition = {"name":"Opal","shape":"cone","seconds":30,"base":"#0a0a14","layers":[{"type":"prism","start":0,"end":1,"fade":0.04,"opacity":1,"blend":"normal","colors":{},"p":{"spread":2,"flow":9,"speed":1,"pastel":7}},{"type":"caustics","start":0,"end":1,"fade":0.04,"opacity":0.35,"blend":"add","colors":{"a":"#ffffff","b":"#000000"},"p":{"scale":2,"speed":2,"sharp":8}}]};
var settings = Compose.settings(composition);
var createAnimation = function (settings) { return Compose.animation(composition, settings); };
