// Birthday Party
// Made with the Effect Wizard in LED Studio. Open it there to change it.
var composition = {"name":"Birthday Party","shape":"cone","seconds":12,"base":"#0a0a1a","layers":[{"type":"bulbs","start":0,"end":1,"fade":0.04,"opacity":1,"blend":"normal","colors":{},"p":{"every":2,"twinkle":2,"speed":6,"march":true}},{"type":"confetti","start":0,"end":1,"fade":0.04,"opacity":1,"blend":"add","colors":{},"p":{"amount":7,"speed":6}},{"type":"rings","start":0,"end":1,"fade":0.04,"opacity":0.4,"blend":"add","colors":{"a":"#ffffff"},"p":{"count":3,"thick":2,"speed":4}}]};
var settings = Compose.settings(composition);
var createAnimation = function (settings) { return Compose.animation(composition, settings); };
