// Polar Lights
// Made with the Effect Wizard in LED Studio. Open it there to change it.
var composition = {"name":"Polar Lights","shape":"cone","seconds":24,"base":"#00030a","layers":[{"type":"plasma","start":0,"end":1,"fade":0.04,"opacity":1,"blend":"normal","colors":{"a":"#00ff9a","b":"#5a2aff"},"p":{"scale":2,"speed":2,"contrast":3}},{"type":"gradient","start":0,"end":1,"fade":0.04,"opacity":1,"blend":"multiply","colors":{"a":"#000000","b":"#ffffff"},"p":{"way":0}},{"type":"sparkle","start":0,"end":1,"fade":0.04,"opacity":1,"blend":"add","colors":{"a":"#ffffff","b":"#aaffe0"},"p":{"amount":1}}]};
var settings = Compose.settings(composition);
var createAnimation = function (settings) { return Compose.animation(composition, settings); };
