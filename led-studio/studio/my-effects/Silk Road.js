// Silk Road
// Made with the Effect Wizard in LED Studio. Open it there to change it.
var composition = {"name":"Silk Road","shape":"cone","seconds":26,"base":"#1a0006","layers":[{"type":"silk","start":0,"end":1,"fade":0.04,"opacity":1,"blend":"normal","colors":{"a":"#8a0018","b":"#e0541a","c":"#ffe2b0"},"p":{"folds":2,"speed":2,"sheen":6}}]};
var settings = Compose.settings(composition);
var createAnimation = function (settings) { return Compose.animation(composition, settings); };
