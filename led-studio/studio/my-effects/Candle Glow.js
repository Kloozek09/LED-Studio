// Candle Glow
// Made with the Effect Wizard in LED Studio. Open it there to change it.
var composition = {"name":"Candle Glow","shape":"cone","seconds":24,"base":"#140600","layers":[{"type":"gradient","start":0,"end":1,"fade":0.04,"opacity":1,"blend":"normal","colors":{"a":"#3a1400","b":"#1a0a00"},"p":{}},{"type":"glows","start":0,"end":1,"fade":0.04,"opacity":1,"blend":"add","colors":{"a":"#ffb347","b":"#ffd98a"},"p":{"count":9,"size":6,"speed":3}},{"type":"shimmer","start":0,"end":1,"fade":0.04,"opacity":0.25,"blend":"add","colors":{"a":"#ff9a2a"},"p":{"depth":4,"speed":2}}]};
var settings = Compose.settings(composition);
var createAnimation = function (settings) { return Compose.animation(composition, settings); };
