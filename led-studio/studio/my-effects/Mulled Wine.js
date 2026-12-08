// Mulled Wine
// Made with the Effect Wizard in LED Studio. Open it there to change it.
var composition = {"name":"Mulled Wine","shape":"cone","seconds":28,"base":"#140006","layers":[{"type":"swirl","start":0,"end":1,"fade":0.04,"opacity":1,"blend":"normal","colors":{"a":"#6a0a2a","b":"#b01a1a","c":"#e0641a"},"p":{"arms":2,"twist":6,"speed":2,"soft":8}},{"type":"glows","start":0,"end":1,"fade":0.04,"opacity":0.4,"blend":"add","colors":{"a":"#ffb347","b":"#ffd98a"},"p":{"count":6,"size":5,"speed":2}},{"type":"sparkle","start":0,"end":1,"fade":0.04,"opacity":0.8,"blend":"add","colors":{"a":"#ffd76a","b":"#fff0c8"},"p":{"amount":1,"speed":2}}]};
var settings = Compose.settings(composition);
var createAnimation = function (settings) { return Compose.animation(composition, settings); };
