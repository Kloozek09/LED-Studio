// Christmas Eve Sky
// Made with the Effect Wizard in LED Studio. Open it there to change it.
var composition = {"name":"Christmas Eve Sky","shape":"cone","seconds":20,"base":"#020418","layers":[{"type":"gradient","start":0,"end":1,"fade":0.04,"opacity":1,"blend":"normal","colors":{"a":"#04082e","b":"#12268a"},"p":{}},{"type":"confetti","start":0,"end":1,"fade":0.04,"opacity":1,"blend":"add","colors":{"a":"#ffffff","b":"#ffe9a8","c":"#cfe3ff","d":"#ffffff"},"p":{"amount":4,"speed":2,"sharp":7}},{"type":"comets","start":0,"end":1,"fade":0.04,"opacity":1,"blend":"add","colors":{"a":"#ffffff","b":"#9cc4ff"},"p":{"count":1,"path":0,"turns":1,"tail":7,"speed":3}}]};
var settings = Compose.settings(composition);
var createAnimation = function (settings) { return Compose.animation(composition, settings); };
