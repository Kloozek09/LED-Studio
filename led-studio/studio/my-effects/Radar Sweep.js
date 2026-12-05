// Radar Sweep
// Made with the Effect Wizard in LED Studio. Open it there to change it.
var composition = {"name":"Radar Sweep","shape":"cone","seconds":12,"base":"#000a02","layers":[{"type":"gradient","start":0,"end":1,"fade":0.04,"opacity":1,"blend":"normal","colors":{"a":"#013a10","b":"#01240a"},"p":{}},{"type":"rings","start":0,"end":1,"fade":0.04,"opacity":1,"blend":"normal","colors":{"a":"#12a030"},"p":{"count":5,"thick":3,"way":2,"speed":0}},{"type":"scanner","start":0,"end":1,"fade":0.04,"opacity":1,"blend":"add","colors":{"a":"#5aff7a"},"p":{"way":1,"width":5,"speed":4}},{"type":"confetti","start":0,"end":1,"fade":0.04,"opacity":1,"blend":"add","colors":{"a":"#3aff6a","b":"#3aff6a","c":"#b6ffb6","d":"#3aff6a"},"p":{"amount":3,"speed":3}}]};
var settings = Compose.settings(composition);
var createAnimation = function (settings) { return Compose.animation(composition, settings); };
