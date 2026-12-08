// Ribbon Dance
// Made with the Effect Wizard in LED Studio. Open it there to change it.
var composition = {"name":"Ribbon Dance","shape":"cone","seconds":22,"base":"#0a0014","layers":[{"type":"gradient","start":0,"end":1,"fade":0.04,"opacity":1,"blend":"normal","colors":{"a":"#14002a","b":"#2a0a4a"},"p":{}},{"type":"ribbons","start":0,"end":1,"fade":0.04,"opacity":1,"blend":"add","colors":{"a":"#ff4ad4","b":"#6a8cff"},"p":{"count":4,"waves":2,"width":5,"speed":3}}]};
var settings = Compose.settings(composition);
var createAnimation = function (settings) { return Compose.animation(composition, settings); };
