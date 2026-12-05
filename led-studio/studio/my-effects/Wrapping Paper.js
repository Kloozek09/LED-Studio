// Wrapping Paper
// Made with the Effect Wizard in LED Studio. Open it there to change it.
var composition = {"name":"Wrapping Paper","shape":"cone","seconds":16,"base":"#000000","layers":[{"type":"diamonds","start":0,"end":1,"fade":0.04,"opacity":1,"blend":"normal","colors":{"a":"#ffc21a","b":"#b3001b"},"p":{"count":8,"rows":6,"soft":2,"speed":2}},{"type":"sparkle","start":0,"end":1,"fade":0.04,"opacity":1,"blend":"add","colors":{"a":"#ffffff","b":"#ffe9b0"},"p":{"amount":2}}]};
var settings = Compose.settings(composition);
var createAnimation = function (settings) { return Compose.animation(composition, settings); };
