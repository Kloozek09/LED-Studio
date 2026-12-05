// Sunset Boulevard
// Made with the Effect Wizard in LED Studio. Open it there to change it.
var composition = {"name":"Sunset Boulevard","shape":"cone","seconds":20,"base":"#1a0020","layers":[{"type":"gradient","start":0,"end":1,"fade":0.04,"opacity":1,"blend":"normal","colors":{"a":"#ff5a00","b":"#5a0aa0"},"p":{}},{"type":"plasma","start":0,"end":1,"fade":0.04,"opacity":0.45,"blend":"normal","colors":{"a":"#ffb000","b":"#ff2a6a"},"p":{"scale":2,"speed":2,"contrast":3}},{"type":"sparkle","start":0,"end":1,"fade":0.04,"opacity":1,"blend":"add","colors":{"a":"#ffe9b0","b":"#ffffff"},"p":{"amount":1}}]};
var settings = Compose.settings(composition);
var createAnimation = function (settings) { return Compose.animation(composition, settings); };
