// Honeycomb
// Made with the Effect Wizard in LED Studio. Open it there to change it.
var composition = {"name":"Honeycomb","shape":"cone","seconds":18,"base":"#1a0e00","layers":[{"type":"diamonds","start":0,"end":1,"fade":0.04,"opacity":1,"blend":"normal","colors":{"a":"#ffb000","b":"#1a0e00"},"p":{"count":7,"rows":6,"soft":1,"speed":1}},{"type":"sparkle","start":0,"end":1,"fade":0.04,"opacity":0.5,"blend":"add","colors":{"a":"#ffe08a","b":"#ffffff"},"p":{"amount":3,"speed":3,"sharp":2}}]};
var settings = Compose.settings(composition);
var createAnimation = function (settings) { return Compose.animation(composition, settings); };
