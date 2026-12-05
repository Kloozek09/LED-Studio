// Disco Floor
// Made with the Effect Wizard in LED Studio. Open it there to change it.
var composition = {"name":"Disco Floor","shape":"cone","seconds":12,"base":"#000000","layers":[{"type":"checker","start":0,"end":1,"fade":0.04,"opacity":1,"blend":"normal","colors":{"a":"#ffffff","b":"#000000"},"p":{"count":8,"rows":6,"speed":3}},{"type":"colorcycle","start":0,"end":1,"fade":0.04,"opacity":1,"blend":"multiply","colors":{},"p":{"mode":1,"speed":5,"spread":2}},{"type":"spots","start":0,"end":1,"fade":0.04,"opacity":0.5,"blend":"add","colors":{"a":"#ffffff"},"p":{"count":8,"size":4,"speed":5}}]};
var settings = Compose.settings(composition);
var createAnimation = function (settings) { return Compose.animation(composition, settings); };
