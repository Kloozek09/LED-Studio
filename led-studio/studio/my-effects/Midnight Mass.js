// Midnight Mass
// Made with the Effect Wizard in LED Studio. Open it there to change it.
var composition = {"name":"Midnight Mass","shape":"cone","seconds":20,"base":"#05021a","layers":[{"type":"gradient","start":0,"end":1,"fade":0.04,"opacity":1,"blend":"normal","colors":{"a":"#0a0640","b":"#3a0a5c"},"p":{}},{"type":"shimmer","start":0,"end":1,"fade":0.04,"opacity":0.4,"blend":"add","colors":{"a":"#ffb060"},"p":{"depth":6,"speed":3}},{"type":"sweep","start":0,"end":1,"fade":0.04,"opacity":0.5,"blend":"add","colors":{"a":"#fff2cc"},"p":{"way":0,"width":5,"speed":2}}]};
var settings = Compose.settings(composition);
var createAnimation = function (settings) { return Compose.animation(composition, settings); };
