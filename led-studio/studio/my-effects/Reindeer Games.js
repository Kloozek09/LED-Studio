// Reindeer Games
// Made with the Effect Wizard in LED Studio. Open it there to change it.
var composition = {"name":"Reindeer Games","shape":"cone","seconds":14,"base":"#1a0a00","layers":[{"type":"gradient","start":0,"end":1,"fade":0.04,"opacity":1,"blend":"normal","colors":{"a":"#2b1200","b":"#6b3a12"},"p":{}},{"type":"orbit","start":0,"end":1,"fade":0.04,"opacity":1,"blend":"add","colors":{"a":"#ff1a1a","b":"#ffb060"},"p":{"count":6,"size":6,"speed":5}},{"type":"sparkle","start":0,"end":1,"fade":0.04,"opacity":1,"blend":"add","colors":{"a":"#ffffff","b":"#ffe9b0"},"p":{"amount":1}}]};
var settings = Compose.settings(composition);
var createAnimation = function (settings) { return Compose.animation(composition, settings); };
