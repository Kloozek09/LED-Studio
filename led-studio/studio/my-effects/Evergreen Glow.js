// Evergreen Glow
// Made with the Effect Wizard in LED Studio. Open it there to change it.
var composition = {"name":"Evergreen Glow","shape":"cone","seconds":28,"base":"#010a04","layers":[{"type":"mist","start":0,"end":1,"fade":0.04,"opacity":1,"blend":"normal","colors":{"a":"#1a8a3a","b":"#04361a"},"p":{"size":6,"amount":7,"speed":2}},{"type":"glows","start":0,"end":1,"fade":0.04,"opacity":0.75,"blend":"add","colors":{"a":"#ffb347","b":"#ff3a2a"},"p":{"count":8,"size":3,"speed":2}},{"type":"sparkle","start":0,"end":1,"fade":0.04,"opacity":0.8,"blend":"add","colors":{"a":"#ffffff","b":"#ffe9b0"},"p":{"amount":1,"speed":2}}]};
var settings = Compose.settings(composition);
var createAnimation = function (settings) { return Compose.animation(composition, settings); };
