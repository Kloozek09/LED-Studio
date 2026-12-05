// Autumn Leaves
// Made with the Effect Wizard in LED Studio. Open it there to change it.
var composition = {"name":"Autumn Leaves","shape":"cone","seconds":18,"base":"#1a0a00","layers":[{"type":"gradient","start":0,"end":1,"fade":0.04,"opacity":1,"blend":"normal","colors":{"a":"#3a1400","b":"#8a3a00"},"p":{}},{"type":"snow","start":0,"end":1,"fade":0.04,"opacity":1,"blend":"normal","colors":{"a":"#ff9a2a"},"p":{"amount":6,"speed":3,"tail":4,"dir":0}},{"type":"snow","start":0,"end":1,"fade":0.04,"opacity":1,"blend":"normal","colors":{"a":"#d43a0a"},"p":{"amount":4,"speed":2,"tail":5,"dir":0}},{"type":"sparkle","start":0,"end":1,"fade":0.04,"opacity":1,"blend":"add","colors":{"a":"#ffd27a","b":"#ffffff"},"p":{"amount":1}}]};
var settings = Compose.settings(composition);
var createAnimation = function (settings) { return Compose.animation(composition, settings); };
