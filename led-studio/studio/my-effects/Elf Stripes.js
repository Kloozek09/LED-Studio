// Elf Stripes
// Made with the Effect Wizard in LED Studio. Open it there to change it.
var composition = {"name":"Elf Stripes","shape":"cone","seconds":14,"base":"#000000","layers":[{"type":"zigzag","start":0,"end":1,"fade":0.04,"opacity":1,"blend":"normal","colors":{"a":"#00b33c","b":"#d40000"},"p":{"count":5,"teeth":8,"depth":6,"speed":3}},{"type":"sparkle","start":0,"end":1,"fade":0.04,"opacity":1,"blend":"add","colors":{"a":"#ffd76a","b":"#ffffff"},"p":{"amount":3}}]};
var settings = Compose.settings(composition);
var createAnimation = function (settings) { return Compose.animation(composition, settings); };
