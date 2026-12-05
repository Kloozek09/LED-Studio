// Deep Sea
// Made with the Effect Wizard in LED Studio. Open it there to change it.
var composition = {"name":"Deep Sea","shape":"cone","seconds":20,"base":"#000a2a","layers":[{"type":"gradient","start":0,"end":1,"fade":0.04,"opacity":1,"blend":"normal","colors":{"a":"#000a2a","b":"#005a6a"},"p":{}},{"type":"blobs","start":0,"end":1,"fade":0.04,"opacity":0.7,"blend":"normal","colors":{"a":"#3affd0","b":"#0a6aa0"},"p":{"count":5,"size":6,"speed":2}},{"type":"snow","start":0,"end":1,"fade":0.04,"opacity":1,"blend":"add","colors":{"a":"#c8fff4"},"p":{"amount":3,"speed":2,"tail":2,"dir":1}}]};
var settings = Compose.settings(composition);
var createAnimation = function (settings) { return Compose.animation(composition, settings); };
