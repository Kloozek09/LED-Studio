// Emerald Canopy
// Made with the Effect Wizard in LED Studio. Open it there to change it.
var composition = {"name":"Emerald Canopy","shape":"cone","seconds":28,"base":"#011206","layers":[{"type":"mist","start":0,"end":1,"fade":0.04,"opacity":1,"blend":"normal","colors":{"a":"#1aa04a","b":"#04421a"},"p":{"size":6,"amount":9,"speed":2}},{"type":"caustics","start":0,"end":1,"fade":0.04,"opacity":0.55,"blend":"add","colors":{"a":"#f0ffb0","b":"#000000"},"p":{"scale":2,"speed":2,"sharp":6}}]};
var settings = Compose.settings(composition);
var createAnimation = function (settings) { return Compose.animation(composition, settings); };
