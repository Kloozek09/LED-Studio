// Tropical Punch
// Made with the Effect Wizard in LED Studio. Open it there to change it.
var composition = {"name":"Tropical Punch","shape":"cone","seconds":14,"base":"#000000","layers":[{"type":"tricolor","start":0,"end":1,"fade":0.04,"opacity":1,"blend":"normal","colors":{"a":"#ff7a00","b":"#ff2a7a","c":"#ffe03a"},"p":{"way":0,"repeat":1,"soft":8,"speed":3}},{"type":"sparkle","start":0,"end":1,"fade":0.04,"opacity":1,"blend":"add","colors":{"a":"#ffffff","b":"#ffe9b0"},"p":{"amount":2}}]};
var settings = Compose.settings(composition);
var createAnimation = function (settings) { return Compose.animation(composition, settings); };
