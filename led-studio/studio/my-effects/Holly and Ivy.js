// Holly and Ivy
// Made with the Effect Wizard in LED Studio. Open it there to change it.
var composition = {"name":"Holly and Ivy","shape":"cone","seconds":16,"base":"#02240c","layers":[{"type":"checker","start":0,"end":1,"fade":0.04,"opacity":1,"blend":"normal","colors":{"a":"#0b7a2a","b":"#04451a"},"p":{"count":8,"rows":7,"speed":1}},{"type":"spots","start":0,"end":1,"fade":0.04,"opacity":1,"blend":"normal","colors":{"a":"#ff1024"},"p":{"count":6,"size":3,"speed":2}},{"type":"sparkle","start":0,"end":1,"fade":0.04,"opacity":1,"blend":"add","colors":{"a":"#ffffff","b":"#ffe9b0"},"p":{"amount":1}}]};
var settings = Compose.settings(composition);
var createAnimation = function (settings) { return Compose.animation(composition, settings); };
