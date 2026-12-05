// Advent Candles
// Made with the Effect Wizard in LED Studio. Open it there to change it.
var composition = {"name":"Advent Candles","shape":"cone","seconds":18,"base":"#120014","layers":[{"type":"gradient","start":0,"end":1,"fade":0.04,"opacity":1,"blend":"normal","colors":{"a":"#3a0a4a","b":"#7a1a6a"},"p":{}},{"type":"fill","start":0,"end":1,"fade":0.04,"opacity":1,"blend":"normal","colors":{"a":"#ffb347"},"p":{"way":0,"times":2,"soft":6}},{"type":"sparkle","start":0,"end":1,"fade":0.04,"opacity":0.6,"blend":"add","colors":{"a":"#fff0c8","b":"#ff8c2a"},"p":{"amount":5,"speed":6,"sharp":2}}]};
var settings = Compose.settings(composition);
var createAnimation = function (settings) { return Compose.animation(composition, settings); };
