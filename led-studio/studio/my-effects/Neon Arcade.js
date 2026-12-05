// Neon Arcade
// Made with the Effect Wizard in LED Studio. Open it there to change it.
var composition = {"name":"Neon Arcade","shape":"cone","seconds":12,"base":"#12002a","layers":[{"type":"checker","start":0,"end":1,"fade":0.04,"opacity":1,"blend":"normal","colors":{"a":"#ff2ad4","b":"#12002a"},"p":{"count":8,"rows":6,"speed":4}},{"type":"scanner","start":0,"end":1,"fade":0.04,"opacity":1,"blend":"add","colors":{"a":"#2affff"},"p":{"way":0,"width":5,"speed":6}},{"type":"rings","start":0,"end":1,"fade":0.04,"opacity":0.7,"blend":"add","colors":{"a":"#ffff2a"},"p":{"count":2,"thick":2,"way":1,"speed":5}}]};
var settings = Compose.settings(composition);
var createAnimation = function (settings) { return Compose.animation(composition, settings); };
