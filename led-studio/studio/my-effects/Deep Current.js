// Deep Current
// Made with the Effect Wizard in LED Studio. Open it there to change it.
var composition = {"name":"Deep Current","shape":"cone","seconds":30,"base":"#00061a","layers":[{"type":"mist","start":0,"end":1,"fade":0.04,"opacity":1,"blend":"normal","colors":{"a":"#0a5c8a","b":"#04205c"},"p":{"size":8,"amount":9,"speed":1}},{"type":"ribbons","start":0,"end":1,"fade":0.04,"opacity":0.6,"blend":"add","colors":{"a":"#2affea","b":"#2a8aff"},"p":{"count":3,"waves":1,"width":6,"speed":2,"way":1}}]};
var settings = Compose.settings(composition);
var createAnimation = function (settings) { return Compose.animation(composition, settings); };
