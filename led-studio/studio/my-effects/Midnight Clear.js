// Midnight Clear
// Made with the Effect Wizard in LED Studio. Open it there to change it.
var composition = {"name":"Midnight Clear","shape":"cone","seconds":30,"base":"#01030f","layers":[{"type":"gradient","start":0,"end":1,"fade":0.04,"opacity":1,"blend":"normal","colors":{"a":"#020a2a","b":"#0a1a4a"},"p":{}},{"type":"mist","start":0,"end":1,"fade":0.04,"opacity":0.6,"blend":"normal","colors":{"a":"#5a7ad0","b":"#0c1a4a"},"p":{"size":7,"amount":5,"speed":1}},{"type":"glows","start":0,"end":1,"fade":0.04,"opacity":0.6,"blend":"add","colors":{"a":"#ffffff","b":"#ffe9b0"},"p":{"count":5,"size":4,"speed":2}},{"type":"sparkle","start":0,"end":1,"fade":0.04,"opacity":0.8,"blend":"add","colors":{"a":"#ffffff","b":"#ffe9b0"},"p":{"amount":2,"speed":2}}]};
var settings = Compose.settings(composition);
var createAnimation = function (settings) { return Compose.animation(composition, settings); };
