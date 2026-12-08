// Velvet Ribbon
// Made with the Effect Wizard in LED Studio. Open it there to change it.
var composition = {"name":"Velvet Ribbon","shape":"cone","seconds":26,"base":"#1a0004","layers":[{"type":"silk","start":0,"end":1,"fade":0.04,"opacity":1,"blend":"normal","colors":{"a":"#7a0010","b":"#d4101e","c":"#ffd9a0"},"p":{"folds":2,"speed":2,"sheen":5}},{"type":"ribbons","start":0,"end":1,"fade":0.04,"opacity":0.85,"blend":"add","colors":{"a":"#ffd76a","b":"#fff0c8"},"p":{"count":2,"waves":2,"width":4,"speed":2,"way":0}}]};
var settings = Compose.settings(composition);
var createAnimation = function (settings) { return Compose.animation(composition, settings); };
