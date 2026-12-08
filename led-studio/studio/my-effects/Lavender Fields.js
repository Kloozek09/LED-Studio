// Lavender Fields
// Made with the Effect Wizard in LED Studio. Open it there to change it.
var composition = {"name":"Lavender Fields","shape":"cone","seconds":28,"base":"#0c0418","layers":[{"type":"silk","start":0,"end":1,"fade":0.04,"opacity":1,"blend":"normal","colors":{"a":"#4a2a9a","b":"#b08aff","c":"#ffd6f2"},"p":{"folds":2,"speed":2,"sheen":4}},{"type":"glows","start":0,"end":1,"fade":0.04,"opacity":0.45,"blend":"add","colors":{"a":"#ffc2ea","b":"#d0b0ff"},"p":{"count":6,"size":6,"speed":2}}]};
var settings = Compose.settings(composition);
var createAnimation = function (settings) { return Compose.animation(composition, settings); };
